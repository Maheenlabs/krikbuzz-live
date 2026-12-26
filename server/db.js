import { target, settle } from './predictions.js';
import pg from 'pg';
import { nextScore, demoDelivery } from './score.js';

export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });

export async function initialize() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS matches (
      id text PRIMARY KEY, cycle_id bigint NOT NULL DEFAULT 1,
      innings_no integer NOT NULL DEFAULT 1, last_seq bigint NOT NULL DEFAULT 0,
      runs integer NOT NULL DEFAULT 0, wickets integer NOT NULL DEFAULT 0,
      legal_balls integer NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS balls (
      match_id text NOT NULL REFERENCES matches(id), seq bigint NOT NULL,
      cycle_id bigint NOT NULL, innings_no integer NOT NULL,
      over_no integer NOT NULL, legal boolean NOT NULL,
      bat_runs integer NOT NULL, extra_runs integer NOT NULL,
      wicket boolean NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (match_id, seq)
    );
    ALTER TABLE balls ADD COLUMN IF NOT EXISTS batter text;
    ALTER TABLE matches ADD COLUMN IF NOT EXISTS striker integer DEFAULT 1;
    ALTER TABLE matches ADD COLUMN IF NOT EXISTS partner integer DEFAULT 2;
    CREATE INDEX IF NOT EXISTS balls_cycle_idx ON balls(match_id, cycle_id, innings_no, seq);
  `);
  await pool.query("INSERT INTO matches(id) VALUES ('demo') ON CONFLICT DO NOTHING");
}

export function scoreFromRow(row) {
  const legalBalls = Number(row.legal_balls);
  const runs = Number(row.runs);
  return {
    id: row.id, cycleId: Number(row.cycle_id), innings: Number(row.cycle_id),
    seq: Number(row.last_seq), runs, wickets: Number(row.wickets), legalBalls,
    overs: `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`,
    runRate: legalBalls ? Number((runs * 6 / legalBalls).toFixed(2)) : 0,
  };
}

export function ballFromRow(row) {
  return {
    type: 'ball', matchId: row.match_id, seq: Number(row.seq),
    cycleId: Number(row.cycle_id), innings: Number(row.cycle_id),
    over: Number(row.over_no), legal: row.legal,
    batRuns: row.bat_runs, extraRuns: row.extra_runs, wicket: row.wicket,
    createdAt: row.created_at,
  };
}

export async function getMatch(id) {
  const result = await pool.query('SELECT m.*, b.over_no FROM matches m LEFT JOIN balls b ON b.match_id=m.id AND b.seq=m.last_seq WHERE m.id=$1', [id]);
  return result.rows[0] ? {...scoreFromRow(result.rows[0]), next:target(Number(result.rows[0].cycle_id),result.rows[0].over_no ?? -1)} : null;
}

export async function getBalls(id, since, through = Number.MAX_SAFE_INTEGER) {
  const result = await pool.query(
    'SELECT * FROM balls WHERE match_id=$1 AND seq>$2 AND seq<=$3 ORDER BY seq',
    [id, since, through],
  );
  return result.rows.map(ballFromRow);
}

export async function writeDemoBall() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query("SELECT * FROM matches WHERE id='demo' FOR UPDATE");
    const row = result.rows[0];
    const seq = Number(row.last_seq) + 1;
    // Keep the completed score visible until the next delivery starts a new cycle.
    const newCycle = row.legal_balls >= 72;
    const cycleId = Number(row.cycle_id) + (newCycle ? 1 : 0);
    const startingScore = newCycle ? { runs: 0, wickets: 0, legalBalls: 0 } : scoreFromRow(row);
    const delivery = demoDelivery(startingScore.legalBalls, seq);
    const score = nextScore(startingScore, delivery);
    let striker = newCycle ? 1 : row.striker;
    let partner = newCycle ? 2 : row.partner;
    const batter = 'Batter ' + striker;
    if (delivery.wicket) striker = score.wickets + 2;
    else if (delivery.batRuns % 2) [striker,partner] = [partner,striker];
    if (delivery.legal && score.legalBalls % 6 === 0) [striker,partner] = [partner,striker];
    const inserted = await client.query(
      `INSERT INTO balls(match_id,seq,cycle_id,innings_no,over_no,legal,bat_runs,extra_runs,wicket,batter)
       VALUES('demo',$1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [seq, cycleId, cycleId, delivery.over, delivery.legal,
        delivery.batRuns, delivery.extraRuns, delivery.wicket,batter],
    );
    // The demo loops after twelve legal overs. Sequence never resets.
    await client.query(
      `UPDATE matches SET last_seq=$1, cycle_id=$2, innings_no=$3,
       runs=$4,wickets=$5,legal_balls=$6,striker=$7,partner=$8 WHERE id='demo'`,
      [seq, cycleId, cycleId,
        score.runs, score.wickets, score.legalBalls,striker,partner],
    );
    const completed = delivery.legal && score.legalBalls % 6 === 0;
    if (completed)
      await settle(client,'demo',cycleId,delivery.over);
    await client.query('COMMIT');
    return {ball:ballFromRow(inserted.rows[0]),completed};
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
