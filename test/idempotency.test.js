// กันบันทึกซ้ำ: คำขอที่มี Idempotency-Key เดียวกันทำจริงครั้งเดียว
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { useTestDb } from './_testdb.js';

await useTestDb('idem', { SMTP_HOST: '', MINIMAX_API_KEY: '' });
const { db } = await import('../server/db.js');
const { createApp } = await import('../server/app.js');

let server; let base; let cookie;
before(async () => {
  await db.migrate.latest({ directory: path.resolve('db/migrations'), loadExtensions: ['.js'] });
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  const r = await fetch(`${base}/api/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' }, body: JSON.stringify({ email: 'i@example.test', password: 'test-pass-123', display_name: 'i', accept_terms: true, consents: {} }) });
  cookie = r.headers.get('set-cookie').split(';')[0];
});
after(async () => { server?.close(); await db.destroy(); });

const save = (key, label = 'งานใกล้บ้าน') => fetch(`${base}/api/me/searches`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch', Cookie: cookie, ...(key ? { 'Idempotency-Key': key } : {}) },
  body: JSON.stringify({ label, query: { q: 'นักวิชาการ' } }),
});
const count = async () => Number((await db('saved_searches').count({ n: '*' }))[0].n);

test('same key sent twice: one row, the second answer is the first one replayed', async () => {
  const before = await count();
  const a = await save('key-aaaaaaaa-1');
  const b = await save('key-aaaaaaaa-1');
  assert.equal(a.status, 201);
  assert.equal(b.status, 201);
  assert.equal(b.headers.get('idempotent-replayed'), 'true');
  assert.deepEqual(await b.json(), await a.json());
  assert.equal(await count(), before + 1);
});

test('a double tap that arrives together still saves once', async () => {
  const before = await count();
  const rs = await Promise.all([save('key-bbbbbbbb-2'), save('key-bbbbbbbb-2'), save('key-bbbbbbbb-2')]);
  const bodies = await Promise.all(rs.map((r) => r.json()));
  assert.ok(rs.every((r) => r.status === 201));
  assert.equal(new Set(bodies.map((b) => b.data.id)).size, 1);
  assert.equal(await count(), before + 1);
});

test('without a key, or with a new key, each request is its own', async () => {
  const before = await count();
  await save(); await save();
  await save('key-cccccccc-3'); await save('key-dddddddd-4');
  assert.equal(await count(), before + 4);
});

test('reusing a key for a different request is refused; a malformed key is rejected', async () => {
  await save('key-eeeeeeee-5', 'ชุดแรก');
  const r = await save('key-eeeeeeee-5', 'ชุดอื่น');
  assert.equal(r.status, 422);
  assert.equal((await r.json()).error.code, 'idempotency_key_reused');
  assert.equal((await save('bad key!')).status, 400);
});

test('validation errors are replayed too, and keys are per user', async () => {
  const bad = () => fetch(`${base}/api/me/searches`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch', Cookie: cookie, 'Idempotency-Key': 'key-ffffffff-6' }, body: '{"label":""}' });
  assert.equal((await bad()).status, 400);
  const again = await bad();
  assert.equal(again.status, 400);
  assert.equal(again.headers.get('idempotent-replayed'), 'true');
  const row = await db('idempotency_keys').where({ idem_key: 'key-ffffffff-6' }).first();
  assert.match(row.scope, /^u:\d+$/);
});
