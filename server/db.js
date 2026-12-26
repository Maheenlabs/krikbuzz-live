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
    CREATE INDEX IF NOT EXISTS balls_cycle_idx ON balls(match_id, cycle_id, innings_no, seq);
  `);
  await pool.query("INSERT INTO matches(id) VALUES ('demo') ON CONFLICT DO NOTHING");
}

export function scoreFromRow(row) {
  const legalBalls = Number(row.legal_balls);
  const runs = Number(row.runs);
  return {
    id: row.id, cycleId: Number(row.cycle_id), innings: Number(row.innings_no),
    seq: Number(row.last_seq), runs, wickets: Number(row.wickets), legalBalls,
    overs: `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`,
    runRate: legalBalls ? Number((runs * 6 / legalBalls).toFixed(2)) : 0,
  };
}

export function ballFromRow(row) {
  return {
    type: 'ball', matchId: row.match_id, seq: Number(row.seq),
    cycleId: Number(row.cycle_id), innings: Number(row.innings_no),
    over: Number(row.over_no), legal: row.legal,
    batRuns: row.bat_runs, extraRuns: row.extra_runs, wicket: row.wicket,
    createdAt: row.created_at,
  };
}

export async function getMatch(id) {
  const result = await pool.query('SELECT * FROM matches WHERE id=$1', [id]);
  return result.rows[0] ? scoreFromRow(result.rows[0]) : null;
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
    const inserted = await client.query(
      `INSERT INTO balls(match_id,seq,cycle_id,innings_no,over_no,legal,bat_runs,extra_runs,wicket)
       VALUES('demo',$1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [seq, cycleId, row.innings_no, delivery.over, delivery.legal,
        delivery.batRuns, delivery.extraRuns, delivery.wicket],
    );
    // The demo loops after twelve legal overs. Sequence never resets.
    await client.query(
      `UPDATE matches SET last_seq=$1, cycle_id=$2, innings_no=$3,
       runs=$4,wickets=$5,legal_balls=$6 WHERE id='demo'`,
      [seq, cycleId, row.innings_no,
        score.runs, score.wickets, score.legalBalls],
    );
    await client.query('COMMIT');
    return ballFromRow(inserted.rows[0]);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
