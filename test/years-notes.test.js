// Exams by year (questions tagged with a ก.พ. paper year/round) and study notes.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { useTestDb } from './_testdb.js';

await useTestDb('years', { ADMIN_EMAILS: 'admin@example.test', SMTP_HOST: '', MINIMAX_API_KEY: '' });

const { db } = await import('../server/db.js');
const { createApp } = await import('../server/app.js');
const { CATEGORIES } = await import('../db/seeds/exam-categories.js');
const { STUDY_NOTES } = await import('../db/seeds/study-notes.js');

let server;
let base;
const jars = {};

before(async () => {
  await db.migrate.latest({ directory: path.resolve('db/migrations'), loadExtensions: ['.js'] });
  let sort = 0;
  for (const [slug, subject, name_th, icon, description] of CATEGORIES) await db('exam_categories').insert({ slug, subject, name_th, icon, description, sort: sort++ });
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  for (const [who, email] of [['admin', 'admin@example.test'], ['learner', 'learner@example.test']]) {
    await call(who, 'POST', '/api/auth/register', { email, password: 'test-pass-123', display_name: who, accept_terms: true, consents: {} });
  }
});
after(async () => { server?.close(); await db.destroy(); });

async function call(who, method, url, body) {
  const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch', ...(jars[who] ? { Cookie: jars[who] } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get('set-cookie');
  if (set) jars[who] = set.split(';')[0];
  return { status: res.status, json: await res.json().catch(() => null) };
}

const q = (stem, category, exam_order) => ({ stem, choices: [`${stem} ก`, `${stem} ข`, `${stem} ค`, `${stem} ง`], answer_index: 1, category, exam_order });

test('study notes are seeded and readable without signing in', async () => {
  const list = await call(null, 'GET', '/api/exam/notes');
  assert.equal(list.status, 200);
  assert.equal(list.json.data.length, STUDY_NOTES.length);
  assert.ok(list.json.data.every((n) => n.title && !('body' in n)), 'list has no bodies');
  const one = await call(null, 'GET', '/api/exam/notes/civil-service-act-2551');
  assert.match(one.json.data.body, /ก\.พ\.ค\./);
  assert.equal((await call(null, 'GET', '/api/exam/notes/nope')).status, 404);
  // Every note pointing at a category points at a real one.
  const slugs = new Set(CATEGORIES.map((c) => c[0]));
  for (const n of STUDY_NOTES) if (n[1]) assert.ok(slugs.has(n[1]), n[0]);
});

test('no year sets until tagged questions are approved', async () => {
  const r = await call(null, 'GET', '/api/exam/years');
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.data.sets, []);
  const start = await call('learner', 'POST', '/api/exam/attempts', { mode: 'year', year: 2569, round: 'Paper & Pencil' });
  assert.equal(start.status, 404);
  assert.match(start.json.error.message, /ยังไม่มีข้อสอบของปีนี้/);
});

test('importing a year paper requires source and license; items carry their own category and order', async () => {
  const cat = await db('exam_categories').where({ slug: 'number-series' }).first();
  const noLicense = await call('admin', 'POST', '/api/admin/questions', { category_id: cat.id, exam_year: 2569, exam_round: 'Paper & Pencil', questions: [q('ข้อหนึ่ง', 'number-series', 1)] });
  assert.equal(noLicense.status, 400);
  assert.match(noLicense.json.error.message, /แหล่งที่มาและสิทธิ์/);

  const r = await call('admin', 'POST', '/api/admin/questions', {
    category_id: cat.id, source_type: 'public', source_note: 'ชุดทดสอบ (ได้รับอนุญาต)', license: 'ได้รับอนุญาตเป็นหนังสือ', exam_year: 2569, exam_round: 'Paper & Pencil',
    questions: [q('ข้ออังกฤษ', 'eng-grammar', 3), q('ข้อกฎหมาย', 'civil-tort', 4), q('ข้ออนุกรม', 'number-series', 1), q('ข้อเหตุผล', 'symbol-logic', 2), q('ไม่รู้หมวด', 'xx', 5)],
  });
  assert.equal(r.status, 201);
  assert.equal(r.json.data.created, 4);
  assert.equal(r.json.data.invalid.length, 1);
  const rows = await db('questions').where({ exam_year: 2569 }).orderBy('exam_order');
  assert.deepEqual(rows.map((x) => x.exam_order), [1, 2, 3, 4]);
  assert.ok(rows.every((x) => x.exam_round === 'Paper & Pencil' && x.status === 'needs_review'));
  assert.deepEqual((await call(null, 'GET', '/api/exam/years')).json.data.sets, [], 'not listed before approval');
  // A second, older set to check ordering of the list.
  await call('admin', 'POST', '/api/admin/questions', { category_id: cat.id, source_type: 'public', source_note: 'ชุดเก่า', license: 'อนุญาต', exam_year: 2567, questions: [q('ปีเก่า', 'analogy', 1)] });
  await db('questions').whereNotNull('exam_year').update({ status: 'approved' });
});

test('learners pick a year and sit that paper in order, timed and with attribution', async () => {
  const sets = (await call(null, 'GET', '/api/exam/years')).json.data.sets;
  assert.deepEqual(sets.map((s) => [s.year, s.round, s.total]), [[2569, 'Paper & Pencil', 4], [2567, null, 1]]);
  assert.deepEqual(sets[0].by_subject, { analytic: 2, english: 1, civil: 1 });
  assert.equal(sets[0].title, 'ข้อสอบ ก.พ. ปี 2569 (Paper & Pencil)');

  const start = await call('learner', 'POST', '/api/exam/attempts', { mode: 'year', year: 2569, round: 'Paper & Pencil' });
  assert.equal(start.status, 201);
  const a = (await call('learner', 'GET', `/api/exam/attempts/${start.json.data.id}`)).json.data;
  assert.equal(a.title, 'ข้อสอบ ก.พ. ปี 2569 (Paper & Pencil)');
  assert.deepEqual(a.questions.map((x) => x.stem), ['ข้ออนุกรม', 'ข้อเหตุผล', 'ข้ออังกฤษ', 'ข้อกฎหมาย']);
  assert.equal(a.questions[0].source, 'ชุดทดสอบ (ได้รับอนุญาต)');
  assert.equal(a.time_limit_sec, 600, 'short sets get at least 10 minutes');
  assert.ok(a.deadline_at);
  assert.equal(a.questions[0].correct, undefined, 'no answers before submitting');

  // Free tier: one timed full paper a day (shared with the mock exam quota).
  const again = await call('learner', 'POST', '/api/exam/attempts', { mode: 'year', year: 2567 });
  assert.equal(again.status, 402);
  assert.equal((await call('admin', 'POST', '/api/admin/subscriptions', { email: 'learner@example.test', plan: 'pro_monthly' })).status, 201);
  // A round that does not exist, and a year with no round named.
  assert.equal((await call('learner', 'POST', '/api/exam/attempts', { mode: 'year', year: 2569, round: 'e-Exam' })).status, 404);
  assert.equal((await call('learner', 'POST', '/api/exam/attempts', { mode: 'year', year: 2567 })).status, 201);
  assert.equal((await call('learner', 'POST', '/api/exam/attempts', { mode: 'year' })).status, 400);
});
