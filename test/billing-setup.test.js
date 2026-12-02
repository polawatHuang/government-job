// ระบบชำระเงินยังไม่ได้ตั้งค่า: ผู้ใช้เห็นว่ายังเปิดไม่ได้ ส่วนผู้ดูแลเห็นว่าขาดค่าไหนบ้าง
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { useTestDb } from './_testdb.js';

await useTestDb('billingsetup', {
  ADMIN_EMAILS: 'admin@example.test', SMTP_HOST: '', MINIMAX_API_KEY: '',
  SLIP2GO_API_URL: '', SLIP2GO_SECRET_KEY: '', PROMPTPAY_ID: '', PAYMENT_RECEIVER_ACCOUNT: '', PAYMENT_RECEIVER_NAME_TH: '',
});
const { db } = await import('../server/db.js');
const { createApp } = await import('../server/app.js');

let server; let base; const jars = {};
before(async () => {
  await db.migrate.latest({ directory: path.resolve('db/migrations'), loadExtensions: ['.js'] });
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  for (const [who, email] of [['admin', 'admin@example.test'], ['member', 'member@example.test']]) {
    await call(who, 'POST', '/api/auth/register', { email, password: 'test-pass-123', display_name: who, accept_terms: true, consents: {} });
  }
});
after(async () => { server?.close(); await db.destroy(); });

async function call(who, method, url, body) {
  const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch', ...(jars[who] ? { Cookie: jars[who] } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get('set-cookie');
  if (set) jars[who] = set.split(';')[0];
  return { status: res.status, json: await res.json() };
}

test('ยังไม่ตั้งค่า: ทุกคนเห็นว่าปิดอยู่ และมีแต่ผู้ดูแลที่เห็นรายการค่าที่ขาด', async () => {
  const guest = (await call('guest', 'GET', '/api/billing/plans')).json.data;
  assert.equal(guest.billing_enabled, false);
  assert.equal(guest.billing_missing, undefined);
  const member = (await call('member', 'GET', '/api/billing/plans')).json.data;
  assert.equal(member.billing_missing, undefined);
  const admin = (await call('admin', 'GET', '/api/billing/plans')).json.data;
  assert.equal(admin.billing_enabled, false);
  assert.deepEqual(admin.billing_missing.map((m) => m.key), ['SLIP2GO_API_URL', 'SLIP2GO_SECRET_KEY', 'PROMPTPAY_ID', 'PAYMENT_RECEIVER_ACCOUNT']);
  assert.ok(admin.billing_missing.every((m) => m.label && m.group));
  assert.equal((await call('member', 'POST', '/api/billing/checkout', { plan: Object.keys(admin.plans)[0] })).status, 503);
});

test('ผู้ดูแลกรอกค่าครบในหน้าตั้งค่า API แล้ว ระบบชำระเงินเปิดทันทีโดยไม่ต้องรีสตาร์ท', async () => {
  const r = await call('admin', 'PUT', '/api/admin/settings', { changes: {
    SLIP2GO_API_URL: 'https://slip2go.test', SLIP2GO_SECRET_KEY: 'sk-test', PROMPTPAY_ID: '0812345678', PAYMENT_RECEIVER_NAME_TH: 'บริษัท ทดสอบ',
  } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const admin = (await call('admin', 'GET', '/api/billing/plans')).json.data;
  assert.equal(admin.billing_enabled, true);
  assert.deepEqual(admin.billing_missing, []);
  assert.equal((await call('member', 'GET', '/api/billing/plans')).json.data.billing_enabled, true);
  const co = await call('member', 'POST', '/api/billing/checkout', { plan: Object.keys(admin.plans)[0] });
  assert.equal(co.status, 201, JSON.stringify(co.json));
});
