import test from 'node:test';
import assert from 'node:assert/strict';

test('PostgreSQL global budget reserves interactive capacity across concurrent workers', {skip:!process.env.TEST_DATABASE_URL}, async t=>{
  const schema='budget_'+process.pid;
  process.env.DATABASE_URL=process.env.TEST_DATABASE_URL;
  process.env.PGOPTIONS='-c search_path='+schema;
  const {pool}=await import('./db.js');
  const {initializeBudget,reserve,reconcile}=await import('./budget.js');
  await pool.query('CREATE SCHEMA '+schema);
  t.after(async()=>{
    await pool.query('DROP SCHEMA '+schema+' CASCADE');
    await pool.end();
  });
  await initializeBudget();
  const results=await Promise.allSettled(Array.from({length:10},()=>reserve(900,true)));
  const accepted=results.filter(r=>r.status==='fulfilled');
  assert.equal(accepted.length,3);
  await reconcile(accepted[0].value,100);
  await initializeBudget();
  await reserve(5000,false);
  await assert.rejects(reserve(101,false),/quota/);
  await pool.query("UPDATE ai_usage SET started=now()-interval '2 minutes'");
  await reserve(900,true);
  await pool.query("INSERT INTO ai_usage(tokens,background,started) SELECT 1,true,now()-interval '2 hours' FROM generate_series(1,75)");
  await assert.rejects(reserve(1,false),/quota/);
});
