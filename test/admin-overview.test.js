// หน้าแรกหลังบ้าน "งานที่ต้องทำ": ตัวเลขงานค้างใน /api/admin/overview (docs/changes/admin-dashboard-redesign ใบ 02)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { useTestDb } from './_testdb.js';

await useTestDb('adminoverview', { ADMIN_EMAILS: 'admin@example.test', SMTP_HOST: '', MINIMAX_API_KEY: '' });
const { db, now } = await import('../server/db.js');
const { createApp } = await import('../server/app.js');

let server; let base; const jars = {};
async function call(who, method, url, body) {
  const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch', ...(jars[who] ? { Cookie: jars[who] } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get('set-cookie');
  if (set) jars[who] = set.split(';')[0];
  return { status: res.status, json: await res.json() };
}
const ago = (hours) => new Date(Date.now() - hours * 3600000).toISOString().slice(0, 19).replace('T', ' ');

before(async () => {
  await db.migrate.latest({ directory: path.resolve('db/migrations'), loadExtensions: ['.js'] });
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  for (const [who, email] of [['admin', 'admin@example.test'], ['member', 'member@example.test']]) {
    await call(who, 'POST', '/api/auth/register', { email, password: 'test-pass-123', display_name: who, accept_terms: true, consents: {} });
  }
  const uid = (await db('users').where({ email: 'member@example.test' }).first('id')).id;
  let n = 0;
  const posting = (status) => ({ slug: `p-${++n}`, source_url: `https://x.test/${n}`, source_hash: `h${n}`, title: `ประกาศ ${n}`, status });
  await db('job_postings').insert([posting('needs_review'), posting('needs_review'), posting('needs_review'), posting('error'), posting('published'), posting('rejected')]);
  await db('line_contacts').insert([
    { line_user_id: 'U1', unread: 2, last_message_at: now() },
    { line_user_id: 'U2', unread: 1, handoff_at: now(), last_message_at: now() },
    { line_user_id: 'U3', unread: 0, last_message_at: now() },
    { line_user_id: 'U4', unread: 5 }, // ไม่เคยแชต 1:1 (ไม่อยู่ในกล่อง)
  ]);
  const pay = (o) => ({ user_id: uid, plan: 'pro_monthly', amount: 99, status: 'pending', attempts: 0, created_at: ago(1), ...o });
  await db('payments').insert([
    pay({ attempts: 2, error: 'ยอดเงินไม่ตรง' }), // นับ: ส่งสลิปแล้วตรวจไม่ผ่าน
    pay({ attempts: 1, error: 'สลิปซ้ำ', created_at: ago(2) }), // นับ
    pay({}), // ไม่นับ: ยังไม่ส่งสลิป
    pay({ attempts: 1, error: 'ยอดไม่ตรง', created_at: ago(30) }), // ไม่นับ: เกิน 24 ชั่วโมง
    pay({ status: 'paid', attempts: 1 }), // ไม่นับ: ผ่านแล้ว
    pay({ attempts: 1 }), // ไม่นับ: ไม่มีข้อผิดพลาด
  ]);
  const story = (o) => ({ user_id: uid, agency: 'กรม', position: 'นักวิชาการ', title: 'สอบติดแล้ว', body: 'เรื่องเล่า', verified: 'none', ...o });
  await db('stories').insert([story({ status: 'pending' }), story({ status: 'pending' }), story({ status: 'published', verified: 'pending' }), story({ status: 'published' })]);
  const sid = (await db('stories').where({ status: 'published' }).first('id')).id;
  await db('comments').insert([{ story_id: sid, user_id: uid, body: 'a', status: 'pending' }, { story_id: sid, user_id: uid, body: 'b', status: 'published' }]);
  await db('reports').insert([{ user_id: uid, target_type: 'story', target_id: sid, reason: 'สแปม' }, { user_id: uid, target_type: 'comment', target_id: 1, reason: 'ซ้ำ', resolved_at: now() }]);
  const cat = (await db('exam_categories').first('id'))?.id ?? (await db('exam_categories').insert({ slug: 'number-series', subject: 'analytic', name_th: 'อนุกรม', sort: 0 }).then(() => db('exam_categories').first('id'))).id;
  const q = (i, status) => ({ category_id: cat, stem: `โจทย์ ${i}`, choices: '["1","2","3","4"]', answer_index: 0, source_type: 'ai_generated', content_hash: `qh${i}`, status });
  await db('questions').insert([q(1, 'needs_review'), q(2, 'needs_review'), q(3, 'needs_review'), q(4, 'needs_review'), q(5, 'approved')]);
});
after(async () => { server?.close(); await db.destroy(); });

test('ตัวเลขงานค้างนับถูกทุกช่อง (ตามตาราง "นิยามงานค้าง" ใน spec)', async () => {
  const r = await call('admin', 'GET', '/api/admin/overview');
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.data.todo, {
    postings_review: 3, postings_error: 1,
    line_unread: 2, line_handoff: 1,
    payments_failed: 2,
    stories_pending: 2, stories_verify: 1, comments_pending: 1, reports_open: 1,
    questions_review: 4,
  });
});

test('มีสถานะระบบ และฟิลด์เดิมยังอยู่ครบ', async () => {
  const d = (await call('admin', 'GET', '/api/admin/overview')).json.data;
  for (const k of ['counts', 'ai_enabled', 'usage_today', 'usage_by_purpose', 'cron_runs', 'line']) assert.ok(k in d, k);
  assert.equal(d.billing_enabled, false);
  assert.equal(d.harvest_last, null, 'ยังไม่เคยดึงประกาศ');
  await db('cron_runs').insert({ job: 'harvest', status: 'error', started_at: ago(1), finished_at: ago(1), message: JSON.stringify({ status: 'error', phase: 'done', log: ['เริ่ม', 'เข้าเว็บไม่ได้'] }) });
  const h = (await call('admin', 'GET', '/api/admin/overview')).json.data.harvest_last;
  assert.equal(h.status, 'error');
  assert.equal(h.error, 'เข้าเว็บไม่ได้');
  assert.ok(h.started_at);
});

test('ผู้ใช้ทั่วไปและผู้ที่ไม่ล็อกอินเรียกไม่ได้', async () => {
  assert.equal((await call('member', 'GET', '/api/admin/overview')).status, 403);
  assert.equal((await call('guest', 'GET', '/api/admin/overview')).status, 401);
});
