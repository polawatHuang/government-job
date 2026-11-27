// Password reset, email verification and LINE Login.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { db, now } from '../db.js';
import { config } from '../config.js';
import { randomToken, sha256 } from '../lib/util.js';
import { appLink, layout, mailEnabled, sendMail } from './mailer.js';

const env = (k, d = '') => process.env[k] ?? d;
const sqlTime = (ms) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
export const TTL = { reset: 60 * 60000, verify: 3 * 24 * 3600000 };

export async function issueToken(userId, purpose) {
  // One live token per purpose: issuing a new one invalidates older links.
  await db('auth_tokens').where({ user_id: userId, purpose }).whereNull('used_at').del();
  const token = randomToken(32);
  await db('auth_tokens').insert({ token_hash: sha256(token), user_id: userId, purpose, expires_at: sqlTime(Date.now() + TTL[purpose]) });
  return token;
}

/** Marks the token used and returns its user id, or null if invalid/expired/used. */
export async function consumeToken(token, purpose) {
  if (!token || token.length > 100) return null;
  const row = await db('auth_tokens').where({ token_hash: sha256(token), purpose }).whereNull('used_at').where('expires_at', '>', now()).first();
  if (!row) return null;
  const n = await db('auth_tokens').where({ token_hash: row.token_hash }).whereNull('used_at').update({ used_at: now() });
  return n ? row.user_id : null;
}

export async function sendPasswordReset(email) {
  const user = await db('users').where({ email: String(email).toLowerCase() }).first();
  if (!user) return false; // the caller always answers the same way, so this does not reveal accounts
  const token = await issueToken(user.id, 'reset');
  const url = appLink(`/reset.html?token=${token}`);
  await sendMail({
    to: user.email, subject: 'ตั้งรหัสผ่านใหม่ - สอบติด.ไทย',
    text: `สวัสดี ${user.display_name}\nกดลิงก์นี้เพื่อตั้งรหัสผ่านใหม่ (ใช้ได้ 1 ชั่วโมง)\n${url}\n\nถ้าคุณไม่ได้ขอ ไม่ต้องทำอะไร`,
    html: layout({ title: 'ตั้งรหัสผ่านใหม่', lines: [`สวัสดี ${user.display_name}`, 'มีคำขอตั้งรหัสผ่านใหม่สำหรับบัญชีของคุณ ลิงก์นี้ใช้ได้ 1 ชั่วโมงและใช้ได้ครั้งเดียว'], button: { label: 'ตั้งรหัสผ่านใหม่', url }, footer: 'ถ้าคุณไม่ได้ขอ รหัสผ่านเดิมยังใช้ได้ตามปกติ' }),
  });
  return true;
}

export async function resetPassword(token, password) {
  const userId = await consumeToken(token, 'reset');
  if (!userId) return null;
  await db('users').where({ id: userId }).update({ password_hash: await bcrypt.hash(password, 11), email_verified_at: db.raw('COALESCE(email_verified_at, ?)', [now()]) });
  await db('sessions').where({ user_id: userId }).del(); // sign out everywhere
  await db('audit_log').insert({ user_id: userId, action: 'password_reset' });
  await promoteIfAdmin(userId); // the reset link proved inbox ownership
  return userId;
}

export async function sendVerification(userId) {
  const user = await db('users').where({ id: userId }).first();
  if (!user || user.email_verified_at) return false;
  const token = await issueToken(userId, 'verify');
  const url = appLink(`/api/auth/verify-email?token=${token}`);
  return sendMail({
    to: user.email, subject: 'ยืนยันอีเมลของคุณ - สอบติด.ไทย',
    text: `สวัสดี ${user.display_name}\nกดลิงก์นี้เพื่อยืนยันอีเมล (ใช้ได้ 3 วัน)\n${url}`,
    html: layout({ title: 'ยืนยันอีเมลของคุณ', lines: [`ยินดีต้อนรับ ${user.display_name}! 🎉`, 'ยืนยันอีเมลเพื่อรับการแจ้งเตือนประกาศใหม่ วันปิดรับสมัคร และใช้งานได้ครบทุกฟีเจอร์'], button: { label: 'ยืนยันอีเมล', url } }),
  });
}

export async function verifyEmail(token) {
  const userId = await consumeToken(token, 'verify');
  if (!userId) return null;
  await db('users').where({ id: userId }).whereNull('email_verified_at').update({ email_verified_at: now() });
  await promoteIfAdmin(userId);
  return userId;
}

/**
 * Actions that need a proven email (posting publicly, paying). Not enforced when the site
 * cannot send email at all, otherwise nobody could ever pass it.
 */
export function needsVerifiedEmail(user) {
  return mailEnabled() && !user.email_verified_at;
}

// ---------------------------------------------------------------- LINE Login (OpenID Connect)
// Docs: https://developers.line.biz/en/docs/line-login/integrate-line-login/
export const lineLoginEnabled = () => Boolean(env('LINE_LOGIN_CHANNEL_ID') && env('LINE_LOGIN_CHANNEL_SECRET'));
export const lineRedirectUri = () => `${config.appUrl}/auth/line/callback`;

const b64url = (buf) => Buffer.from(buf).toString('base64url');

/** Signed, short-lived cookie values (state, PKCE verifier, pending sign-ups). */
export function seal(obj, ttlMs) {
  const body = b64url(JSON.stringify({ ...obj, exp: Date.now() + ttlMs }));
  const mac = b64url(createHmac('sha256', config.sessionSecret).update(body).digest());
  return `${body}.${mac}`;
}
export function unseal(value) {
  const [body, mac] = String(value || '').split('.');
  if (!body || !mac) return null;
  const expected = createHmac('sha256', config.sessionSecret).update(body).digest();
  const given = Buffer.from(mac, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const obj = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    return obj.exp > Date.now() ? obj : null;
  } catch { return null; }
}

export function lineAuthorizeUrl({ state, nonce, codeVerifier }) {
  const challenge = b64url(createHash('sha256').update(codeVerifier).digest());
  const q = new URLSearchParams({
    response_type: 'code', client_id: env('LINE_LOGIN_CHANNEL_ID'), redirect_uri: lineRedirectUri(), state, nonce,
    scope: 'openid profile email', code_challenge: challenge, code_challenge_method: 'S256',
    bot_prompt: 'normal', // offer to add the Official Account as a friend in the same flow
  });
  return `https://access.line.me/oauth2/v2.1/authorize?${q}`;
}

export const newPkce = () => ({ state: randomToken(16), nonce: randomToken(16), codeVerifier: b64url(randomBytes(48)) });

/** Exchange the code, then let LINE verify the ID token (signature, audience, expiry, nonce). */
export async function lineExchange({ code, codeVerifier, nonce }) {
  const tokenRes = await fetch('https://api.line.me/oauth2/v2.1/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: lineRedirectUri(), client_id: env('LINE_LOGIN_CHANNEL_ID'), client_secret: env('LINE_LOGIN_CHANNEL_SECRET'), code_verifier: codeVerifier }),
    signal: AbortSignal.timeout(15_000),
  });
  const tok = await tokenRes.json().catch(() => ({}));
  if (!tokenRes.ok || !tok.id_token) throw new Error(`LINE token: ${tok.error_description || tok.error || tokenRes.status}`);
  const verifyRes = await fetch('https://api.line.me/oauth2/v2.1/verify', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ id_token: tok.id_token, client_id: env('LINE_LOGIN_CHANNEL_ID'), nonce }),
    signal: AbortSignal.timeout(15_000),
  });
  const claims = await verifyRes.json().catch(() => ({}));
  if (!verifyRes.ok || !claims.sub) throw new Error(`LINE verify: ${claims.error_description || verifyRes.status}`);
  return { sub: claims.sub, name: claims.name || 'ผู้ใช้ LINE', email: claims.email ? String(claims.email).toLowerCase() : null };
}

/** If the LINE Login and Messaging API channels share a provider, the same id receives OA pushes. */
async function linkForNotifications(userId, lineUserId) {
  if (!env('LINE_CHANNEL_ACCESS_TOKEN')) return;
  const taken = await db('line_links').where({ line_user_id: lineUserId }).first();
  if (taken && taken.user_id !== userId) return;
  await db('line_links').insert({ user_id: userId, line_user_id: lineUserId, linked_at: now() }).onConflict('user_id').merge();
}

/**
 * Resolve a LINE identity to a user.
 * Returns { userId } to sign in, or { pending } when we still need an email (LINE did not share one).
 */
export async function resolveLineLogin(identity, { linkToUserId = null } = {}) {
  const existing = await db('oauth_accounts').where({ provider: 'line', subject: identity.sub }).first();
  if (linkToUserId) {
    if (existing && existing.user_id !== linkToUserId) throw Object.assign(new Error('บัญชี LINE นี้ผูกกับผู้ใช้อื่นอยู่แล้ว'), { code: 'line_taken' });
    if (!existing) await db('oauth_accounts').insert({ provider: 'line', subject: identity.sub, user_id: linkToUserId, email: identity.email });
    await linkForNotifications(linkToUserId, identity.sub);
    return { userId: linkToUserId, linked: true };
  }
  if (existing) { await linkForNotifications(existing.user_id, identity.sub); return { userId: existing.user_id }; }
  if (identity.email) {
    // LINE only releases emails the user has verified with LINE, so matching accounts are linked.
    const user = await db('users').where({ email: identity.email }).first();
    if (user) {
      await db('oauth_accounts').insert({ provider: 'line', subject: identity.sub, user_id: user.id, email: identity.email });
      await db('users').where({ id: user.id }).whereNull('email_verified_at').update({ email_verified_at: now() });
      await linkForNotifications(user.id, identity.sub);
      return { userId: user.id };
    }
  }
  return { pending: identity };
}

/** Finish a LINE sign-up: needs terms acceptance, and an email if LINE didn't provide one. */
export async function createLineUser(identity, { email, displayName }) {
  const finalEmail = (identity.email || email || '').toLowerCase();
  if (await db('users').where({ email: finalEmail }).first('id')) {
    throw Object.assign(new Error('อีเมลนี้มีบัญชีอยู่แล้ว เข้าสู่ระบบด้วยอีเมลแล้วกด "เชื่อมบัญชี LINE" ในหน้าของฉัน'), { status: 409, code: 'email_taken' });
  }
  const role = config.adminEmails.includes(finalEmail) && identity.email ? 'admin' : 'user';
  const [id] = await db('users').insert({
    email: finalEmail, display_name: (displayName || identity.name).slice(0, 100), role,
    password_hash: `!line:${randomToken(24)}`, // no password yet; "forgot password" can set one
    email_verified_at: identity.email ? now() : null,
  });
  const userId = typeof id === 'object' ? id.id : id;
  await db('oauth_accounts').insert({ provider: 'line', subject: identity.sub, user_id: userId, email: identity.email });
  await db('audit_log').insert({ user_id: userId, action: 'register', meta: JSON.stringify({ via: 'line', consent: 'terms+privacy', at: new Date().toISOString() }) });
  await linkForNotifications(userId, identity.sub);
  if (!identity.email) await sendVerification(userId);
  return userId;
}

/** Admin role is granted only once the address in ADMIN_EMAILS is proven to belong to the user. */
export async function promoteIfAdmin(userId) {
  const u = await db('users').where({ id: userId }).first('email', 'email_verified_at', 'role');
  if (u && u.role !== 'admin' && u.email_verified_at && config.adminEmails.includes(u.email)) await db('users').where({ id: userId }).update({ role: 'admin' });
}
