import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import { db } from '../db.js';
import { config } from '../config.js';
import { ah, ok, HttpError } from '../middleware/http.js';
import { createSession, destroySession, requireUser } from '../middleware/auth.js';
import { userTier } from '../services/plans.js';
import { mailEnabled } from '../services/mailer.js';
import { setConsents } from '../services/consent.js';
import { sha256 } from '../lib/util.js';
import {
  createLineUser, lineAuthorizeUrl, lineExchange, lineLoginEnabled, newPkce, promoteIfAdmin, resetPassword,
  resolveLineLogin, seal, sendPasswordReset, sendVerification, unseal, verifyEmail,
} from '../services/accounts.js';

const r = Router();
const limiter = (limit, minutes = 15) => rateLimit({ windowMs: minutes * 60000, limit, standardHeaders: 'draft-8', legacyHeaders: false,
  message: { ok: false, error: { code: 'rate_limited', message: 'ลองใหม่อีกครั้งภายหลัง' } } });
const authLimiter = limiter(20);
const mailLimiter = limiter(5, 60);

const Password = z.string().min(8, 'รหัสผ่านอย่างน้อย 8 ตัวอักษร').max(200);
const Register = z.object({
  email: z.string().trim().toLowerCase().email().max(191),
  password: Password,
  display_name: z.string().trim().min(1).max(100),
  accept_terms: z.literal(true, { message: 'ต้องยอมรับเงื่อนไขและนโยบายความเป็นส่วนตัว' }),
  consents: z.record(z.string(), z.boolean()).optional(),
});
const Login = z.object({ email: z.string().trim().toLowerCase().email(), password: z.string().min(1).max(200) });
const hasPassword = (hash) => !String(hash).startsWith('!');

r.post('/register', authLimiter, ah(async (req, res) => {
  const body = Register.parse(req.body);
  if (await db('users').where({ email: body.email }).first()) throw new HttpError(409, 'อีเมลนี้มีบัญชีแล้ว', 'email_taken');
  // Without email delivery (local dev) there is no way to verify, so ADMIN_EMAILS applies directly.
  const role = !mailEnabled() && config.adminEmails.includes(body.email) ? 'admin' : 'user';
  const [id] = await db('users').insert({
    email: body.email, display_name: body.display_name, role, password_hash: await bcrypt.hash(body.password, 11),
  });
  const userId = typeof id === 'object' ? id.id : id;
  await db('audit_log').insert({ user_id: userId, action: 'register', meta: JSON.stringify({ consent: 'terms+privacy', at: new Date().toISOString() }) });
  await setConsents(userId, body.consents, 'register');
  await createSession(res, userId);
  await sendVerification(userId).catch((e) => console.error('verification mail failed', e.message));
  ok(res, { id: userId, email: body.email, display_name: body.display_name, role, onboarded: false, email_verified: false }, 201);
}));

r.post('/login', authLimiter, ah(async (req, res) => {
  const { email, password } = Login.parse(req.body);
  const user = await db('users').where({ email }).first();
  if (user && !hasPassword(user.password_hash)) throw new HttpError(401, 'บัญชีนี้สมัครด้วย LINE กด "เข้าสู่ระบบด้วย LINE" หรือกด "ลืมรหัสผ่าน" เพื่อตั้งรหัสผ่าน', 'use_line');
  if (!user || !(await bcrypt.compare(password, user.password_hash))) throw new HttpError(401, 'อีเมลหรือรหัสผ่านไม่ถูกต้อง', 'bad_credentials');
  // ADMIN_EMAILS may be set after the account exists: apply it on login (verified inbox, or no mail at all).
  if (user.role !== 'admin' && config.adminEmails.includes(user.email) && (user.email_verified_at || !mailEnabled())) {
    await db('users').where({ id: user.id }).update({ role: 'admin' });
    user.role = 'admin';
  }
  await createSession(res, user.id);
  const profile = await db('user_profiles').where({ user_id: user.id }).first('onboarded_at');
  ok(res, { id: user.id, email: user.email, display_name: user.display_name, role: user.role, onboarded: Boolean(profile?.onboarded_at) });
}));

r.post('/logout', ah(async (req, res) => { await destroySession(req, res); ok(res, true); }));

r.get('/me', ah(async (req, res) => {
  if (!req.user) return ok(res, null);
  const [profile, user, providers] = await Promise.all([
    db('user_profiles').where({ user_id: req.user.id }).first(),
    db('users').where({ id: req.user.id }).first('email_verified_at', 'password_hash'),
    db('oauth_accounts').where({ user_id: req.user.id }).select('provider'),
  ]);
  ok(res, {
    ...req.user, onboarded: Boolean(profile?.onboarded_at), profile: profile || null, tier: await userTier(req.user.id),
    email_verified: Boolean(user?.email_verified_at), verification_required: mailEnabled(),
    has_password: hasPassword(user?.password_hash), providers: providers.map((p) => p.provider),
  });
}));

// ---------- password reset ----------
r.post('/forgot', mailLimiter, ah(async (req, res) => {
  const { email } = z.object({ email: z.string().trim().toLowerCase().email() }).parse(req.body);
  await sendPasswordReset(email).catch((e) => console.error('reset mail failed', e.message));
  // Same answer whether or not the account exists.
  ok(res, { sent: true, mail_enabled: mailEnabled() });
}));

r.post('/reset', authLimiter, ah(async (req, res) => {
  const { token, password } = z.object({ token: z.string().min(10).max(100), password: Password }).parse(req.body);
  const userId = await resetPassword(token, password);
  if (!userId) throw new HttpError(400, 'ลิงก์ไม่ถูกต้องหรือหมดอายุแล้ว ขอลิงก์ใหม่ได้ที่หน้าเข้าสู่ระบบ', 'bad_token');
  await createSession(res, userId);
  ok(res, true);
}));

r.post('/change-password', requireUser, authLimiter, ah(async (req, res) => {
  const { current, password } = z.object({ current: z.string().max(200).optional(), password: Password }).parse(req.body);
  const user = await db('users').where({ id: req.user.id }).first();
  if (hasPassword(user.password_hash) && !(current && (await bcrypt.compare(current, user.password_hash)))) throw new HttpError(400, 'รหัสผ่านเดิมไม่ถูกต้อง', 'bad_credentials');
  await db('users').where({ id: user.id }).update({ password_hash: await bcrypt.hash(password, 11) });
  // Keep this device signed in, sign out the others.
  await db('sessions').where({ user_id: user.id }).whereNot({ token_hash: sha256(req.cookies.sid || '') }).del();
  await db('audit_log').insert({ user_id: user.id, action: 'password_change' });
  ok(res, true);
}));

// ---------- email verification ----------
r.get('/verify-email', ah(async (req, res) => {
  const userId = await verifyEmail(String(req.query.token || ''));
  res.redirect(302, userId ? '/me.html?verified=1' : '/me.html?verified=0');
}));

r.post('/verify-email/resend', requireUser, mailLimiter, ah(async (req, res) => {
  if (!mailEnabled()) throw new HttpError(503, 'ระบบอีเมลยังไม่เปิดใช้งาน', 'mail_disabled');
  ok(res, { sent: await sendVerification(req.user.id) });
}));

// ---------- LINE Login (finishing a sign-up when LINE didn't share an email) ----------
r.get('/line/pending', ah(async (req, res) => {
  const p = unseal(req.cookies.line_pending);
  ok(res, p ? { name: p.name, needs_email: !p.email } : null);
}));

r.post('/line/complete', authLimiter, ah(async (req, res) => {
  const p = unseal(req.cookies.line_pending);
  if (!p) throw new HttpError(400, 'หมดเวลา กรุณาเข้าสู่ระบบด้วย LINE อีกครั้ง', 'line_expired');
  const body = z.object({
    email: p.email ? z.string().optional() : z.string().trim().toLowerCase().email().max(191),
    display_name: z.string().trim().min(1).max(100).optional(),
    accept_terms: z.literal(true, { message: 'ต้องยอมรับเงื่อนไขและนโยบายความเป็นส่วนตัว' }),
    consents: z.record(z.string(), z.boolean()).optional(),
  }).parse(req.body);
  const userId = await createLineUser(p, { email: body.email, displayName: body.display_name });
  await setConsents(userId, body.consents, 'register');
  res.clearCookie('line_pending', { path: '/' });
  await createSession(res, userId);
  ok(res, { id: userId, onboarded: false }, 201);
}));

export default r;

// ---------- LINE Login redirect endpoints (top-level, browser navigations) ----------
const cookieOpts = { httpOnly: true, secure: config.isProd, sameSite: 'lax', path: '/' };
const safeNext = (n) => (typeof n === 'string' && n.startsWith('/') && !n.startsWith('//') ? n : '/me.html');

export function lineStart(req, res) {
  if (!lineLoginEnabled()) return res.redirect(302, '/auth.html?error=line_disabled');
  const pkce = newPkce();
  const link = req.query.link === '1' && req.user ? req.user.id : null;
  res.cookie('line_oauth', seal({ ...pkce, next: safeNext(req.query.next), link }, 10 * 60000), { ...cookieOpts, maxAge: 10 * 60000 });
  res.redirect(302, lineAuthorizeUrl(pkce));
}

export async function lineCallback(req, res) {
  const flow = unseal(req.cookies.line_oauth);
  res.clearCookie('line_oauth', { path: '/' });
  if (req.query.error) return res.redirect(302, `/auth.html?error=${encodeURIComponent(req.query.error === 'access_denied' ? 'line_cancelled' : 'line_failed')}`);
  if (!flow || !req.query.code || req.query.state !== flow.state) return res.redirect(302, '/auth.html?error=line_state');
  try {
    const identity = await lineExchange({ code: String(req.query.code), codeVerifier: flow.codeVerifier, nonce: flow.nonce });
    if (flow.link) {
      if (req.user?.id !== flow.link) return res.redirect(302, '/auth.html?error=line_state');
      await resolveLineLogin(identity, { linkToUserId: flow.link });
      return res.redirect(302, '/me.html?line=linked#notify');
    }
    const result = await resolveLineLogin(identity);
    if (result.pending) {
      res.cookie('line_pending', seal(result.pending, 20 * 60000), { ...cookieOpts, maxAge: 20 * 60000 });
      return res.redirect(302, `/auth.html?mode=line&next=${encodeURIComponent(flow.next)}`);
    }
    await promoteIfAdmin(result.userId);
    await createSession(res, result.userId);
    const profile = await db('user_profiles').where({ user_id: result.userId }).first('onboarded_at');
    res.redirect(302, profile?.onboarded_at ? flow.next : `/onboarding.html?next=${encodeURIComponent(flow.next)}`);
  } catch (e) {
    console.error('LINE login failed', e.message);
    res.redirect(302, `/auth.html?error=${e.code === 'line_taken' ? 'line_taken' : 'line_failed'}`);
  }
}
