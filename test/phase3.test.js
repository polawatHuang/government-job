// Phase 3: gamification, readiness, study plan, smart search, notifications (throwaway SQLite, stubbed MiniMax).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { useTestDb } from './_testdb.js';

const dir = await useTestDb('p3', {

  MINIMAX_API_KEY: 'test-key', MINIMAX_BASE_URL: 'https://minimax.test/v1', AI_DAILY_TOKEN_BUDGET: '1000000',
  SMTP_HOST: '', VAPID_PUBLIC_KEY: '', VAPID_PRIVATE_KEY: '',
});

const { db } = await import('../server/db.js');
const { createApp } = await import('../server/app.js');
const { CATEGORIES } = await import('../db/seeds/exam-categories.js');
const { DEMO_QUESTIONS } = await import('../db/seeds/demo-questions.js');
const { PROVINCES } = await import('../db/seeds/provinces.js');
const { questionHash } = await import('../server/services/questions.js');
const { nextStreak, levelFor } = await import('../server/services/gamification.js');
const { checkSavedSearches, checkDeadlines } = await import('../server/services/reminders.js');
const { todayBangkok, sha256 } = await import('../server/lib/util.js');

let server;
let base;
let cookie = '';
const realFetch = globalThis.fetch;
const aiReplies = [];

async function call(method, url, body) {
  const res = await realFetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch', ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const set = res.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0];
  return { status: res.status, json: await res.json().catch(() => null) };
}

before(async () => {
  await db.migrate.latest({ directory: path.resolve('db/migrations'), loadExtensions: ['.js'] });
  for (const [code, name_th, name_en, region, lat, lng] of PROVINCES) await db('provinces').insert({ code, name_th, name_en, region, lat, lng });
  let sort = 0;
  for (const [slug, subject, name_th, icon, description] of CATEGORIES) await db('exam_categories').insert({ slug, subject, name_th, icon, description, sort: sort++ });
  const cats = Object.fromEntries((await db('exam_categories').select('id', 'slug')).map((c) => [c.slug, c.id]));
  for (const [slug, difficulty, stem, choices, answer_index, explanation] of DEMO_QUESTIONS) {
    await db('questions').insert({ category_id: cats[slug], difficulty, stem, choices: JSON.stringify(choices), answer_index, explanation, source_type: 'manual', status: 'approved', content_hash: questionHash(stem, choices) });
  }
  globalThis.fetch = async (url, opts = {}) => {
    if (String(url).startsWith('https://minimax.test')) {
      return new Response(JSON.stringify({ choices: [{ message: { content: aiReplies.shift() } }], usage: { total_tokens: 50 }, base_resp: { status_code: 0 } }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return realFetch(url, opts);
  };
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  await call('POST', '/api/auth/register', { email: 'g@example.test', password: 'test-pass-123', display_name: 'นักสู้', accept_terms: true, consents: { personalization: true, ai_processing: true } });
  await call('PUT', '/api/me/profile', { education_level: 'bachelor', major: 'คอมพิวเตอร์', province_code: '50', kor_status: 'none', goal_agency: 'กรมทดสอบ' });
});

after(async () => { globalThis.fetch = realFetch; server?.close(); await db.destroy(); });

test('streak rules: consecutive days, freeze covers one missed day, reset after a longer gap', () => {
  let s = nextStreak({}, '2026-11-23');
  assert.equal(s.current, 1);
  s = nextStreak(s, '2026-11-24');
  assert.equal(s.current, 2);
  assert.equal(nextStreak(s, '2026-11-24').changed, false, 'same day is a no-op');
  const frozen = nextStreak(s, '2026-11-26'); // skipped the 25th
  assert.equal(frozen.current, 3);
  assert.equal(frozen.usedFreeze, true);
  assert.equal(nextStreak({ ...frozen, freezes: 0 }, '2026-11-28').current, 1, 'no freeze left → reset');
  assert.equal(nextStreak(s, '2026-11-30').current, 1, 'gap of 6 days resets');
});

test('levels', () => {
  assert.equal(levelFor(0).level, 1);
  assert.equal(levelFor(150).name, 'ผู้เข้าสอบ');
  assert.equal(levelFor(150).progress, 25);
  assert.equal(levelFor(99999).next, null);
});

test('daily missions are created once and answering awards XP, mission progress and the first badge', async () => {
  const s1 = (await call('GET', '/api/game/summary')).json.data;
  assert.equal(s1.missions.length, 3);
  assert.equal(s1.missions[0].key, 'answer');
  const s1b = (await call('GET', '/api/game/summary')).json.data;
  assert.deepEqual(s1b.missions.map((m) => m.id), s1.missions.map((m) => m.id), 'refresh keeps the same missions');

  const { json } = await call('POST', '/api/exam/attempts', { mode: 'practice', count: 10 });
  const a = await db('exam_attempts').where({ id: json.data.id }).first();
  let firstGame;
  for (const it of JSON.parse(a.items)) {
    const q = await db('questions').where({ id: it.qid }).first();
    const r = (await call('PUT', `/api/exam/attempts/${a.id}/answers/${it.qid}`, { choice: it.order.indexOf(q.answer_index) })).json.data;
    firstGame ||= r.game;
  }
  assert.ok(firstGame.badges.some((b) => b.key === 'first_answer'));
  const s2 = (await call('GET', '/api/game/summary')).json.data;
  const answer = s2.missions.find((m) => m.key === 'answer');
  assert.equal(answer.done, true);
  assert.ok(s2.level.xp >= 10 * 3 + answer.xp, `xp ${s2.level.xp}`);
  assert.equal(s2.streak.current, 1);
  assert.equal(s2.streak.active_today, true);
});

test('timed answers earn XP only once, at submit', async () => {
  const before = (await call('GET', '/api/game/summary')).json.data.level.xp;
  const cat = await db('exam_categories').where({ slug: 'thai-usage' }).first();
  const { json } = await call('POST', '/api/exam/attempts', { mode: 'category', category_id: cat.id, count: 5 });
  const a = await db('exam_attempts').where({ id: json.data.id }).first();
  const [it] = JSON.parse(a.items);
  for (const c of [0, 1, 2, 3]) await call('PUT', `/api/exam/attempts/${a.id}/answers/${it.qid}`, { choice: c });
  const mid = (await call('GET', '/api/game/summary')).json.data.level.xp;
  assert.equal(mid, before, 'changing answers does not farm XP');
  const res = (await call('POST', `/api/exam/attempts/${a.id}/submit`)).json.data;
  assert.ok(res.game.xp >= 1);
});

test('viewing a job counts once per day', async () => {
  const [pid] = await db('job_postings').insert({ slug: 'x', source_url: 'https://e.test/1', source_hash: sha256('1'), title: 'ประกาศทดสอบ', status: 'published', published_at: db.fn.now() });
  const id = typeof pid === 'object' ? pid.id : pid;
  await call('POST', '/api/game/events', { type: 'view_job', posting_id: id });
  await call('POST', '/api/game/events', { type: 'view_job', posting_id: id });
  const rows = await db('xp_ledger').where({ reason: 'view', ref: `job:${id}` });
  assert.equal(rows.length, 1);
});

test('leaderboard ranks weekly XP and respects the hide-name setting', async () => {
  const lb = (await call('GET', '/api/game/leaderboard')).json.data;
  assert.equal(lb.top[0].is_me, true);
  assert.match(lb.top[0].name, /คุณ/);
  await call('PUT', '/api/game/leaderboard/privacy', { hidden: true });
  const meCookie = cookie;
  cookie = '';
  await call('POST', '/api/auth/register', { email: 'other@example.test', password: 'test-pass-123', display_name: 'คนอื่น', accept_terms: true, consents: { personalization: true, ai_processing: true } });
  const seen = (await call('GET', '/api/game/leaderboard')).json.data;
  assert.match(seen.top[0].name, /ไม่ระบุชื่อ/, 'hidden users show anonymously to others');
  cookie = meCookie;
});

test('readiness score reflects practice', async () => {
  const r = (await call('GET', '/api/game/readiness')).json.data;
  assert.ok(r.score > 0 && r.score <= 100, String(r.score));
  assert.equal(r.subjects.length, 3);
  assert.ok(r.focus.length >= 1);
});

test('AI study plan is generated, stored, and limited by the free quota', async () => {
  aiReplies.push(JSON.stringify({ summary: 'แผน 2 สัปดาห์', weeks: [{ week: 1, theme: 'อนุกรม', goals: ['แม่น 70%'], daily: ['ฝึก 10 ข้อ'] }], tips: ['ทำทุกวัน'] }));
  const r = await call('POST', '/api/game/study-plan');
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.equal(r.json.data.plan.weeks[0].theme, 'อนุกรม');
  assert.equal((await call('GET', '/api/game/study-plan')).json.data.plan.summary, 'แผน 2 สัปดาห์');
  assert.equal((await call('POST', '/api/game/study-plan')).status, 402, 'free tier: 1 plan per day');
});

test('smart search keeps only valid filters and is cached', async () => {
  aiReplies.push('```json\n{"filters":{"q":"คอมพิวเตอร์","province":"50","kor":"no","status":"active","bogus":"x","job_type":"astronaut","near_me":false},"explain":"งานคอมพิวเตอร์ในเชียงใหม่"}\n```');
  const r = (await call('POST', '/api/jobs/smart-search', { query: 'งานคอม เชียงใหม่ ไม่ต้องมีภาค ก.' })).json.data;
  assert.deepEqual(r.filters, { q: 'คอมพิวเตอร์', province: '50', kor: 'no', status: 'active' });
  assert.equal(r.explain, 'งานคอมพิวเตอร์ในเชียงใหม่');
  const again = (await call('POST', '/api/jobs/smart-search', { query: 'งานคอม  เชียงใหม่ ไม่ต้องมีภาค ก.' })).json.data;
  assert.deepEqual(again.filters, r.filters, 'normalized query hits the cache (no AI reply queued)');
});

test('notifications: saved-search match, deadline reminder, read state, and per-type opt-out', async () => {
  const user = await db('users').where({ email: 'g@example.test' }).first();
  await db('saved_searches').insert({ user_id: user.id, label: 'งานเชียงใหม่', query: JSON.stringify({ province: '50' }), created_at: '2020-01-01 00:00:00' });
  const end = todayBangkok(3);
  const [pid] = await db('job_postings').insert({ slug: 'cnx', source_url: 'https://e.test/2', source_hash: sha256('2'), title: 'นักวิชาการ เชียงใหม่', position: 'นักวิชาการ', province_code: '50', apply_end: end, status: 'published', published_at: new Date().toISOString().slice(0, 19).replace('T', ' ') });
  const id = typeof pid === 'object' ? pid.id : pid;
  await call('POST', `/api/me/saved/${id}`);

  assert.equal(await checkSavedSearches(), 1);
  assert.equal(await checkSavedSearches(), 0, 'nothing new on the second run');
  assert.equal(await checkDeadlines(), 1);
  assert.equal(await checkDeadlines(), 0, 'deduped');

  const list = (await call('GET', '/api/notifications')).json.data;
  assert.equal(list.unread, 2);
  assert.ok(list.items.some((n) => n.type === 'closing_soon' && n.title.includes('อีก 3 วัน')));
  await call('POST', '/api/notifications/read', {});
  assert.equal((await call('GET', '/api/notifications')).json.data.unread, 0);

  await call('PUT', '/api/notifications/prefs', { email_enabled: false, push_enabled: false, types: { account: false } });
  await call('POST', '/api/notifications/test');
  assert.equal((await call('GET', '/api/notifications')).json.data.unread, 0, 'opted-out type is not created');
});
