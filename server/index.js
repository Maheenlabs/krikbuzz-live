import { leaderboard } from './predictions.js';
import express from 'express';
import { createServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { getBalls, getMatch, initialize, pool, writeDemoBall } from './db.js';

import { installAuth } from './auth.js';
const app = express();
import {initializeBudget} from './budget.js';
const production = process.env.NODE_ENV === 'production';
const port = Number(process.env.PORT || 3001);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid PORT');
if (production && !process.env.DATABASE_URL) throw Error('DATABASE_URL required');
if (production && process.env.MODERATION_API_KEY &&
    (!process.env.MODERATION_MODEL || !process.env.MODERATION_URL?.startsWith('https://'))) {
  throw Error('Set an HTTPS provider URL and model with the server key');
}
// The hub is process-local. Refuse a second production writer before schema setup.
const owner = production ? await pool.connect() : null;
if (owner) {
  owner.on('error', () => process.exit(1));
  const {rows:[lock]} = await owner.query('SELECT pg_try_advisory_lock(6517302) AS acquired');
  if (!lock.acquired) throw Error('Another simulator owns this database');
}
await initialize();
await initializeBudget();
import { installAI } from './ai.js';
function publish(event) {
  const payload = JSON.stringify(event);
  for (const ws of sockets) {
    if (ws.matchId === event.matchId && ws.readyState === WebSocket.OPEN) ws.send(payload);
  }
 }
await installAuth(app,simulate,publish);
await installAI(app,publish);
const server = createServer(app);
app.use(express.static('dist'));
const sockets = new Set();
const wss = new WebSocketServer({ noServer: true });

function parseSince(value) {
  if (value === null || value === '') return 0;
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= 0 ? number : null;
}

app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
app.get('/api/matches', async (_req, res, next) => {
  try { res.json({ matches: [await getMatch('demo')] }); } catch (error) { next(error); }
});
app.get('/api/matches/:id/balls', async (req, res, next) => {
  const since = parseSince(req.query.since ?? null);
  if (since === null) return res.status(400).json({ error: 'Invalid since' });
  try {
    if (!await getMatch(req.params.id)) return res.status(404).json({ error: 'Match not found' });
    res.json({ balls: await getBalls(req.params.id, since) });
  } catch (error) { next(error); }
});
app.use((error, _req, res, _next) => {
  if (error.status >= 400 && error.status < 500) return res.status(error.status).json({error:'Invalid request body.'});
  res.status(500).json({ error: 'Internal server error' });
});

server.on('upgrade', async (request, socket, head) => {
  const url = new URL(request.url, 'http://localhost');
  const since = parseSince(url.searchParams.get('since'));
  if (url.pathname !== '/ws' || since === null || !url.searchParams.get('matchId')) {
    socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
    socket.destroy();
    return;
  }
  try {
    if (!await getMatch(url.searchParams.get('matchId'))) {
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(request, socket, head, ws => {
      ws.matchId = url.searchParams.get('matchId');
      ws.lastSeq = since;
      ws.replaying = true;
      ws.pending = [];
      ws.on('error', () => ws.terminate());
      sockets.add(ws);
      ws.on('close', () => sockets.delete(ws));
      wss.emit('connection', ws);
    });
  } catch (error) {
    console.error(error);
    socket.destroy();
  }
});

function sendBall(ws, ball) {
  if (ws.readyState !== WebSocket.OPEN || ball.seq <= ws.lastSeq) return;
  ws.send(JSON.stringify(ball));
  ws.lastSeq = ball.seq;
}

wss.on('connection', async ws => {
  try {
    const snapshot = await getMatch(ws.matchId);
    const replay = await getBalls(ws.matchId, ws.lastSeq, snapshot.seq);
    for (const ball of replay) sendBall(ws, ball);
    ws.pending.sort((a, b) => a.seq - b.seq);
    for (const ball of ws.pending) sendBall(ws, ball);
    ws.pending = [];
    ws.replaying = false;
  } catch (error) {
    console.error(error);
    ws.close(1011, 'Replay failed');
  }
});

function broadcast(ball) {
  for (const ws of sockets) {
    if (ws.matchId !== ball.matchId) continue;
    if (ws.replaying) ws.pending.push(ball);
    else sendBall(ws, ball);
  }
}

async function simulate() {
  const {ball,completed} = await writeDemoBall();
  broadcast(ball);
  if (completed) {
    const message = JSON.stringify({type:'leaderboard', leaderboard:await leaderboard(pool,'demo')});
    for (const ws of sockets) if (ws.matchId === ball.matchId && !ws.replaying && ws.readyState === WebSocket.OPEN) ws.send(message);
  }
  return ball;
}

const interval = Math.min(3000, Math.max(100, Number(process.env.DEMO_INTERVAL_MS) || 2500));
let running = false;
const timer = setInterval(async () => {
  if (running) return;
  running = true;
  try { await simulate(); }
  catch (error) { console.error('Simulator error', error); }
  finally { running = false; }
}, interval);

server.listen(port, production ? '0.0.0.0' : '127.0.0.1', () =>
  console.log(`Krikbuzz API listening on ${server.address().address}:${port}`));

process.on('SIGTERM', async () => {
  clearInterval(timer);
  for (const ws of sockets) ws.terminate();
  server.close();
  owner?.release(true);
  await pool.end();
  process.exit(0);
});
