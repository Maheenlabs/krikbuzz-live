import {pool} from './db.js';

export async function initializeBudget() {
  await pool.query(`CREATE TABLE IF NOT EXISTS ai_usage(
    id bigserial PRIMARY KEY, started timestamptz DEFAULT clock_timestamp(),
    tokens integer NOT NULL, background boolean NOT NULL);
    CREATE INDEX IF NOT EXISTS usage_time ON ai_usage(started)`);
}

// All processes sharing this database serialize admission, never network I/O.
export async function reserve(tokens,background) {
  const db=await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query('SELECT pg_advisory_xact_lock(6517301)');
    await db.query("DELETE FROM ai_usage WHERE started <= now()-interval '24 hours'");
    const result=await db.query(`
      WITH totals AS (
        SELECT count(*) AS daily, coalesce(sum(tokens),0) AS spent,
          count(*) FILTER(WHERE started>now()-interval '60 seconds') AS rpm,
          coalesce(sum(tokens) FILTER(WHERE started>now()-interval '60 seconds'),0) AS tpm
        FROM ai_usage
      )
      INSERT INTO ai_usage(tokens,background) SELECT $1::int,$2::boolean FROM totals
      WHERE daily < $3 AND spent+$1::int <= $4 AND rpm < $5 AND tpm+$1::int <= $6 RETURNING id`,
      [tokens,background,...(background?[40,40000,3,3000]:[80,80000,8,7000])]);
    await db.query('COMMIT');
    if (!result.rowCount) throw new Error('Local quota exhausted');
    return result.rows[0].id;
  } catch(error) {
    await db.query('ROLLBACK');
    throw error;
  } finally {db.release();}
}

export async function reconcile(id,total) {
  if(Number.isSafeInteger(total) && total>0)
    await pool.query('UPDATE ai_usage SET tokens=$1 WHERE id=$2',[total,id]);
}
