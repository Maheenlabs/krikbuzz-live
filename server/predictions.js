export const buckets = ['0-5','6-10','11+'];

export function points(runs, bucket) {
  const actual = runs <= 5 ? 0 : runs <= 10 ? 1 : 2;
  return [10,3,0][Math.abs(actual - buckets.indexOf(bucket))];
}

// One innings per cycle. The last recorded over includes illegal deliveries.
export function target(innings, lastOver) {
  const over = lastOver + 1;
  return over === 12 ? {innings:innings+1,over:0} : {innings,over};
}

export async function settle(db,id,innings,over) {
  const args = [id,innings,over];
  const {rows:[total]} = await db.query(`
    SELECT sum(bat_runs+extra_runs)::int AS runs FROM balls
    WHERE match_id=$1 AND cycle_id=$2 AND over_no=$3
    HAVING count(*) FILTER (WHERE legal)=6`,args);
  if (!total) return 0;
  const result = await db.query(`
    UPDATE predictions SET points=CASE bucket WHEN '0-5' THEN $4::int
      WHEN '6-10' THEN $5::int ELSE $6::int END
    WHERE match_id=$1 AND innings=$2 AND over_no=$3 AND points IS NULL`,
    [...args,...buckets.map(b=>points(total.runs,b))]);
  return result.rowCount;
}

export async function leaderboard(db,id) {
  const {rows} = await db.query(`
    SELECT u.id,u.name,sum(p.points)::int AS points,
      rank() OVER (ORDER BY sum(p.points) DESC)::int AS rank
    FROM predictions p JOIN users u ON u.id=p.user_id
    WHERE match_id=$1 AND p.points IS NOT NULL GROUP BY u.id ORDER BY rank,u.id`,[id]);
  return rows;
}

export async function installPredictions(app,pool,identify) {
  await pool.query(`CREATE TABLE IF NOT EXISTS predictions(
    match_id text REFERENCES matches(id), innings bigint, over_no int,
    user_id int REFERENCES users(id), bucket text NOT NULL CHECK(bucket IN ('0-5','6-10','11+')),
    points int CHECK(points IN (0,3,10)), PRIMARY KEY(match_id,innings,over_no,user_id))`);
  app.get('/api/matches/:id/leaderboard',async(req,res)=>{
    if(req.params.id!=='demo') return res.sendStatus(404);
    const user = await identify(req);
    const mine = user ? (await pool.query(`
      SELECT innings::int,over_no AS "over",bucket,points FROM predictions
      WHERE match_id=$1 AND user_id=$2 ORDER BY innings DESC,over_no DESC LIMIT 3`,
      [req.params.id,user.id])).rows : [];
    res.set('Cache-Control','no-store').json({leaderboard:await leaderboard(pool,req.params.id),mine});
  });
  app.post('/api/matches/:id/predictions',async(req,res)=>{
    const user = await identify(req);
    if(!user) return res.status(401).json({error:'Sign in again.'});
    if(user.role!=='fan') return res.status(403).json({error:'Fans only.'});
    const {innings,over,bucket} = req.body ?? {};
    if(!Number.isSafeInteger(innings)||innings<1||!Number.isInteger(over)||over<0||over>=12||!buckets.includes(bucket))
      return res.status(400).json({error:'Invalid innings, over or bucket.'});
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      const {id} = req.params;
      const {rows:[match]} = await db.query('SELECT * FROM matches WHERE id=$1 FOR UPDATE',[id]);
      if(!match) {
        await db.query('ROLLBACK');
        return res.sendStatus(404);
      }
      const {rows:[last]} = await db.query('SELECT over_no FROM balls WHERE match_id=$1 AND seq=$2',[id,match.last_seq]);
      const next = target(Number(match.cycle_id),last?.over_no ?? -1);
      if(next.innings!==innings || next.over!==over) {
        await db.query('ROLLBACK');
        return res.status(409).json({error:'Only the next open over accepts predictions.'});
      }
      const saved = await db.query('INSERT INTO predictions(match_id,innings,over_no,user_id,bucket) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',
        [id,innings,over,user.id,bucket]);
      await db.query('COMMIT');
      if(!saved.rowCount) return res.status(409).json({error:'Already predicted this over.'});
      res.json({innings,over,bucket});
    } catch(error) {
      await db.query('ROLLBACK');
      throw error;
    } finally { db.release(); }
  });
}
