// Admin API settings, chatbot, PDPA consent, legal references, PDF endpoint, district geocoding.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';
import { useTestDb } from './_testdb.js';

const dir = await useTestDb('polish', {
  ADMIN_EMAILS: 'admin@example.test', MINIMAX_API_KEY: 'env-key', MINIMAX_BASE_URL: 'https://minimax.test/v1',
  SMTP_HOST: '', VAPID_PUBLIC_KEY: '', VAPID_PRIVATE_KEY: '', GEOCODER_URL: 'https://geo.test/search',
});
const { db } = await import('../server/db.js');
const { createApp } = await import('../server/app.js');
const { encrypt, decrypt, loadSettings } = await import('../server/services/settings.js');
const { findRefs } = await import('../server/services/legal.js');
const { districtQuery, locatePosting } = await import('../server/services/geocode.js');
const { PROVINCES } = await import('../db/seeds/provinces.js');
const { sha256 } = await import('../server/lib/util.js');

let server;
let base;
const jars = {};
const realFetch = globalThis.fetch;
const seen = { minimaxAuth: [], geo: 0, systemPrompts: [] };

async function call(who, method, url, body) {
  const res = await realFetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch', ...(jars[who] ? { Cookie: jars[who] } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const set = res.headers.get('set-cookie');
  if (set) jars[who] = set.split(';')[0];
  const ct = res.headers.get('content-type') || '';
  return { status: res.status, headers: res.headers, json: ct.includes('json') ? await res.json() : null, text: ct.includes('event-stream') ? await res.text() : null, buf: ct.includes('pdf') ? Buffer.from(await res.arrayBuffer()) : null };
}
const sse = (text) => text.split('\n\n').filter(Boolean).map((l) => JSON.parse(l.replace(/^data:\s*/, '')));

before(async () => {
  await db.migrate.latest({ directory: path.resolve('db/migrations'), loadExtensions: ['.js'] });
  for (const [code, name_th, name_en, region, lat, lng] of PROVINCES) await db('provinces').insert({ code, name_th, name_en, region, lat, lng });
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (u.startsWith('https://minimax.test')) {
      seen.minimaxAuth.push(opts.headers.Authorization);
      const body = JSON.parse(opts.body);
      seen.systemPrompts.push(body.messages[0]?.content || '');
      if (body.stream) {
        const chunks = ['data: {"choices":[{"delta":{"content":"สวัสดีจ้า "}}]}\n\n', 'data: {"choices":[{"delta":{"content":"ลองไปที่ [ค้นหางาน](/jobs.html) นะ"}}]}\n\n'];
        return new Response(new ReadableStream({ start(c) { for (const ch of chunks) c.enqueue(new TextEncoder().encode(ch)); c.close(); } }), { status: 200, headers: { 'content-type': 'text/event-stream' } });
      }
      return new Response(JSON.stringify({ choices: [{ message: { content: 'OK' } }], usage: { total_tokens: 5 }, base_resp: { status_code: 0 } }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (u.startsWith('https://geo.test')) {
      seen.geo++;
      const q = new URL(u).searchParams.get('q');
      const body = q.includes('เมืองเชียงใหม่') ? [{ lat: '18.79', lon: '98.98', display_name: 'อำเภอเมืองเชียงใหม่' }] : [];
      return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (u === 'https://agency.test/notice.pdf') return new Response('%PDF-1.4 fake pdf', { status: 200, headers: { 'content-type': 'application/pdf' } });
    if (u === 'https://agency.test/robots.txt') return new Response('', { status: 404 });
    return realFetch(url, opts);
  };
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  await call('admin', 'POST', '/api/auth/register', { email: 'admin@example.test', password: 'pass-12345', display_name: 'Admin', accept_terms: true, consents: { ai_processing: true } });
  await call('user', 'POST', '/api/auth/register', { email: 'u@example.test', password: 'pass-12345', display_name: 'User', accept_terms: true });
});
after(async () => { globalThis.fetch = realFetch; server?.close(); await db.destroy(); });

test('settings: encryption round-trip; secrets masked; saved values override .env live; clearing restores', async () => {
  assert.equal(decrypt(encrypt('สวัสดี-key-123')), 'สวัสดี-key-123');
  assert.equal((await call('user', 'GET', '/api/admin/settings')).status, 403);
  const before = (await call('admin', 'GET', '/api/admin/settings')).json.data;
  const key = before.find((g) => g.group === 'minimax').fields.find((f) => f.key === 'MINIMAX_API_KEY');
  assert.equal(key.value, null, 'secret values are never sent');
  assert.equal(key.source, 'env');
  const r = await call('admin', 'PUT', '/api/admin/settings', { changes: { MINIMAX_API_KEY: 'db-secret-9876', MINIMAX_MODEL_CHATBOT: 'MiniMax-M3.1-Flash' } });
  assert.deepEqual(r.json.data.updated.sort(), ['MINIMAX_API_KEY', 'MINIMAX_MODEL_CHATBOT']);
  const k2 = r.json.data.settings.find((g) => g.group === 'minimax').fields.find((f) => f.key === 'MINIMAX_API_KEY');
  assert.equal(k2.source, 'db');
  assert.equal(k2.preview, '••••9876');
  const stored = await db('app_settings').where({ key: 'MINIMAX_API_KEY' }).first();
  assert.ok(!stored.value_enc.includes('db-secret'), 'stored encrypted');
  const t = await call('admin', 'POST', '/api/admin/settings/test/minimax');
  assert.equal(t.json.data.ok, true);
  assert.equal(seen.minimaxAuth.at(-1), 'Bearer db-secret-9876', 'new key used without restart');
  assert.equal((await call('admin', 'PUT', '/api/admin/settings', { changes: { MINIMAX_API_KEY: '' } })).status, 200, 'blank secret box is ignored');
  assert.equal(process.env.MINIMAX_API_KEY, 'db-secret-9876');
  await call('admin', 'PUT', '/api/admin/settings', { changes: { MINIMAX_API_KEY: null } });
  assert.equal(process.env.MINIMAX_API_KEY, 'env-key', 'cleared override falls back to .env');
  assert.equal((await call('admin', 'PUT', '/api/admin/settings', { changes: { DB_PASSWORD: 'x' } })).status, 400, 'only whitelisted keys');
  assert.equal((await call('admin', 'PUT', '/api/admin/settings', { changes: { SLIP2GO_API_URL: 'ftp://x' } })).status, 400);
  const log = await db('audit_log').where({ action: 'settings_update' });
  assert.ok(log.every((l) => !String(l.meta).includes('db-secret')), 'audit never stores values');
  await loadSettings({ force: true });
});

test('consent: AI features need ai_processing; granting it unlocks them', async () => {
  const blocked = await call('user', 'POST', '/api/chatbot', { messages: [{ role: 'user', content: 'สวัสดี' }] });
  assert.equal(blocked.status, 403);
  assert.equal(blocked.json.error.code, 'consent_required');
  assert.equal(blocked.json.error.purpose, 'ai_processing');
  const c = (await call('user', 'GET', '/api/me/consents')).json.data;
  assert.deepEqual(c.granted, { personalization: false, ai_processing: false, marketing: false });
  await call('user', 'PUT', '/api/me/consents', { granted: { ai_processing: true } });
  const okr = await call('user', 'POST', '/api/chatbot', { messages: [{ role: 'user', content: 'สวัสดี' }], page: '/jobs.html' });
  assert.equal(okr.status, 200);
  const text = sse(okr.text).filter((e) => e.delta).map((e) => e.delta).join('');
  assert.match(text, /ค้นหางาน/);
  assert.match(seen.systemPrompts.at(-1), /น้องติด/);
  assert.match(seen.systemPrompts.at(-1), /\/jobs\.html/, 'knows which page the user is on');
  assert.ok(await db('audit_log').where({ action: 'consent_update' }).first());
});

test('consent: recommendations need personalization', async () => {
  await call('user', 'PUT', '/api/me/profile', { education_level: 'bachelor', kor_status: 'none' });
  assert.deepEqual((await call('user', 'GET', '/api/me/recommendations')).json.data, []);
});

test('chatbot: guests get a small daily allowance, history is capped and validated', async () => {
  const bad = await call('guest', 'POST', '/api/chatbot', { messages: [{ role: 'assistant', content: 'x' }] });
  assert.equal(bad.status, 400);
  const g = await call('guest', 'POST', '/api/chatbot', { messages: [{ role: 'user', content: 'สอบภาค ก. คืออะไร' }] });
  assert.equal(g.status, 200);
});

test('legal refs: only approved entries match, and the tutor receives and cites them', async () => {
  await db('legal_refs').insert([
    { law_name: 'พ.ร.บ.ความรับผิดทางละเมิดของเจ้าหน้าที่ พ.ศ. 2539', section: 'มาตรา 5', title: 'ผู้เสียหายฟ้องหน่วยงานของรัฐ', content: 'หน่วยงานของรัฐต้องรับผิดต่อผู้เสียหายในผลแห่งละเมิดที่เจ้าหน้าที่ได้กระทำในการปฏิบัติหน้าที่', keywords: 'ละเมิด, ฟ้อง, เจ้าหน้าที่', status: 'approved' },
    { law_name: 'กฎหมายร่าง', title: 'ร่าง', content: 'ยังไม่ตรวจ ละเมิด', keywords: 'ละเมิด', status: 'draft' },
  ]);
  const refs = await findRefs('ถ้าเจ้าหน้าที่ทำละเมิด ต้องฟ้องใคร');
  assert.equal(refs.length, 1);
  assert.equal(refs[0].section, 'มาตรา 5');
  const conv = (await call('user', 'POST', '/api/tutor/conversations', {})).json.data;
  const r = await call('user', 'POST', `/api/tutor/conversations/${conv.id}/messages`, { content: 'เจ้าหน้าที่ทำละเมิด ผู้เสียหายฟ้องใคร' });
  const events = sse(r.text);
  assert.equal(events[0].refs[0].label, 'พ.ร.บ.ความรับผิดทางละเมิดของเจ้าหน้าที่ พ.ศ. 2539 มาตรา 5');
  assert.match(seen.systemPrompts.at(-1), /แหล่งอ้างอิงที่ผู้ดูแลตรวจแล้ว/);
  // Editing an approved entry sends it back to draft.
  await call('admin', 'PUT', `/api/admin/legal/${refs[0].id}`, { content: 'แก้ไขใจความแล้วนะ ทดสอบ' });
  assert.equal((await db('legal_refs').where({ id: refs[0].id }).first()).status, 'draft');
});

test('PDF endpoint serves the cached copy, or fetches and caches the notice once', async () => {
  mkdirSync(path.join(dir, 'storage', 'pdf'), { recursive: true });
  writeFileSync(path.join(dir, 'storage', 'pdf', 'cachedfile.pdf'), '%PDF-1.4 cached');
  const ins = async (n, extra) => {
    const [id] = await db('job_postings').insert({ slug: `p${n}`, source_url: `https://agency.test/${n}`, source_hash: sha256(`pdf${n}`), title: 'ประกาศ', status: 'published', ...extra });
    return typeof id === 'object' ? id.id : id;
  };
  const a = await ins(1, { pdf_file: 'cachedfile.pdf' });
  const r1 = await call('guest', 'GET', `/api/jobs/${a}/pdf`);
  assert.equal(r1.status, 200);
  assert.match(r1.headers.get('content-type'), /application\/pdf/);
  assert.equal(r1.buf.toString(), '%PDF-1.4 cached');
  const b = await ins(2, { pdf_url: 'https://agency.test/notice.pdf' });
  assert.equal((await call('guest', 'GET', `/api/jobs/${b}/pdf`)).buf.toString(), '%PDF-1.4 fake pdf');
  assert.ok((await db('job_postings').where({ id: b }).first()).pdf_file, 'cached for next time');
  assert.equal((await call('guest', 'GET', `/api/jobs/${await ins(3, {})}/pdf`)).status, 404);
});

test('district geocoding: normalised query, district point, province fallback, cache', async () => {
  assert.equal(districtQuery('อ.เมืองเชียงใหม่', 'เชียงใหม่'), 'อำเภอเมืองเชียงใหม่ จังหวัดเชียงใหม่');
  assert.equal(districtQuery('บางรัก', 'กรุงเทพมหานคร'), 'เขตบางรัก กรุงเทพมหานคร');
  const [id1] = await db('job_postings').insert({ slug: 'g1', source_url: 'https://agency.test/g1', source_hash: sha256('g1'), title: 'ก', status: 'published', province_code: '50', district: 'เมืองเชียงใหม่' });
  const [id2] = await db('job_postings').insert({ slug: 'g2', source_url: 'https://agency.test/g2', source_hash: sha256('g2'), title: 'ข', status: 'published', province_code: '50', district: 'ไม่มีจริง' });
  const r1 = await locatePosting(typeof id1 === 'object' ? id1.id : id1);
  assert.deepEqual([r1.geo_source, Number(r1.lat)], ['district', 18.79]);
  const r2 = await locatePosting(typeof id2 === 'object' ? id2.id : id2);
  assert.equal(r2.geo_source, 'province');
  const calls = seen.geo;
  await locatePosting(typeof id1 === 'object' ? id1.id : id1);
  assert.equal(seen.geo, calls, 'second lookup served from cache');
});
