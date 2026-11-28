// Accounts: email verification, password reset/change, admin promotion, LINE Login (stubbed LINE endpoints).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { useTestDb } from './_testdb.js';

const dir = await useTestDb('acc', {

  MAIL_TRANSPORT: 'memory', APP_URL: 'http://app.test', ADMIN_EMAILS: 'boss@example.test',
  LINE_LOGIN_CHANNEL_ID: '1650000000', LINE_LOGIN_CHANNEL_SECRET: 'login-secret', LINE_CHANNEL_ACCESS_TOKEN: 'oa-token', LINE_CHANNEL_SECRET: 'oa-secret',
  MINIMAX_API_KEY: '', VAPID_PUBLIC_KEY: '', VAPID_PRIVATE_KEY: '',
});

const { db } = await import('../server/db.js');
const { createApp } = await import('../server/app.js');
const { outbox } = await import('../server/services/mailer.js');

let server;
let base;
const realFetch = globalThis.fetch;
let lineIdentity = { sub: 'Uline1', name: 'สมใจ', email: null };

class Browser {
  constructor() { this.cookies = new Map(); }
  header() { return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '); }
  store(res) {
    for (const c of res.headers.getSetCookie?.() || []) {
      const [pair] = c.split(';');
      const i = pair.indexOf('=');
      const k = pair.slice(0, i);
      const v = pair.slice(i + 1);
      if (!v || /expires=Thu, 01 Jan 1970/i.test(c)) this.cookies.delete(k); else this.cookies.set(k, v);
    }
  }
  async req(method, url, body) {
    const res = await realFetch(base + url, { method, redirect: 'manual', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch', Cookie: this.header() }, body: body ? JSON.stringify(body) : undefined });
    this.store(res);
    const ct = res.headers.get('content-type') || '';
    return { status: res.status, location: res.headers.get('location'), json: ct.includes('json') ? await res.json() : null };
  }
}
const lastMailLink = (to) => {
  const m = [...outbox].reverse().find((x) => x.to === to);
  return m?.text.match(/https?:\/\/\S+/)?.[0].replace('http://app.test', '');
};

before(async () => {
  await db.migrate.latest({ directory: path.resolve('db/migrations'), loadExtensions: ['.js'] });
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (u === 'https://api.line.me/oauth2/v2.1/token') {
      const p = new URLSearchParams(opts.body);
      assert.equal(p.get('code_verifier')?.length > 40, true, 'PKCE verifier is sent');
      return new Response(JSON.stringify({ id_token: 'idtok', access_token: 'at' }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (u === 'https://api.line.me/oauth2/v2.1/verify') {
      const p = new URLSearchParams(opts.body);
      assert.equal(p.get('client_id'), '1650000000');
      return new Response(JSON.stringify({ iss: 'https://access.line.me', aud: '1650000000', ...lineIdentity }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (u.startsWith('https://api.line.me')) return new Response('{}', { status: 200 });
    return realFetch(url, opts);
  };
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { globalThis.fetch = realFetch; server?.close(); await db.destroy(); });

test('register sends a verification email; the link verifies; unverified users cannot post stories', async () => {
  const b = new Browser();
  const r = await b.req('POST', '/api/auth/register', { email: 'a@example.test', password: 'pass-12345', display_name: 'เอ', accept_terms: true, consents: { personalization: true, ai_processing: true } });
  assert.equal(r.status, 201);
  assert.equal((await b.req('GET', '/api/auth/me')).json.data.email_verified, false);
  const blocked = await b.req('POST', '/api/stories', { agency: 'กรมทดสอบ', position: 'นักวิชาการ', title: 'เรื่องทดสอบ', body: 'ก'.repeat(60), consent: true });
  assert.equal(blocked.status, 403);
  assert.equal(blocked.json.error.code, 'email_unverified');
  const link = lastMailLink('a@example.test');
  assert.match(link, /^\/api\/auth\/verify-email\?token=/);
  const v = await b.req('GET', link);
  assert.equal(v.status, 302);
  assert.equal(v.location, '/me.html?verified=1');
  assert.equal((await b.req('GET', '/api/auth/me')).json.data.email_verified, true);
  assert.equal((await b.req('GET', link)).location, '/me.html?verified=0', 'links are single-use');
});

test('ADMIN_EMAILS grants admin only after the email is verified', async () => {
  const b = new Browser();
  const r = await b.req('POST', '/api/auth/register', { email: 'boss@example.test', password: 'pass-12345', display_name: 'บอส', accept_terms: true, consents: { personalization: true, ai_processing: true } });
  assert.equal(r.json.data.role, 'user');
  assert.equal((await b.req('GET', '/api/admin/overview')).status, 403);
  await b.req('GET', lastMailLink('boss@example.test'));
  assert.equal((await b.req('GET', '/api/auth/me')).json.data.role, 'admin');
});

test('logging in applies ADMIN_EMAILS to an existing verified account', async () => {
  await db('users').where({ email: 'boss@example.test' }).update({ role: 'user' }); // as if listed after signing up
  const r = await new Browser().req('POST', '/api/auth/login', { email: 'boss@example.test', password: 'pass-12345' });
  assert.equal(r.json.data.role, 'admin');
  // An unverified account on a site that sends mail stays a normal user.
  await db('users').where({ email: 'boss@example.test' }).update({ role: 'user', email_verified_at: null });
  const r2 = await new Browser().req('POST', '/api/auth/login', { email: 'boss@example.test', password: 'pass-12345' });
  assert.equal(r2.json.data.role, 'user');
  await db('users').where({ email: 'boss@example.test' }).update({ role: 'admin', email_verified_at: new Date() });
});

test('forgot password: same answer for unknown emails, reset signs out everywhere, token is single-use', async () => {
  const other = new Browser();
  await other.req('POST', '/api/auth/login', { email: 'a@example.test', password: 'pass-12345' });
  const before = outbox.length;
  const unknown = await new Browser().req('POST', '/api/auth/forgot', { email: 'nobody@example.test' });
  assert.equal(unknown.json.data.sent, true);
  assert.equal(outbox.length, before, 'no mail for unknown accounts');
  await new Browser().req('POST', '/api/auth/forgot', { email: 'a@example.test' });
  const link = lastMailLink('a@example.test');
  const token = new URL(`http://x${link}`).searchParams.get('token');
  const b = new Browser();
  assert.equal((await b.req('POST', '/api/auth/reset', { token, password: 'new-pass-999' })).status, 200);
  assert.equal((await b.req('GET', '/api/auth/me')).json.data.email, 'a@example.test', 'reset signs the user in');
  assert.equal((await other.req('GET', '/api/auth/me')).json.data, null, 'other sessions were revoked');
  assert.equal((await new Browser().req('POST', '/api/auth/reset', { token, password: 'again-123456' })).status, 400);
  assert.equal((await new Browser().req('POST', '/api/auth/login', { email: 'a@example.test', password: 'pass-12345' })).status, 401);
  assert.equal((await new Browser().req('POST', '/api/auth/login', { email: 'a@example.test', password: 'new-pass-999' })).status, 200);
});

test('expired reset tokens are rejected', async () => {
  await new Browser().req('POST', '/api/auth/forgot', { email: 'a@example.test' });
  const token = new URL(`http://x${lastMailLink('a@example.test')}`).searchParams.get('token');
  await db('auth_tokens').where({ purpose: 'reset' }).whereNull('used_at').update({ expires_at: '2000-01-01 00:00:00' });
  assert.equal((await new Browser().req('POST', '/api/auth/reset', { token, password: 'whatever-123' })).status, 400);
});

test('change password requires the current one and keeps only this session', async () => {
  const b = new Browser();
  const other = new Browser();
  await b.req('POST', '/api/auth/login', { email: 'a@example.test', password: 'new-pass-999' });
  await other.req('POST', '/api/auth/login', { email: 'a@example.test', password: 'new-pass-999' });
  assert.equal((await b.req('POST', '/api/auth/change-password', { current: 'wrong', password: 'changed-123' })).status, 400);
  assert.equal((await b.req('POST', '/api/auth/change-password', { current: 'new-pass-999', password: 'changed-123' })).status, 200);
  assert.ok((await b.req('GET', '/api/auth/me')).json.data);
  assert.equal((await other.req('GET', '/api/auth/me')).json.data, null);
});

async function lineRoundTrip(b, query = '') {
  const start = await b.req('GET', `/auth/line${query}`);
  assert.equal(start.status, 302);
  const auth = new URL(start.location);
  assert.equal(auth.origin, 'https://access.line.me');
  assert.equal(auth.searchParams.get('code_challenge_method'), 'S256');
  return b.req('GET', `/auth/line/callback?code=abc&state=${auth.searchParams.get('state')}`);
}

test('LINE Login without email: asks for email, creates an unverified account, links OA notifications', async () => {
  const b = new Browser();
  const cb = await lineRoundTrip(b, '?next=/exam.html');
  assert.equal(cb.location, '/auth.html?mode=line&next=%2Fexam.html');
  const pending = (await b.req('GET', '/api/auth/line/pending')).json.data;
  assert.deepEqual(pending, { name: 'สมใจ', needs_email: true });
  assert.equal((await b.req('POST', '/api/auth/line/complete', { email: 'a@example.test', accept_terms: true, consents: { personalization: true, ai_processing: true } })).status, 409, 'cannot take over an existing email');
  const done = await b.req('POST', '/api/auth/line/complete', { email: 'line@example.test', accept_terms: true, consents: { personalization: true, ai_processing: true } });
  assert.equal(done.status, 201);
  const me = (await b.req('GET', '/api/auth/me')).json.data;
  assert.equal(me.email, 'line@example.test');
  assert.equal(me.email_verified, false);
  assert.equal(me.has_password, false);
  assert.deepEqual(me.providers, ['line']);
  assert.ok(lastMailLink('line@example.test'), 'verification mail sent');
  assert.equal((await db('line_links').where({ line_user_id: 'Uline1' }).first()).user_id, me.id);
  // Password login explains that this account uses LINE.
  const pw = await new Browser().req('POST', '/api/auth/login', { email: 'line@example.test', password: 'anything-1' });
  assert.equal(pw.json.error.code, 'use_line');
  // Signing in again with LINE goes straight in.
  const again = new Browser();
  const cb2 = await lineRoundTrip(again);
  assert.match(cb2.location, /^\/onboarding\.html/);
  assert.equal((await again.req('GET', '/api/auth/me')).json.data.id, me.id);
});

test('LINE Login with a verified email links to the existing account', async () => {
  lineIdentity = { sub: 'Uline2', name: 'เอ', email: 'a@example.test' };
  const b = new Browser();
  await lineRoundTrip(b);
  const me = (await b.req('GET', '/api/auth/me')).json.data;
  assert.equal(me.email, 'a@example.test');
  assert.ok(me.providers.includes('line'));
});

test('LINE callback rejects a forged state', async () => {
  const b = new Browser();
  await b.req('GET', '/auth/line');
  const cb = await b.req('GET', '/auth/line/callback?code=abc&state=forged');
  assert.equal(cb.location, '/auth.html?error=line_state');
});

test('a signed-in user can connect LINE from the account page', async () => {
  lineIdentity = { sub: 'Uline3', name: 'บอส', email: null };
  const b = new Browser();
  await b.req('POST', '/api/auth/login', { email: 'boss@example.test', password: 'pass-12345' });
  const cb = await lineRoundTrip(b, '?link=1');
  assert.equal(cb.location, '/me.html?line=linked#notify');
  assert.ok((await b.req('GET', '/api/auth/me')).json.data.providers.includes('line'));
});
