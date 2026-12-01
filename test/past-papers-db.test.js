// Migrations 015–019 load the 16 แนวข้อสอบ sets into a database that already has exam categories (production case).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { useTestDb } from './_testdb.js';

await useTestDb('papers', { SMTP_HOST: '', MINIMAX_API_KEY: '' });

const { db } = await import('../server/db.js');
const { createApp } = await import('../server/app.js');
const { CATEGORIES } = await import('../db/seeds/exam-categories.js');
const { criminalPracticeRows, importConditionFixes, importCriminalAnd2570, importPastPapers, importPastPapersV2 } = await import('../db/seeds/past-papers/rows.js');
const { CRIMINAL_SLUG } = await import('../db/seeds/past-papers/criminal.js');
const { PAIR4 } = await import('../db/seeds/past-papers/generators-v2.js');

const dir = path.resolve('db/migrations');
let server;
let base;
let cookie;

before(async () => {
  // Bring the schema to 014, add categories (as a live site has), then run 015, 016 and 017.
  const files = (await db.migrate.list({ directory: dir, loadExtensions: ['.js'] }))[1].map((m) => m.file);
  for (const f of files) { if (f.includes('_015_')) break; await db.migrate.up({ directory: dir, loadExtensions: ['.js'], name: f }); }
  let sort = 0;
  // A live site predates the criminal-law category: migration 019 must add it.
  for (const [slug, subject, name_th, icon, description] of CATEGORIES.filter((c) => c[0] !== CRIMINAL_SLUG)) await db('exam_categories').insert({ slug, subject, name_th, icon, description, sort: sort++ });
  await db.migrate.latest({ directory: dir, loadExtensions: ['.js'] });
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  const r = await fetch(`${base}/api/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' }, body: JSON.stringify({ email: 'p@example.test', password: 'test-pass-123', display_name: 'p', accept_terms: true, consents: {} }) });
  cookie = r.headers.get('set-cookie').split(';')[0];
});
after(async () => { server?.close(); await db.destroy(); });

const api = async (method, url, body) => {
  const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch', Cookie: cookie }, body: body && JSON.stringify(body) });
  return { status: r.status, json: await r.json() };
};

test('16 sets of 100 are live: v1 for 2559–2566, v2 for 2567–2569 (v1 of those years retired), 2570; re-running adds nothing', async () => {
  const count = async (w) => Number((await db('questions').whereNotNull('exam_year').where(w).count({ n: '*' }))[0].n);
  assert.equal(await count({ status: 'approved' }), 1600);
  assert.equal(await count({ status: 'approved', exam_year: 2570 }), 100);
  assert.equal(await count({ status: 'retired' }), 600, '500 v1 questions of 2567–2569 + 100 old-format condition questions');
  assert.equal(await count({ status: 'approved', exam_year: 2569 }), 100);
  const v2 = await db('questions').where({ exam_year: 2569, status: 'approved' }).first('source_note');
  assert.match(v2.source_note, /รุ่นปรับปรุง/);
  assert.deepEqual(await importPastPapers(db), { added: 0 });
  assert.deepEqual(await importPastPapersV2(db), { added: 0, retired: 0 });
  assert.deepEqual(await importConditionFixes(db), { added: 0, retired: 0 });
  assert.deepEqual(await importCriminalAnd2570(db), { practice: 0, paper: 0 });
});

test('criminal-law category: added by 019 with its own study note and practice questions', async () => {
  const cat = await db('exam_categories').where({ slug: CRIMINAL_SLUG }).first();
  assert.ok(cat);
  assert.equal(cat.subject, 'civil');
  const practice = Number((await db('questions').where({ category_id: cat.id, status: 'approved' }).whereNull('exam_year').count({ n: '*' }))[0].n);
  assert.equal(practice, criminalPracticeRows().length);
  assert.ok(await db('study_notes').where({ slug: 'criminal-office-147-166', status: 'published' }).first());
  const { categories } = (await api('GET', '/api/exam/categories')).json.data;
  const listed = categories.find((c) => c.slug === CRIMINAL_SLUG);
  assert.ok(listed);
  assert.ok(listed.question_count >= practice + 4, 'practice bank + the 4 questions in the 2570 paper');
});

test('2559–2566: each set keeps 100 questions; its 10 condition questions use the exam format', async () => {
  const rows = await db('questions as q').join('exam_categories as c', 'c.id', 'q.category_id')
    .where('q.status', 'approved').whereBetween('q.exam_year', [2559, 2566]).select('q.exam_year', 'q.exam_round', 'q.exam_order', 'q.choices', 'c.slug');
  const sets = new Map();
  for (const r of rows) { const k = `${r.exam_year}|${r.exam_round}`; if (!sets.has(k)) sets.set(k, []); sets.get(k).push(r); }
  assert.equal(sets.size, 10);
  for (const [k, set] of sets) {
    assert.equal(set.length, 100, k);
    assert.deepEqual(set.map((r) => r.exam_order).sort((a, b) => a - b), [...Array(100)].map((_, i) => i + 1), k);
    const cond = set.filter((r) => ['symbol-logic', 'language-logic'].includes(r.slug));
    assert.equal(cond.length, 10, k);
    for (const r of cond) assert.deepEqual(JSON.parse(r.choices), PAIR4, k);
  }
});

test('the practice page lists every year as แนวข้อสอบ, newest first', async () => {
  const { sets } = (await api('GET', '/api/exam/years')).json.data;
  assert.equal(sets.length, 16);
  assert.deepEqual([...new Set(sets.map((s) => s.year))], [2570, 2569, 2568, 2567, 2566, 2565, 2564, 2563, 2562, 2561, 2560, 2559]);
  assert.ok(sets.every((s) => s.original && s.total === 100 && s.minutes === 180));
  assert.ok(sets.every((s) => s.by_subject.analytic === 50 && s.by_subject.english === 25 && s.by_subject.civil === 25));
  assert.equal(sets[0].title, 'แนวข้อสอบ ก.พ. ปี 2570 (โครงสร้างใหม่)');
  assert.equal(sets[1].title, 'แนวข้อสอบ ก.พ. ปี 2569 (Paper & Pencil)');
  assert.equal(sets.find((s) => s.year === 2559).title, 'แนวข้อสอบ ก.พ. ปี 2559');
});

test('sitting the 2569 paper: 100 questions in paper order, 3 hours, graded on submit', async () => {
  const start = await api('POST', '/api/exam/attempts', { mode: 'year', year: 2569, round: 'Paper & Pencil' });
  assert.equal(start.status, 201);
  const a = (await api('GET', `/api/exam/attempts/${start.json.data.id}`)).json.data;
  assert.equal(a.title, 'แนวข้อสอบ ก.พ. ปี 2569 (Paper & Pencil)');
  assert.equal(a.questions.length, 100);
  assert.equal(a.time_limit_sec, 180 * 60);
  const order = await db('questions').whereIn('id', a.questions.map((q) => q.id)).select('id', 'exam_order');
  const byId = new Map(order.map((o) => [o.id, o.exam_order]));
  assert.deepEqual(a.questions.map((q) => byId.get(q.id)), [...Array(100)].map((_, i) => i + 1));
  assert.equal(a.questions[0].subject, 'analytic');
  assert.equal(a.questions[99].subject, 'civil');
  assert.equal(a.questions[0].source, null, 'our own sets carry no third-party attribution');
  const sym = a.questions.filter((q) => q.subject === 'analytic' && q.choices.every((c) => PAIR4.includes(c)));
  assert.ok(sym.length >= 20, 'v2: condition questions use the exam\'s four answers');
  for (const q of sym) assert.deepEqual(q.choices, PAIR4, 'answers 1–4 stay in the exam order (not shuffled)');
  const done = await api('POST', `/api/exam/attempts/${a.id}/submit`);
  assert.equal(done.status, 200);
  assert.equal(done.json.data.total, 100);
});

test('rolling back 019, 017 then 016 restores the earlier questions', async () => {
  const total = async () => Number((await db('questions').count({ n: '*' }))[0].n);
  const start = await total();
  await db.migrate.down({ directory: dir, loadExtensions: ['.js'], name: '20261213_019_criminal_and_2570.js' });
  assert.equal(start - (await total()), 100 + criminalPracticeRows().length);
  assert.equal(await db('exam_categories').where({ slug: CRIMINAL_SLUG }).first(), undefined);
  const before = await total();
  await db.migrate.down({ directory: dir, loadExtensions: ['.js'], name: '20261211_017_condition_format.js' });
  assert.equal(before - (await total()), 100);
  assert.equal(Number((await db('questions').where({ status: 'retired' }).count({ n: '*' }))[0].n), 500);
  const mid = await total();
  await db.migrate.down({ directory: dir, loadExtensions: ['.js'], name: '20261210_016_past_papers_v2.js' });
  assert.equal(mid - (await total()), 500);
  assert.equal(Number((await db('questions').where({ exam_year: 2569, status: 'approved' }).count({ n: '*' }))[0].n), 100);
  assert.equal(Number((await db('questions').where({ status: 'retired' }).count({ n: '*' }))[0].n), 0);
  await db.migrate.latest({ directory: dir, loadExtensions: ['.js'] });
  assert.equal(Number((await db('questions').whereNotNull('exam_year').where({ status: 'approved' }).count({ n: '*' }))[0].n), 1600);
});
