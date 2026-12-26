import pg from 'pg';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as pause } from 'node:timers/promises';
import { WebSocket } from 'ws';

test('isolated PostgreSQL demo', { skip: !process.env.TEST_DATABASE_URL, timeout: 45000 }, async t => {
  const db = new pg.Client({connectionString: process.env.TEST_DATABASE_URL});
  await db.connect();
  const schema = 'slice_' + process.pid + '_' + Date.now();
  t.after(async () => {
    await db.query('DROP SCHEMA ' + schema + ' CASCADE');
    await db.end();
  });
  await db.query('CREATE SCHEMA ' + schema);
  const port = 3199;
  const api = async path => {
    const res = await fetch('http://127.0.0.1:' + port + '/api/' + path);
    assert.equal(res.status, 200);
    return res.json();
  };
  const balls = async since => (await api('matches/demo/balls?since=' + since)).balls;
  const match = async () => (await api('matches')).matches.find(m => m.id === 'demo');
  let child;
  const sockets = [];
  t.after(() => {
    sockets.forEach(s => s.terminate());
    child?.kill();
  });
  async function start(interval) {
    child = spawn(process.execPath, ['server/index.js'], {env: {...process.env,
      PGOPTIONS: '-c search_path=' + schema, PORT: port, DATABASE_URL: process.env.TEST_DATABASE_URL, DEMO_INTERVAL_MS: interval},
      stdio: ['ignore','pipe','inherit']});
    await Promise.race([once(child.stdout,'data'), once(child,'exit').then(() => assert.fail('startup failed'))]);
    assert.deepEqual(await api('health'), {status:'ok'});
  }
  async function until(check) {
    for (let n=0;n<600;n++) {
      if (await check()) return;
      await pause(20);
    }
    assert.fail('timed out');
  }
  function watch(since) {
    const events = [];
    const socket = new WebSocket('ws://127.0.0.1:' + port + '/ws?matchId=demo&since=' + since);
    sockets.push(socket);
    socket.on('message', raw => events.push({ball: JSON.parse(raw), time: Date.now()}));
    return {socket,events};
  }
  await start(110);
  const first = watch(0);
  await until(() => first.events.length >= 3);
  first.socket.terminate();
  await once(first.socket,'close');
  const cursor = first.events.at(-1).ball.seq;
  await until(async () => (await match()).seq >= 79);
  const snapshot = await match();
  const history = (await balls(0)).filter(b => b.seq <= snapshot.seq);
  assert.equal(history.length,snapshot.seq);
  history.forEach((b,i) => assert.equal(b.seq,i+1));
  assert.ok(snapshot.cycleId >= 2);
  const current = history.filter(b => b.cycleId === snapshot.cycleId);
  assert.equal(snapshot.runs,current.reduce((sum,b)=>sum+b.batRuns+b.extraRuns,0));
  assert.equal(snapshot.legalBalls,current.filter(b=>b.legal).length);
  assert.equal(snapshot.wickets,current.filter(b=>b.wicket).length);
  child.kill();
  await once(child,'exit');
  await start(2500);
  assert.deepEqual((await balls(0)).slice(0,history.length),history);
  const head = (await match()).seq;
  const missed = await balls(cursor);
  assert.equal(missed.length,head-cursor);
  const back = watch(cursor);
  const fans = Array.from({length:50},()=>watch(head));
  await until(()=>fans.every(f=>f.events.length>=3) && back.events.length>=missed.length+3);
  const expected = await balls(cursor);
  assert.deepEqual(back.events.map(e=>e.ball),expected.slice(0,back.events.length));
  const delays = [];
  for (const fan of fans) {
    fan.events.slice(0,3).forEach(({ball,time},i)=>{
      assert.equal(ball.type,'ball');
      assert.equal(ball.seq,head+i+1);
      delays.push(time-Date.parse(ball.createdAt));
    });
  }
  delays.sort((a,b)=>a-b);
  t.diagnostic(JSON.stringify({persisted:history.length, missed:missed.length, deliveries:delays.length,
    p95ms:delays[142],maxMs:delays.at(-1)}));
  assert.ok(delays.at(-1)<1000);
});
