import {topicFor} from './questions.js';
import {initializeCache,lookup} from './cache.js';
import express from 'express';
import { pool, getMatch } from './db.js';
import { grounded } from './provider.js';

export function linesForBall(b) {
  const runs = b.bat_runs + b.extra_runs;
  const total = runs + (runs === 1 ? ' run' : ' runs');
  const detail = [b.wicket && 'wicket', !b.legal && 'illegal delivery',
    b.extra_runs && b.extra_runs + ' extra'].filter(Boolean).join(', ');
  const suffix = detail ? ' (' + detail + ')' : '';
  return [total + suffix + '.', 'That delivery adds ' + total + suffix + '.'];
}

const refusal = "I can't answer that from the recorded match data.";
export async function ask(id, question) {
  const topic = topicFor(question);
  if (!topic) return refusal;

  // One statement snapshot keeps totals, leaders and the last ball in the same innings.
  const {rows} = await pool.query(`
    WITH current_balls AS (
      SELECT b.* FROM balls b JOIN matches m ON m.id=b.match_id
        AND m.cycle_id=b.cycle_id AND m.innings_no=b.innings_no
      WHERE m.id=$1
    ), totals AS (
      SELECT sum(bat_runs + extra_runs)::int AS runs, sum(extra_runs)::int AS extras,
        count(*) FILTER (WHERE legal)::int AS legal_count,
        count(*) FILTER (WHERE wicket)::int AS outs,
        count(*) FILTER (WHERE bat_runs=4)::int AS fours,
        count(*) FILTER (WHERE bat_runs=6)::int AS sixes,
        bool_and(nullif(trim(batter),'') IS NOT NULL) AS known
      FROM current_balls
    ), batting AS (
      SELECT batter, sum(bat_runs)::int AS bat FROM current_balls GROUP BY batter
    )
    SELECT totals.*, last_ball.*,
      (SELECT max(bat) FROM batting) AS best,
      ARRAY(SELECT batter FROM batting WHERE bat=(SELECT max(bat) FROM batting)
            ORDER BY batter) AS leaders
    FROM totals CROSS JOIN (
      SELECT bat_runs, extra_runs, legal, wicket FROM current_balls ORDER BY seq DESC LIMIT 1
    ) last_ball`, [id]);
  const row = rows[0];
  if (!row) return refusal;
  const {runs, outs, legal_count:legal, leaders, best} = row;
  let fact;
  switch (topic) {
    case 'top':
      if (!row.known) return refusal;
      fact = 'Top scorer' + (leaders.length > 1 ? 's' : '') + ' — ' + leaders.join(', ') +
        ' (' + best + (best === 1 ? ' run).' : ' runs).');
      break;
    case 'score': fact = 'Score — ' + runs + '/' + outs + '.'; break;
    case 'wickets': fact = 'Wickets lost — ' + outs + '.'; break;
    case 'overs': fact = 'Overs — ' + Math.floor(legal / 6) + '.' + legal % 6 + '.'; break;
    case 'rate':
      if (!legal) return refusal;
      fact = 'Run rate — ' + (runs * 6 / legal).toFixed(2) + '.';
      break;
    case 'latest': fact = 'Latest delivery — ' + linesForBall(row)[0]; break;
    case 'fours': fact = 'Fours — ' + row.fours + '.'; break;
    case 'sixes': fact = 'Sixes — ' + row.sixes + '.'; break;
    case 'extras': fact = 'Extras — ' + row.extras + '.'; break;
    default: return refusal;
  }
  return grounded([fact, 'This innings · ' + fact]).catch(() => fact);
}

export async function installAI(app,publish) {
  await initializeCache(pool);
  // The job becomes visible to workers only when its ball commits.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS commentary (
      match_id text,seq bigint,attempts integer DEFAULT 0,
      available timestamptz DEFAULT now(),line text, fallback boolean,
      PRIMARY KEY(match_id,seq), FOREIGN KEY(match_id,seq) REFERENCES balls(match_id,seq));
    ALTER TABLE commentary ADD COLUMN IF NOT EXISTS cached boolean NOT NULL DEFAULT false;
    CREATE INDEX IF NOT EXISTS pending_lines ON commentary(available) WHERE line IS NULL;
    CREATE OR REPLACE FUNCTION enqueue_line() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        INSERT INTO commentary(match_id,seq) VALUES(NEW.match_id,NEW.seq) ON CONFLICT DO NOTHING;
        RETURN NEW;
      END $$;
    DROP TRIGGER IF EXISTS queue_line ON balls;
    CREATE TRIGGER queue_line AFTER INSERT ON balls FOR EACH ROW EXECUTE FUNCTION enqueue_line();
    INSERT INTO commentary(match_id,seq) SELECT match_id,seq FROM balls ON CONFLICT DO NOTHING`);
  app.post('/api/matches/:id/ask',express.json({limit:'4kb'}),async(req,res)=>{
    const q = req.body?.question;
    if(typeof q!=='string'||!q.trim()||q.length>300) return res.status(400).json({error:'Enter a short question.'});
    if(!await getMatch(req.params.id)) return res.sendStatus(404);
    res.json({answer:await ask(req.params.id,q)});
  });
  app.get('/api/matches/:id/commentary',async(req,res)=>{
    const {rows}=await pool.query(`SELECT seq::int,line,fallback,cached FROM commentary
      WHERE match_id=$1 AND line IS NOT NULL ORDER BY seq DESC LIMIT 50`,[req.params.id]);
    res.json({lines:rows});
  });

  async function work() {
    const {rows:[job]} = await pool.query(`
      WITH candidate AS (SELECT match_id,seq FROM commentary WHERE line IS NULL AND available<=now()
        ORDER BY available,seq LIMIT 1 FOR UPDATE SKIP LOCKED)
      UPDATE commentary c SET attempts=c.attempts+1, available=now()+interval '15 seconds'
      FROM candidate k JOIN balls b USING(match_id,seq)
      WHERE c.match_id=k.match_id AND c.seq=k.seq RETURNING b.*,c.attempts`);
    if(!job) return false;
    const keys = [job.match_id,job.seq,job.attempts];
    const cached = await lookup(pool,job);
    const fallback = !cached;
    const line = cached ?? linesForBall(job)[0];
    const saved=await pool.query(`UPDATE commentary SET line=$4,fallback=$5,cached=NOT $5
      WHERE match_id=$1 AND seq=$2 AND attempts=$3 AND line IS NULL`,[...keys,line,fallback]);
    if(saved.rowCount) publish({type:'commentary',matchId:job.match_id,seq:Number(job.seq),line,fallback,cached:!fallback});
    return true;
  }
  async function poll() {
    let delay=200;
    try { if(await work()) delay=20; }
    catch { console.error('Commentary worker will retry'); }
    setTimeout(poll,delay).unref();
  }
  poll();
}
