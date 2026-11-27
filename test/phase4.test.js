// Phase 4: stories, uploads (EXIF stripping), moderation, reports, verification, offline sync, LINE linking.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(tmpdir(), 'govjob-p4-'));
Object.assign(process.env, {
  NODE_ENV: 'test', DB_CLIENT: 'sqlite', DB_FILE: path.join(dir, 'test.sqlite3'), STORAGE_DIR: path.join(dir, 'storage'),
  ADMIN_EMAILS: 'admin@example.test', MINIMAX_API_KEY: 'test-key', MINIMAX_BASE_URL: 'https://minimax.test/v1',
  LINE_CHANNEL_SECRET: 'line-secret', LINE_CHANNEL_ACCESS_TOKEN: 'line-token', LINE_OA_ID: '@sobtid',
  SMTP_HOST: '', VAPID_PUBLIC_KEY: '', VAPID_PRIVATE_KEY: '',
});

const { db } = await import('../server/db.js');
const { createApp } = await import('../server/app.js');
const { stripJpeg } = await import('../server/services/media.js');
const { detectPersonalData } = await import('../server/services/stories.js');
const { verifySignature } = await import('../server/services/line.js');
const { CATEGORIES } = await import('../db/seeds/exam-categories.js');
const { DEMO_QUESTIONS } = await import('../db/seeds/demo-questions.js');
const { questionHash } = await import('../server/services/questions.js');

let server;
let base;
const jars = {};
const realFetch = globalThis.fetch;
const aiReplies = [];
const linePushes = [];

/** Minimal valid-structure JPEG with an EXIF/GPS APP1 segment and a 640x480 SOF0. */
function fakeJpeg() {
  const seg = (marker, payload) => { const len = Buffer.alloc(2); len.writeUInt16BE(payload.length + 2); return Buffer.concat([Buffer.from([0xff, marker]), len, payload]); };
  const sof = Buffer.from([8, 0x01, 0xe0, 0x02, 0x80, 1, 1, 0x11, 0]); // height 480, width 640
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    seg(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0', 'binary')),
    seg(0xe1, Buffer.from('Exif\0\0GPSLatitude=13.7563;GPSLongitude=100.5018', 'binary')),
    seg(0xfe, Buffer.from('secret comment')),
    seg(0xc0, sof),
    seg(0xda, Buffer.from([1, 1, 0, 0, 0x3f, 0])), Buffer.from([0x12, 0x34, 0x56]),
    Buffer.from([0xff, 0xd9]),
  ]);
}
const dataUrl = () => `data:image/jpeg;base64,${fakeJpeg().toString('base64')}`;

async function call(who, method, url, body, extraHeaders = {}) {
  const res = await realFetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch', ...(jars[who] ? { Cookie: jars[who] } : {}), ...extraHeaders }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
  const set = res.headers.get('set-cookie');
  if (set) jars[who] = set.split(';')[0];
  const ct = res.headers.get('content-type') || '';
  return { status: res.status, json: ct.includes('json') ? await res.json() : null, buf: ct.includes('image') ? Buffer.from(await res.arrayBuffer()) : null, headers: res.headers };
}

const STORY = {
  agency: 'กรมทดสอบระบบ', position: 'นักวิชาการทดสอบ', exam_year: 2569, prep_months: 6, title: 'จากศูนย์สู่ข้าราชการใน 6 เดือน',
  body: 'ผมเริ่มจากทำข้อสอบวันละ 10 ข้อ ทบทวนข้อที่ผิดทุกเช้า และทำข้อสอบเสมือนจริงทุกวันเสาร์ จนวันสอบจริงรู้สึกมั่นใจมาก',
  tips: ['ทำทุกวันแม้แค่ 10 ข้อ', 'ทบทวนข้อผิดตอนเช้า'], features_used: ['exams', 'review'],
};

before(async () => {
  await db.migrate.latest({ directory: path.resolve('db/migrations'), loadExtensions: ['.js'] });
  let sort = 0;
  for (const [slug, subject, name_th, icon, description] of CATEGORIES) await db('exam_categories').insert({ slug, subject, name_th, icon, description, sort: sort++ });
  const cats = Object.fromEntries((await db('exam_categories').select('id', 'slug')).map((c) => [c.slug, c.id]));
  for (const [slug, difficulty, stem, choices, answer_index, explanation] of DEMO_QUESTIONS) {
    await db('questions').insert({ category_id: cats[slug], difficulty, stem, choices: JSON.stringify(choices), answer_index, explanation, source_type: 'manual', status: 'approved', content_hash: questionHash(stem, choices) });
  }
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (u.startsWith('https://minimax.test')) {
      return new Response(JSON.stringify({ choices: [{ message: { content: aiReplies.shift() ?? '{"decision":"approve","flags":[],"reason":"ok"}' } }], usage: { total_tokens: 10 }, base_resp: { status_code: 0 } }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (u.startsWith('https://api.line.me')) { linePushes.push({ url: u, body: JSON.parse(opts.body) }); return new Response('{}', { status: 200 }); }
    return realFetch(url, opts);
  };
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  for (const [who, email] of [['author', 'author@example.test'], ['reader', 'reader@example.test'], ['admin', 'admin@example.test'], ['r2', 'r2@example.test'], ['r3', 'r3@example.test']]) {
    await call(who, 'POST', '/api/auth/register', { email, password: 'test-pass-123', display_name: who, accept_terms: true });
  }
});

after(async () => { globalThis.fetch = realFetch; server?.close(); await db.destroy(); });

test('JPEG metadata (EXIF/GPS, comments) is stripped and dimensions are read', () => {
  const { buffer, width, height } = stripJpeg(fakeJpeg());
  assert.equal(width, 640);
  assert.equal(height, 480);
  assert.ok(!buffer.includes(Buffer.from('GPSLatitude')));
  assert.ok(!buffer.includes(Buffer.from('secret comment')));
  assert.ok(buffer.includes(Buffer.from('JFIF')));
  assert.deepEqual([...buffer.subarray(-2)], [0xff, 0xd9]);
});

test('rule-based personal data detection', () => {
  assert.deepEqual(detectPersonalData('โทรมาที่ 081-234-5678 ได้เลย'), ['personal_data']);
  assert.deepEqual(detectPersonalData('เลขบัตร 1 2345 67890 12 3'), ['personal_data']);
  assert.deepEqual(detectPersonalData('ทำข้อสอบวันละ 10 ข้อ ปี 2569'), []);
});

let storyId;
test('publishing a story: images stored without EXIF, served publicly, badge + notification for the author', async () => {
  const r = await call('author', 'POST', '/api/stories', { ...STORY, images: [dataUrl()], proof: dataUrl(), consent: true });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.equal(r.json.data.status, 'published');
  storyId = r.json.data.id;
  const files = readdirSync(path.join(dir, 'storage', 'stories'));
  assert.equal(files.length, 1);
  assert.ok(!readFileSync(path.join(dir, 'storage', 'stories', files[0])).includes(Buffer.from('GPSLatitude')));
  const story = (await call('reader', 'GET', `/api/stories/${storyId}`)).json.data;
  assert.equal(story.images.length, 1);
  const img = await call('reader', 'GET', story.images[0].url);
  assert.equal(img.status, 200);
  assert.ok(img.headers.get('cache-control').includes('public'));
  assert.ok(await db('user_badges').where({ badge_key: 'storyteller' }).first());
  const notes = (await call('author', 'GET', '/api/notifications')).json.data.items;
  assert.ok(notes.some((n) => n.title.includes('เผยแพร่แล้ว')));
});

test('stories with personal data go to review, and their images stay private', async () => {
  aiReplies.push('{"decision":"approve","flags":[],"reason":"ok"}'); // AI says fine, rules still catch the phone number
  const r = await call('author', 'POST', '/api/stories', { ...STORY, title: 'ติดต่อสอบถามได้นะ', body: `${STORY.body} สนใจโทร 0812345678`, images: [dataUrl()], consent: true });
  assert.equal(r.json.data.status, 'pending');
  const own = (await call('author', 'GET', `/api/stories/${r.json.data.id}`)).json.data;
  assert.equal((await call('reader', 'GET', own.images[0].url)).status, 404, 'others cannot load unpublished photos');
  assert.equal((await call('author', 'GET', own.images[0].url)).status, 200);
  assert.equal((await call('reader', 'GET', `/api/stories/${r.json.data.id}`)).status, 404);
});

test('AI rejects spam and the author is told why', async () => {
  aiReplies.push('{"decision":"reject","flags":["spam"],"reason":"ขายข้อสอบ"}');
  const r = await call('author', 'POST', '/api/stories', { ...STORY, title: 'ขายแนวข้อสอบ ราคาถูก', consent: true });
  assert.equal(r.json.data.status, 'rejected');
  assert.match(r.json.data.reason, /ขายข้อสอบ/);
});

test('cheers toggle and comments notify the author', async () => {
  const c1 = (await call('reader', 'POST', `/api/stories/${storyId}/cheer`)).json.data;
  assert.deepEqual(c1, { cheered: true, cheers: 1 });
  const c2 = (await call('reader', 'POST', `/api/stories/${storyId}/cheer`)).json.data;
  assert.deepEqual(c2, { cheered: false, cheers: 0 });
  const cm = await call('reader', 'POST', `/api/stories/${storyId}/comments`, { body: 'เป็นกำลังใจให้นะครับ ขอบคุณที่แบ่งปัน' });
  assert.equal(cm.json.data.status, 'published');
  const notes = (await call('author', 'GET', '/api/notifications')).json.data.items;
  assert.ok(notes.some((n) => n.title.includes('คอมเมนต์')));
});

test('three reports send a story back to review', async () => {
  for (const who of ['reader', 'r2', 'r3']) await call(who, 'POST', '/api/stories/reports', { target_type: 'story', target_id: storyId, reason: 'ทดสอบรายงาน' });
  assert.equal((await db('stories').where({ id: storyId }).first()).status, 'pending');
  const reports = (await call('admin', 'GET', '/api/admin/reports')).json.data;
  await call('admin', 'POST', `/api/admin/reports/${reports[0].id}/resolve`, { action: 'dismiss' });
  assert.equal((await db('stories').where({ id: storyId }).first()).status, 'published');
});

test('proof is admin-only and deleted after verification', async () => {
  assert.equal((await call('reader', 'GET', `/api/admin/stories/${storyId}/proof`)).status, 403);
  const proof = await call('admin', 'GET', `/api/admin/stories/${storyId}/proof`);
  assert.equal(proof.status, 200);
  await call('admin', 'POST', `/api/admin/stories/${storyId}/verify`, { verified: true });
  const s = await db('stories').where({ id: storyId }).first();
  assert.equal(s.verified, 'verified');
  assert.equal(s.proof_file, null);
  assert.equal(readdirSync(path.join(dir, 'storage', 'proofs')).length, 0);
  assert.equal((await call('reader', 'GET', `/api/stories/${storyId}`)).json.data.verified, true);
});

test('offline pack includes keys; sync is capped and gives flat XP', async () => {
  const pack = (await call('reader', 'GET', '/api/exam/offline-pack')).json.data;
  assert.ok(pack.questions.length > 0);
  assert.ok(Number.isInteger(pack.questions[0].answer_index));
  const answers = pack.questions.map((q) => ({ qid: q.id, choice: q.answer_index }));
  const r = (await call('reader', 'POST', '/api/exam/offline-sync', { answers })).json.data;
  assert.equal(r.synced, answers.length);
  assert.ok(r.xp >= answers.length && r.xp <= answers.length + 120, `flat 1 XP each plus mission bonuses, got ${r.xp}`);
  const stats = await db('user_question_stats as s').join('users as u', 'u.id', 's.user_id').where('u.email', 'reader@example.test').sum({ c: 's.correct_count' }).first();
  assert.equal(Number(stats.c), answers.length, 'learning stats still record correctness');
  const many = Array.from({ length: 60 }, () => answers[0]);
  const capped = (await call('reader', 'POST', '/api/exam/offline-sync', { answers: many })).json.data;
  assert.equal(capped.synced, 50 - answers.length);
});

test('LINE: signature check, link by code, then notifications are pushed to LINE', async () => {
  const code = (await call('author', 'POST', '/api/line/link-code')).json.data.code;
  const payload = JSON.stringify({ events: [{ type: 'message', replyToken: 'rt1', source: { userId: 'U123' }, message: { type: 'text', text: `รหัส ${code}` } }] });
  const bad = await realFetch(`${base}/webhooks/line`, { method: 'POST', headers: { 'x-line-signature': 'bad', 'Content-Type': 'application/json' }, body: payload });
  assert.equal(bad.status, 401);
  const sig = createHmac('sha256', 'line-secret').update(payload).digest('base64');
  assert.equal(verifySignature(Buffer.from(payload), sig), true);
  const ok = await realFetch(`${base}/webhooks/line`, { method: 'POST', headers: { 'x-line-signature': sig, 'Content-Type': 'application/json' }, body: payload });
  assert.equal(ok.status, 200);
  await new Promise((r) => setTimeout(r, 100));
  assert.equal((await call('author', 'GET', '/api/line/status')).json.data.linked, true);
  assert.ok(linePushes.some((p) => p.url.endsWith('/reply') && p.body.messages[0].text.includes('เชื่อมบัญชีเรียบร้อย')));
  await call('author', 'POST', '/api/notifications/test');
  assert.ok(linePushes.some((p) => p.url.endsWith('/push') && p.body.to === 'U123'));
});

test('deleting the account removes story files', async () => {
  await call('author', 'DELETE', '/api/me/account');
  assert.equal(readdirSync(path.join(dir, 'storage', 'stories')).length, 0);
  assert.equal((await db('stories')).length, 0);
});
