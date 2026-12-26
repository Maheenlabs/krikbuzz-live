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
export async function ask(id,question) {
  const q = question.trim().toLowerCase().replace(/[?.!]$/, '').replace(/\s+/g,' ');
  const top = /^(who is the |who's the |who is |)top (run )?scorer$/.test(q);
  const score = /^(what is the |what's the |)(current )?score$/.test(q);
  const wickets = /^(how many wickets( have fallen)?|wickets)$/.test(q);
  const rate = /^(what is the |what's the |)(current )?run rate$/.test(q);
  if (!(top || score || wickets || rate)) return refusal;
  const {rows} = await pool.query(`
    SELECT batter,sum(bat_runs)::int AS bat,sum(extra_runs)::int AS extras,
      count(*) FILTER(WHERE legal)::int AS legal_count,
      count(*) FILTER(WHERE wicket)::int AS outs
    FROM balls WHERE match_id=$1 AND cycle_id=(SELECT cycle_id FROM matches WHERE id=$1)
    GROUP BY batter ORDER BY bat DESC,batter`,[id]);
  if (!rows.length || (top && rows.some(r=>!r.batter))) return refusal;
  const runs = rows.reduce((n,r)=>n+r.bat+r.extras,0);
  const lost = rows.reduce((n,r)=>n+r.outs,0);
  const legal = rows.reduce((n,r)=>n+r.legal_count,0);
  if (rate && !legal) return refusal;
  const leaders = rows.filter(r=>r.bat===rows[0].bat).map(r=>r.batter);
  const fact = top ? 'Top scorer' + (leaders.length>1?'s':'') + ' — ' + leaders.join(', ') + ' (' + rows[0].bat + ' runs).'
    : score ? 'Score — ' + runs + '/' + lost + '.'
    : rate ? 'Run rate — ' + (runs*6/legal).toFixed(2) + '.'
    : 'Wickets lost — ' + lost + '.';
  return grounded([fact,'This innings · '+fact]).catch(()=>fact);
}

export async function installAI(app,publish) {
  // The job becomes visible to workers only when its ball commits.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS commentary (
      match_id text,seq bigint,attempts integer DEFAULT 0,
      available timestamptz DEFAULT now(),line text, fallback boolean,
      PRIMARY KEY(match_id,seq), FOREIGN KEY(match_id,seq) REFERENCES balls(match_id,seq));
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
    const {rows}=await pool.query(`SELECT seq::int,line,fallback FROM commentary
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
    const lines = linesForBall(job);
    const keys = [job.match_id,job.seq,job.attempts];
    let line, fallback=false;
    try {
      if(process.env.AI_COMMENTARY_ENABLED!=='true' || job.attempts>3) throw Error('Lease expired');
      line=await grounded(lines,true);
    } catch {
      if(process.env.AI_COMMENTARY_ENABLED==='true' && job.attempts<3 && process.env.MODERATION_API_KEY) {
        await pool.query(`UPDATE commentary SET available=now()+$3::int*interval '1 second'
          WHERE match_id=$1 AND seq=$2 AND attempts=$3 AND line IS NULL`,keys);
        return true;
      }
      line=lines[0];
      fallback=true;
    }
    const saved=await pool.query(`UPDATE commentary SET line=$4,fallback=$5
      WHERE match_id=$1 AND seq=$2 AND attempts=$3 AND line IS NULL`,[...keys,line,fallback]);
    if(saved.rowCount) publish({type:'commentary',matchId:job.match_id,seq:Number(job.seq),line,fallback});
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
