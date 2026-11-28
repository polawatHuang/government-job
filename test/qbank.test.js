// One-click question bank: every category filled, AI-checked questions go live, the rest wait.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { useTestDb } from './_testdb.js';

await useTestDb('qbank', { ADMIN_EMAILS: 'admin@example.test', MINIMAX_API_KEY: 'k', MINIMAX_BASE_URL: 'https://minimax.test/v1', SMTP_HOST: '' });

const { db } = await import('../server/db.js');
const { createApp } = await import('../server/app.js');
const realFetch = globalThis.fetch;
let server;
let base;
let cookie = '';
let n = 0;

before(async () => {
  await db.migrate.latest({ directory: path.resolve('db/migrations'), loadExtensions: ['.js'] });
  await db('exam_categories').insert([
    { slug: 'series', subject: 'analytical', name_th: 'อนุกรม', sort: 0 },
    { slug: 'grammar', subject: 'english', name_th: 'Grammar', sort: 1 },
  ]);
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (u.startsWith('http://127.0.0.1')) return realFetch(url, opts);
    if (u.startsWith('https://minimax.test')) {
      const prompt = JSON.parse(opts.body).messages.map((m) => m.content).join('\n');
      let content;
      const m = prompt.match(/(\d+)\s*ข้อ/);
      if (prompt.startsWith('แก้ข้อสอบปรนัย')) {
        // Verifier: agrees on even-numbered questions only.
        const id = Number(prompt.match(/โจทย์ที่ (\d+)/)?.[1] ?? 0);
        content = JSON.stringify({ answer_index: id % 2 === 0 ? 0 : 1, confidence: 0.9, issues: [] });
      } else {
        const count = Math.min(5, Number(m?.[1] || 5));
        content = JSON.stringify({ questions: Array.from({ length: count }, () => { n++; return { stem: `โจทย์ที่ ${n} ข้อใดถูกต้องที่สุดสำหรับหมวดนี้`, choices: ['ก', 'ข', 'ค', 'ง'].map((x) => `${x}${n}`), answer_index: 0, explanation: 'อธิบาย' }; }) });
      }
      return new Response(JSON.stringify({ choices: [{ message: { content } }], usage: { total_tokens: 5 }, base_resp: { status_code: 0 } }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return new Response('no', { status: 503 });
  };
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  const r = await realFetch(`${base}/api/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' }, body: JSON.stringify({ email: 'admin@example.test', password: 'pass-12345', display_name: 'A', accept_terms: true, consents: {} }) });
  cookie = r.headers.get('set-cookie').split(';')[0];
});
after(async () => { globalThis.fetch = realFetch; server?.close(); await db.destroy(); });

const call = async (method, url, body) => {
  const r = await realFetch(base + url, { method, headers: { Cookie: cookie, 'X-Requested-With': 'fetch', 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  return { status: r.status, json: await r.json() };
};

test('one click fills every category; AI-verified questions go live, others wait for review', async () => {
  const start = await call('POST', '/api/admin/questions/bank', { target: 10, auto_approve: true });
  assert.equal(start.status, 202);
  let run;
  for (let i = 0; i < 200; i++) {
    run = (await call('GET', '/api/admin/questions/bank')).json.data;
    if (run.status !== 'running') break;
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.equal(run.status, 'ok', JSON.stringify(run.log));
  assert.equal(run.categories_done, 2);
  const counts = await db('questions').select('status').count({ n: '*' }).groupBy('status');
  const by = Object.fromEntries(counts.map((c) => [c.status, Number(c.n)]));
  assert.ok(by.approved > 0, 'verified questions are live');
  assert.ok(by.needs_review > 0, 'disagreements wait for a person');
  assert.equal(run.approved, by.approved);
  // The exam page now has questions to practise.
  const cats = (await call('GET', '/api/exam/categories')).json.data.categories;
  assert.ok(cats.every((c) => c.question_count > 0));
});

test('a second run only tops up categories that are short', async () => {
  const before = await db('questions').count({ n: '*' }).first();
  const run = (await call('POST', '/api/admin/questions/bank', { target: 10, auto_approve: true })).json.data;
  for (let i = 0; i < 100 && (await call('GET', '/api/admin/questions/bank')).json.data.status === 'running'; i++) await new Promise((r) => setTimeout(r, 50));
  assert.equal(run.categories_total, 0);
  assert.equal(Number((await db('questions').count({ n: '*' }).first()).n), Number(before.n));
});
