import { randomBytes, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { installPredictions } from './predictions.js';
import { installChat } from './chat.js';
import express from 'express';
import { pool } from './db.js';

const derive = promisify(scrypt);
const random = () => randomBytes(32).toString('hex');
const digest = token => createHash('sha256').update(token).digest('hex');
const normalize = value => typeof value === 'string' ? value.trim().toLowerCase() : '';
const validEmail = email => email.length <= 254 && /^[^\s@\x00]+@[^\s@\x00]+\.[^\s@\x00]+$/.test(email);
const validPassword = p => typeof p === 'string' && p.length >= 8 && p.length <= 128 && !!p.trim();
async function hash(password, salt = random()) {
  const key = await derive(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64*1024*1024 });
  return salt + ':' + key.toString('hex');
}
async function matches(password, stored) {
  const candidate = await hash(password, stored.split(':')[0]);
  return timingSafeEqual(Buffer.from(candidate), Buffer.from(stored));
}

export async function installAuth(app, simulate, publish) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id serial PRIMARY KEY, email text UNIQUE NOT NULL, name text NOT NULL,
      password_hash text NOT NULL, role text NOT NULL DEFAULT 'fan' CHECK(role IN ('fan','admin'))
    );
    CREATE TABLE IF NOT EXISTS sessions (
      digest text PRIMARY KEY, user_id integer REFERENCES users(id) ON DELETE CASCADE,
      expires_at timestamptz NOT NULL
    )`);
  const admin = normalize(process.env.DEMO_ADMIN_EMAIL);
  const secret = process.env.DEMO_ADMIN_PASSWORD;
  if (admin || secret) {
    if (!validEmail(admin) || !validPassword(secret) || secret.trim().length < 16)
      throw new Error('Set both demo admin variables with a valid email and 16–128 character password');
    const { rows } = await pool.query('SELECT * FROM users WHERE email=$1', [admin]);
    if (!rows.length) {
      await pool.query("INSERT INTO users(email,name,password_hash,role) VALUES($1,'Demo admin',$2,'admin')",
        [admin, await hash(secret)]);
    } else if (rows[0].role !== 'admin' || !await matches(secret, rows[0].password_hash)) {
      throw new Error('Demo admin conflicts with an existing account. Choose a fresh email.');
    }
  }
  const dummy = await hash(random());
  app.use('/api/auth', express.json({limit:'8kb'}));
  async function issue(res, account) {
    const token = random();
    const {id,email,name,role} = account;
    await pool.query("INSERT INTO sessions VALUES($1,$2,now()+interval '12 hours')", [digest(token),id]);
    res.set('Cache-Control','no-store').json({token,user:{id,email,name,role}});
  }
  app.post('/api/auth/signup', async (req,res) => {
    const {email:raw,password,name} = req.body ?? {};
    const email = normalize(raw);
    if (!validEmail(email) || !validPassword(password) || typeof name !== 'string' ||
        !name.trim() || name.length > 80 || name.includes('\0'))
      return res.status(400).json({error:'Enter a name, valid email and 8–128 character password.'});
    const {rows} = await pool.query(
      'INSERT INTO users(email,password_hash,name) VALUES($1,$2,$3) ON CONFLICT(email) DO NOTHING RETURNING *',
      [email,await hash(password),name.trim()]);
    if (!rows.length) return res.status(409).json({error:'Email already registered.'});
    await issue(res,rows[0]);
  });
  app.post('/api/auth/login', async (req,res) => {
    const {email:raw,password} = req.body ?? {};
    const email = normalize(raw);
    if (!validEmail(email) || !validPassword(password))
      return res.status(400).json({error:'Check your email and password format.'});
    const {rows:[user]} = await pool.query('SELECT * FROM users WHERE email=$1',[email]);
    if (!await matches(password,user?.password_hash ?? dummy) || !user ||
        (user.role === 'admin' && email !== admin))
      return res.status(401).json({error:'Incorrect email or password.'});
    await issue(res,user);
  });
  async function identify(req) {
    const token = /^Bearer ([a-f0-9]{64})$/.exec(req.get('authorization') ?? '')?.[1];
    const user = token && (await pool.query(
      'SELECT users.id,role,email FROM sessions JOIN users ON users.id=user_id WHERE digest=$1 AND expires_at>now()',
      [digest(token)])).rows[0];
    return user;
  }
  app.use('/api/matches/:id/predictions',express.json({limit:'2kb'}));
  await installChat(app,identify,publish);
  await installPredictions(app,pool,identify);
  app.post('/api/matches/:id/simulate', async (req,res) => {
    const user = await identify(req);
    if (!user) return res.status(401).json({error:'Sign in required.'});
    if (user.role !== 'admin' || user.email !== admin)
      return res.status(403).json({error:'Admin required.'});
    if (req.params.id !== 'demo') return res.status(404).json({error:'Match not found.'});
    res.json(await simulate());
  });
}
