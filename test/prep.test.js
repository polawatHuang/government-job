// ภาค ข. sets from real postings and AI mock interviews (stubbed MiniMax).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { useTestDb } from './_testdb.js';

await useTestDb('prep', { MINIMAX_API_KEY: 'k', MINIMAX_BASE_URL: 'https://minimax.test/v1', SMTP_HOST: '', VAPID_PUBLIC_KEY: '', VAPID_PRIVATE_KEY: '' });
const { db } = await import('../server/db.js');
const { createApp } = await import('../server/app.js');
const { sha256 } = await import('../server/lib/util.js');

let server;
let base;
const jars = {};
const realFetch = globalThis.fetch;
const replies = []; // queued model replies (strings or functions of the request body)
const prompts = [];

async function call(who, method, url, body) {
  const res = await realFetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch', ...(jars[who] ? { Cookie: jars[who] } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const set = res.headers.get('set-cookie');
  if (set) jars[who] = set.split(';')[0];
  return { status: res.status, json: await res.json().catch(() => null) };
}
const q = (stem, ans) => ({ topic: 'ความรู้เฉพาะตำแหน่ง', stem, choices: ['ก', 'ข', 'ค', 'ง'].map((c) => `${c} ${stem}`), answer_index: ans, explanation: 'อธิบาย' });

let postingId;
before(async () => {
  await db.migrate.latest({ directory: path.resolve('db/migrations'), loadExtensions: ['.js'] });
  globalThis.fetch = async (url, opts = {}) => {
    if (String(url).startsWith('https://minimax.test')) {
      const body = JSON.parse(opts.body);
      prompts.push(body.messages.map((m) => m.content).join('\n'));
      const next = replies.shift();
      const content = typeof next === 'function' ? next(body) : next;
      return new Response(JSON.stringify({ choices: [{ message: { content } }], usage: { total_tokens: 10 }, base_resp: { status_code: 0 } }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return realFetch(url, opts);
  };
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  const [id] = await db('job_postings').insert({
    slug: 'it', source_url: 'https://agency.test/it', source_hash: sha256('it'), title: 'รับสมัครนักวิชาการคอมพิวเตอร์', position: 'นักวิชาการคอมพิวเตอร์ปฏิบัติการ',
    agency: 'กรมทดสอบ', status: 'published', exam_subjects: JSON.stringify(['ความรู้ด้านระบบเครือข่าย', 'ความรู้ด้านฐานข้อมูล']), qualifications: 'ปริญญาตรีคอมพิวเตอร์',
  });
  postingId = typeof id === 'object' ? id.id : id;
  await call('u', 'POST', '/api/auth/register', { email: 'u@example.test', password: 'pass-12345', display_name: 'ผู้สมัคร', accept_terms: true, consents: { ai_processing: true } });
  await call('u2', 'POST', '/api/auth/register', { email: 'u2@example.test', password: 'pass-12345', display_name: 'อีกคน', accept_terms: true, consents: { ai_processing: true } });
});
after(async () => { globalThis.fetch = realFetch; server?.close(); await db.destroy(); });

test('ภาค ข.: generated from the posting subjects, only AI-confirmed questions are served, set is shared', async () => {
  assert.equal((await call('guest', 'GET', `/api/exam/khor/${postingId}`)).json.data.usable, 0);
  replies.push(JSON.stringify({ questions: [q('OSI layer ใดรับผิดชอบการกำหนดเส้นทาง', 2), q('คีย์หลักคืออะไร', 1), q('SQL ใช้คำสั่งใดดึงข้อมูล', 0)] }));
  replies.push('{"answer_index":2,"confidence":0.9,"issues":[]}'); // confirms #1
  replies.push('{"answer_index":3,"confidence":0.6,"issues":[]}'); // disagrees with #2
  replies.push('{"answer_index":0,"confidence":0.9,"issues":[]}'); // confirms #3
  const g = await call('u', 'POST', `/api/exam/khor/${postingId}/generate`);
  assert.equal(g.status, 201, JSON.stringify(g.json));
  assert.equal(g.json.data.verified, 2);
  assert.equal(g.json.data.usable, 2);
  assert.match(prompts[0], /ความรู้ด้านระบบเครือข่าย/, 'prompt uses the subjects from the notice');
  // Not part of the public ภาค ก. bank.
  const cats = (await call('guest', 'GET', '/api/exam/categories')).json.data.categories;
  assert.ok(cats.every((c) => !c.slug.startsWith('khor-')));
  // Another user practises the same shared set without spending generation quota.
  const a = await call('u2', 'POST', '/api/exam/attempts', { mode: 'khor', posting_id: postingId, count: 10 });
  assert.equal(a.status, 201);
  const view = (await call('u2', 'GET', `/api/exam/attempts/${a.json.data.id}`)).json.data;
  assert.equal(view.questions.length, 2);
  const ans = (await call('u2', 'PUT', `/api/exam/attempts/${view.id}/answers/${view.questions[0].id}`, { choice: 0 })).json.data;
  assert.ok(Number.isInteger(ans.correct), 'instant feedback like practice mode');
});

test('ภาค ข.: two user reports pull a question for admin review', async () => {
  const qid = (await db('questions').where({ status: 'ai_verified' }).first()).id;
  await call('u', 'POST', `/api/exam/questions/${qid}/report`, { reason: 'เฉลยผิด' });
  assert.equal((await db('questions').where({ id: qid }).first()).status, 'ai_verified');
  const r = await call('u2', 'POST', `/api/exam/questions/${qid}/report`, { reason: 'โจทย์กำกวม' });
  assert.equal(r.json.data.pulled, true);
  assert.equal((await db('questions').where({ id: qid }).first()).status, 'needs_review');
});

test('interview (coach): planned for the position, every answer scored, report at the end', async () => {
  replies.push(JSON.stringify({ questions: [
    { focus: 'แนะนำตัว', question: 'แนะนำตัวและประสบการณ์ที่เกี่ยวกับงานนี้' },
    { focus: 'แรงจูงใจ', question: 'ทำไมอยากทำงานที่กรมทดสอบ' },
    { focus: 'สถานการณ์', question: 'ถ้าระบบล่มช่วงยื่นภาษี จะทำอย่างไร' },
  ] }));
  const s = await call('u', 'POST', '/api/interview/sessions', { posting_id: postingId, mode: 'coach' });
  assert.equal(s.status, 201, JSON.stringify(s.json));
  assert.match(prompts.at(-1), /นักวิชาการคอมพิวเตอร์ปฏิบัติการ/);
  assert.equal(s.json.data.total, 3);
  assert.equal(s.json.data.turns.length, 1, 'only the current question is revealed');
  const fb = (scores) => JSON.stringify({ scores, strengths: ['ตรงประเด็น'], improve: ['ยกตัวอย่างเพิ่ม'], better_answer: 'เริ่มจาก...' });
  replies.push(fb({ content: 4, structure: 3, relevance: 4, attitude: 5 }));
  const a1 = (await call('u', 'POST', `/api/interview/sessions/${s.json.data.id}/answer`, { idx: 1, answer: 'ผมจบวิศวกรรมคอมพิวเตอร์ ทำงานดูแลระบบเครือข่าย 2 ปี' })).json.data;
  assert.equal(a1.turns[0].feedback.scores.content, 4, 'coach mode shows feedback right away');
  assert.equal(a1.next_idx, 2);
  assert.equal((await call('u', 'POST', `/api/interview/sessions/${s.json.data.id}/answer`, { idx: 1, answer: 'ซ้ำ' })).status, 409);
  replies.push(fb({ content: 3, structure: 3, relevance: 3, attitude: 4 }));
  await call('u', 'POST', `/api/interview/sessions/${s.json.data.id}/answer`, { idx: 2, answer: 'อยากใช้ทักษะช่วยให้บริการประชาชนสะดวกขึ้น' });
  // Question 3 left unanswered: counts as zero.
  replies.push(JSON.stringify({ summary: 'ภาพรวมดี', top_strengths: ['มั่นใจ'], top_improvements: ['ตอบให้ครบทุกข้อ'], practice_next: 'ฝึกคำถามสถานการณ์' }));
  const done = (await call('u', 'POST', `/api/interview/sessions/${s.json.data.id}/finish`)).json.data;
  assert.equal(done.status, 'finished');
  // (4+3+4+5)/4=4 and (3+3+3+4)/4=3.25 → 7.25 of a possible 15 → 48
  assert.equal(done.overall_score, 48);
  assert.equal(done.report.answered, 2);
  assert.equal(done.report.weakest_idx, 2);
  assert.ok(done.badges.some((b) => b.key === 'interview_first'));
});

test('interview (real): feedback hidden until the end; free tier allows one session per day', async () => {
  assert.equal((await call('u', 'POST', '/api/interview/sessions', { position: 'นิติกร', mode: 'real' })).status, 402, 'free: 1 session/day already used');
  replies.push(JSON.stringify({ questions: [{ focus: 'แนะนำตัว', question: 'แนะนำตัว' }, { focus: 'จริยธรรม', question: 'ถ้าหัวหน้าสั่งเรื่องที่ผิดระเบียบ' }, { focus: 'ความรู้ในงาน', question: 'นิติกรทำอะไร' }] }));
  const s = (await call('u2', 'POST', '/api/interview/sessions', { position: 'นิติกร', agency: 'กรมที่ดิน', mode: 'real' })).json.data;
  const a = (await call('u2', 'POST', `/api/interview/sessions/${s.id}/answer`, { idx: 1, answer: 'ดิฉันจบนิติศาสตร์ สนใจกฎหมายที่ดิน' })).json.data;
  assert.equal(a.turns[0].feedback, null, 'no feedback during a real-mode session');
  replies.push(JSON.stringify({ scores: { content: 5, structure: 5, relevance: 5, attitude: 5 }, strengths: [], improve: [], better_answer: '' }));
  replies.push(JSON.stringify({ summary: 'ดี', top_strengths: [], top_improvements: [], practice_next: '' }));
  const done = (await call('u2', 'POST', `/api/interview/sessions/${s.id}/finish`)).json.data;
  assert.equal(done.turns[0].feedback.scores.content, 5, 'scored at the end');
  assert.equal(done.overall_score, 33);
});
