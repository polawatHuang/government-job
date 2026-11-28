// Integration tests for exams, quotas, tutor streaming and Slip2Go billing on a throwaway SQLite DB.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { useTestDb } from './_testdb.js';

const dir = await useTestDb('p2', {
 ADMIN_EMAILS: 'admin@example.test',
  MINIMAX_API_KEY: 'test-key', MINIMAX_BASE_URL: 'https://minimax.test/v1', AI_DAILY_TOKEN_BUDGET: '1000000',
  SLIP2GO_API_URL: 'https://slip2go.test', SLIP2GO_SECRET_KEY: 'sk-test', PROMPTPAY_ID: '0812345678',
  PAYMENT_RECEIVER_ACCOUNT_TYPE: '02001', PAYMENT_RECEIVER_ACCOUNT: '0812345678', PAYMENT_RECEIVER_NAME_TH: 'ทดสอบ ระบบ',
  PLAN_PRO_MONTHLY_PRICE: '99',
});

const { db } = await import('../server/db.js');
const { createApp } = await import('../server/app.js');
const { CATEGORIES } = await import('../db/seeds/exam-categories.js');
const { DEMO_QUESTIONS } = await import('../db/seeds/demo-questions.js');
const { questionHash } = await import('../server/services/questions.js');
const { promptpayPayload, crc16 } = await import('../server/services/billing.js');

let server;
let base;
let cookie = '';
const realFetch = globalThis.fetch;
const external = { slip2go: null, minimaxStream: null, minimaxJson: [], lastSlipBody: null };

async function call(method, url, body) {
  const res = await realFetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch', ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const set = res.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0];
  const ct = res.headers.get('content-type') || '';
  return { status: res.status, json: ct.includes('json') ? await res.json() : null, text: ct.includes('json') ? null : await res.text() };
}

before(async () => {
  await db.migrate.latest({ directory: path.resolve('db/migrations'), loadExtensions: ['.js'] });
  let sort = 0;
  for (const [slug, subject, name_th, icon, description] of CATEGORIES) await db('exam_categories').insert({ slug, subject, name_th, icon, description, sort: sort++ });
  const cats = Object.fromEntries((await db('exam_categories').select('id', 'slug')).map((c) => [c.slug, c.id]));
  for (const [slug, difficulty, stem, choices, answer_index, explanation] of DEMO_QUESTIONS) {
    await db('questions').insert({ category_id: cats[slug], difficulty, stem, choices: JSON.stringify(choices), answer_index, explanation, source_type: 'manual', status: 'approved', content_hash: questionHash(stem, choices) });
  }
  // Stub only the external services; local HTTP calls go through.
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (u.startsWith('https://slip2go.test')) {
      external.lastSlipBody = JSON.parse(opts.body);
      return new Response(JSON.stringify(external.slip2go), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (u.startsWith('https://minimax.test') && !JSON.parse(opts.body).stream) {
      const reply = external.minimaxJson.shift();
      return new Response(JSON.stringify({ choices: [{ message: { content: reply } }], usage: { total_tokens: 100 }, base_resp: { status_code: 0 } }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (u.startsWith('https://minimax.test')) {
      const chunks = external.minimaxStream;
      const stream = new ReadableStream({ start(c) { for (const ch of chunks) c.enqueue(new TextEncoder().encode(ch)); c.close(); } });
      return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    }
    return realFetch(url, opts);
  };
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  const r = await call('POST', '/api/auth/register', { email: 'u1@example.test', password: 'test-pass-123', display_name: 'ผู้ทดสอบ', accept_terms: true, consents: { personalization: true, ai_processing: true } });
  assert.equal(r.status, 201);
});

after(async () => { globalThis.fetch = realFetch; server?.close(); await db.destroy(); });

test('CRC16-CCITT matches the standard check value', () => {
  assert.equal(crc16('123456789'), '29B1');
});

test('PromptPay payload is well-formed with amount and valid CRC', () => {
  const p = promptpayPayload('081-234-5678', 99);
  assert.ok(p.startsWith('000201010212'));
  assert.ok(p.includes('0016A000000677010111011300668123456780'.slice(0, 37)));
  assert.ok(p.includes('540599.00'));
  assert.equal(p.slice(-4), crc16(p.slice(0, -4)));
});

test('practice attempt: shuffled choices, instant grading, no answer leak before answering', async () => {
  const { json } = await call('POST', '/api/exam/attempts', { mode: 'practice', count: 5 });
  const view = (await call('GET', `/api/exam/attempts/${json.data.id}`)).json.data;
  assert.equal(view.questions.length, 5);
  assert.equal(view.questions[0].correct, undefined, 'answer key must not be sent before answering');
  const q = view.questions[0];
  const r = (await call('PUT', `/api/exam/attempts/${view.id}/answers/${q.id}`, { choice: 0, time_ms: 1200 })).json.data;
  assert.ok(Number.isInteger(r.correct));
  assert.equal(r.is_correct, r.correct === 0);
  const again = await call('PUT', `/api/exam/attempts/${view.id}/answers/${q.id}`, { choice: 1 });
  assert.equal(again.status, 409, 'practice answers lock after the first choice');
});

test('timed category quiz grades correctly using the shuffled order', async () => {
  const cat = await db('exam_categories').where({ slug: 'number-series' }).first();
  // Only 3 approved questions exist in this category; count is clamped by the bank size.
  const { json } = await call('POST', '/api/exam/attempts', { mode: 'category', category_id: cat.id, count: 5 });
  const a = await db('exam_attempts').where({ id: json.data.id }).first();
  const items = JSON.parse(a.items);
  const view = (await call('GET', `/api/exam/attempts/${a.id}`)).json.data;
  assert.ok(view.deadline_at.endsWith('Z'));
  // Answer every question correctly by mapping the true answer to its shown position.
  for (const it of items) {
    const q = await db('questions').where({ id: it.qid }).first();
    await call('PUT', `/api/exam/attempts/${a.id}/answers/${it.qid}`, { choice: it.order.indexOf(q.answer_index) });
  }
  const res = (await call('POST', `/api/exam/attempts/${a.id}/submit`)).json.data;
  assert.equal(res.score, items.length);
  assert.equal(res.total, items.length);
  assert.ok(res.questions.every((q) => q.is_correct && q.correct === q.chosen));
});

test('free tier: one mock exam per day, then 402 with quota code', async () => {
  const first = await call('POST', '/api/exam/attempts', { mode: 'mock' });
  assert.equal(first.status, 201);
  const second = await call('POST', '/api/exam/attempts', { mode: 'mock' });
  assert.equal(second.status, 402);
  assert.equal(second.json.error.code, 'quota_exceeded');
});

test('tutor streams the reply as SSE, filters <think>, and saves it', async () => {
  external.minimaxStream = [
    'data: {"choices":[{"delta":{"content":"<think>plan"}}]}\n\n',
    'data: {"choices":[{"delta":{"content":"</think>ลองดู"}}]}\n\n',
    'data: {"choices":[{"delta":{"content":"ผลต่างก่อนนะ"}}]}\n\n',
    'data: {"choices":[],"usage":{"prompt_tokens":10,"completion_tokens":5,"total_tokens":15}}\n\n',
  ];
  const conv = (await call('POST', '/api/tutor/conversations', {})).json.data;
  const r = await call('POST', `/api/tutor/conversations/${conv.id}/messages`, { content: 'อนุกรมทำยังไง' });
  assert.equal(r.status, 200);
  const events = r.text.split('\n\n').filter(Boolean).map((l) => JSON.parse(l.replace(/^data:\s*/, '')));
  const text = events.filter((e) => e.delta).map((e) => e.delta).join('');
  assert.equal(text, 'ลองดูผลต่างก่อนนะ');
  assert.ok(events.at(-1).done);
  const saved = (await call('GET', `/api/tutor/conversations/${conv.id}`)).json.data.messages;
  assert.deepEqual(saved.map((m) => m.role), ['user', 'assistant']);
  assert.equal(saved[1].content, 'ลองดูผลต่างก่อนนะ');
});

test('billing: failed slip keeps free tier; valid slip grants Pro; slip cannot be reused', async () => {
  const checkout = (await call('POST', '/api/billing/checkout', { plan: 'pro_monthly' })).json.data;
  assert.equal(checkout.amount, 99);
  assert.ok(checkout.promptpay.payload.includes('540599.00'));
  const image = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';

  external.slip2go = { code: '200402', message: 'Transfer Amount Not Match.' };
  const bad = (await call('POST', `/api/billing/payments/${checkout.id}/slip`, { image })).json.data;
  assert.equal(bad.ok, false);
  assert.match(bad.message, /ยอดเงิน/);
  assert.equal(external.lastSlipBody.payload.checkCondition.checkAmount.amount, '99');
  assert.equal(external.lastSlipBody.payload.checkCondition.checkDuplicate, true);
  assert.equal(external.lastSlipBody.payload.checkCondition.checkReceiver[0].accountType, '02001');
  assert.equal((await call('GET', '/api/billing/me')).json.data.tier, 'free');

  external.slip2go = { code: '200200', message: 'Slip is valid.', data: { transRef: 'TX-TEST-1', amount: 99, dateTime: new Date().toISOString(), referenceId: 'ref-1' } };
  const good = (await call('POST', `/api/billing/payments/${checkout.id}/slip`, { image })).json.data;
  assert.equal(good.ok, true);
  const me = (await call('GET', '/api/billing/me')).json.data;
  assert.equal(me.tier, 'pro');
  assert.equal(me.limits.mock_exam, null);
  assert.equal((await call('POST', '/api/exam/attempts', { mode: 'mock' })).status, 201, 'Pro lifts the mock limit');

  // A second order paid with the same bank transaction must be rejected even if Slip2Go says valid.
  const second = (await call('POST', '/api/billing/checkout', { plan: 'pro_quarterly' })).json.data;
  const reuse = (await call('POST', `/api/billing/payments/${second.id}/slip`, { image })).json.data;
  assert.equal(reuse.ok, false);
  assert.equal(reuse.code, '200501');
});

test('slip upload validates the image format', async () => {
  const checkout = (await call('POST', '/api/billing/checkout', { plan: 'pro_quarterly' })).json.data;
  const r = await call('POST', `/api/billing/payments/${checkout.id}/slip`, { image: 'not-an-image' });
  assert.equal(r.status, 400);
});

test('admin: AI generates questions, an independent solve verifies them, nothing is published unreviewed', async () => {
  const userCookie = cookie;
  cookie = '';
  await call('POST', '/api/auth/register', { email: 'admin@example.test', password: 'test-pass-123', display_name: 'Admin', accept_terms: true, consents: { personalization: true, ai_processing: true } });
  const cat = await db('exam_categories').where({ slug: 'math-problems' }).first();
  external.minimaxJson = [
    '```json\n' + JSON.stringify({ questions: [
      { stem: '10% ของ 250 คือเท่าใด', choices: ['20', '25', '30', '35'], answer_index: 1, explanation: '250 × 10/100 = 25' },
      { stem: '7 × 8 เท่ากับเท่าใด', choices: ['54', '56', '58', '64'], answer_index: 1, explanation: '7 × 8 = 56' },
      { stem: 'ตัวเลือกซ้ำ', choices: ['1', '1', '2', '3'], answer_index: 0 },
    ] }) + '\n```',
    '{"answer_index":1,"confidence":0.95,"issues":[]}', // verify #1: matches
    '{"answer_index":2,"confidence":0.6,"issues":[]}', // verify #2: disagrees
  ];
  const r = await call('POST', '/api/admin/questions/generate', { category_id: cat.id, difficulty: 1, count: 3 });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.equal(r.json.data.created, 2);
  assert.equal(r.json.data.invalid, 1);
  assert.equal(r.json.data.verified, 1);
  const rows = await db('questions').whereIn('id', r.json.data.ids).orderBy('id');
  assert.ok(rows.every((q) => q.status === 'needs_review'));
  assert.deepEqual(rows.map((q) => Boolean(q.ai_verified)), [true, false]);
  assert.match(rows[1].verify_note, /ไม่ตรง/);
  cookie = userCookie;
});
