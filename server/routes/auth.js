import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import { db } from '../db.js';
import { config } from '../config.js';
import { ah, ok, HttpError } from '../middleware/http.js';
import { createSession, destroySession } from '../middleware/auth.js';
import { userTier } from '../services/plans.js';

const r = Router();
const authLimiter = rateLimit({ windowMs: 15 * 60000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false,
  message: { ok: false, error: { code: 'rate_limited', message: 'ลองใหม่อีกครั้งภายหลัง' } } });

const Register = z.object({
  email: z.string().trim().toLowerCase().email().max(191),
  password: z.string().min(8, 'รหัสผ่านอย่างน้อย 8 ตัวอักษร').max(200),
  display_name: z.string().trim().min(1).max(100),
  accept_terms: z.literal(true, { message: 'ต้องยอมรับเงื่อนไขและนโยบายความเป็นส่วนตัว' }),
});
const Login = z.object({ email: z.string().trim().toLowerCase().email(), password: z.string().min(1).max(200) });

r.post('/register', authLimiter, ah(async (req, res) => {
  const body = Register.parse(req.body);
  if (await db('users').where({ email: body.email }).first()) throw new HttpError(409, 'อีเมลนี้มีบัญชีแล้ว', 'email_taken');
  const role = config.adminEmails.includes(body.email) ? 'admin' : 'user';
  const [id] = await db('users').insert({
    email: body.email, display_name: body.display_name, role, password_hash: await bcrypt.hash(body.password, 11),
  });
  const userId = typeof id === 'object' ? id.id : id;
  await db('audit_log').insert({ user_id: userId, action: 'register', meta: JSON.stringify({ consent: 'terms+privacy', at: new Date().toISOString() }) });
  await createSession(res, userId);
  ok(res, { id: userId, email: body.email, display_name: body.display_name, role, onboarded: false }, 201);
}));

r.post('/login', authLimiter, ah(async (req, res) => {
  const { email, password } = Login.parse(req.body);
  const user = await db('users').where({ email }).first();
  if (!user || !(await bcrypt.compare(password, user.password_hash))) throw new HttpError(401, 'อีเมลหรือรหัสผ่านไม่ถูกต้อง', 'bad_credentials');
  await createSession(res, user.id);
  const profile = await db('user_profiles').where({ user_id: user.id }).first('onboarded_at');
  ok(res, { id: user.id, email: user.email, display_name: user.display_name, role: user.role, onboarded: Boolean(profile?.onboarded_at) });
}));

r.post('/logout', ah(async (req, res) => { await destroySession(req, res); ok(res, true); }));

r.get('/me', ah(async (req, res) => {
  if (!req.user) return ok(res, null);
  const profile = await db('user_profiles').where({ user_id: req.user.id }).first();
  ok(res, { ...req.user, onboarded: Boolean(profile?.onboarded_at), profile: profile || null, tier: await userTier(req.user.id) });
}));

export default r;
