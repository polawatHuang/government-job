import { db, now } from '../db.js';
import { config } from '../config.js';
import { randomToken, sha256 } from '../lib/util.js';

const COOKIE = 'sid';
const SESSION_DAYS = 30;

export async function createSession(res, userId) {
  const token = randomToken();
  const expires = new Date(Date.now() + SESSION_DAYS * 86400000);
  await db('sessions').insert({ token_hash: sha256(token), user_id: userId, expires_at: expires.toISOString().slice(0, 19).replace('T', ' ') });
  res.cookie(COOKIE, token, { httpOnly: true, secure: config.isProd, sameSite: 'lax', expires, path: '/' });
}

export async function destroySession(req, res) {
  const token = req.cookies?.[COOKIE];
  if (token) await db('sessions').where({ token_hash: sha256(token) }).del();
  res.clearCookie(COOKIE, { path: '/' });
}

/** Attaches req.user when a valid session cookie is present. */
export async function loadUser(req, _res, next) {
  const token = req.cookies?.[COOKIE];
  if (!token) return next();
  try {
    const row = await db('sessions as s')
      .join('users as u', 'u.id', 's.user_id')
      .where('s.token_hash', sha256(token))
      .where('s.expires_at', '>', now())
      .first('u.id', 'u.email', 'u.display_name', 'u.role');
    if (row) req.user = row;
    next();
  } catch (e) { next(e); }
}

export const requireUser = (req, res, next) =>
  req.user ? next() : res.status(401).json({ ok: false, error: { code: 'unauthorized', message: 'กรุณาเข้าสู่ระบบ' } });

export const requireAdmin = (req, res, next) =>
  req.user?.role === 'admin' ? next() : res.status(403).json({ ok: false, error: { code: 'forbidden', message: 'สำหรับผู้ดูแลระบบเท่านั้น' } });
