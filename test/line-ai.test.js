// น้องติด in LINE OA: AI replies, real postings as context, memory, limits, group chats.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import path from 'node:path';
import { useTestDb } from './_testdb.js';

await useTestDb('lineai', {
  MINIMAX_API_KEY: 'test-key', MINIMAX_BASE_URL: 'https://minimax.test/v1', APP_URL: 'https://site.test',
  LINE_CHANNEL_SECRET: 'line-secret', LINE_CHANNEL_ACCESS_TOKEN: 'line-token', LINE_AI_DAILY_LIMIT: '3', SMTP_HOST: '',
});

const { db } = await import('../server/db.js');
const { createApp } = await import('../server/app.js');
const { toLineText } = await import('../server/services/line-ai.js');

const realFetch = globalThis.fetch;
let server;
let base;
const aiRequests = [];
const lineCalls = [];
let lastMessages = [];

before(async () => {
  await db.migrate.latest({ directory: path.resolve('db/migrations'), loadExtensions: ['.js'] });
  await db('provinces').insert({ code: '50', name_th: 'เชียงใหม่', name_en: 'Chiang Mai', region: 'north', lat: 18.79, lng: 98.98 });
  await db('job_postings').insert({
    slug: 'clerk', title: 'ประกาศรับสมัครเจ้าพนักงานธุรการ', position: 'เจ้าพนักงานธุรการ', agency: 'กรมทดสอบ', province_code: '50',
    source_hash: 'h1', source_url: 'https://agency.test/1', status: 'published', apply_end: '2099-12-31', published_at: '2026-11-01 00:00:00',
  });
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (u.startsWith('http://127.0.0.1')) return realFetch(url, opts);
    if (u.startsWith('https://minimax.test')) {
      aiRequests.push(JSON.parse(opts.body));
      return new Response(JSON.stringify({ choices: [{ message: { content: '**มีครับ** ดูได้ที่ [ค้นหางาน](/jobs.html)\n- ข้อ 1' } }], usage: { total_tokens: 12 }, base_resp: { status_code: 0 } }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (u.startsWith('https://api.line.me')) { lineCalls.push({ url: u, body: opts.body ? JSON.parse(opts.body) : null }); return new Response('{}', { status: 200 }); }
    return new Response('no', { status: 503 });
  };
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { globalThis.fetch = realFetch; server?.close(); await db.destroy(); });

async function send(text, source = { type: 'user', userId: 'U1' }) {
  const before = lineCalls.length;
  const payload = JSON.stringify({ events: [{ type: 'message', replyToken: `rt-${Math.random()}`, source, message: { type: 'text', text } }] });
  const sig = createHmac('sha256', 'line-secret').update(payload).digest('base64');
  const r = await realFetch(`${base}/webhooks/line`, { method: 'POST', headers: { 'x-line-signature': sig, 'Content-Type': 'application/json' }, body: payload });
  assert.equal(r.status, 200);
  for (let i = 0; i < 50; i++) {
    const reply = lineCalls.slice(before).find((c) => c.url.endsWith('/reply'));
    if (reply) { lastMessages = reply.body.messages; return reply.body.messages[0].text; }
    await new Promise((res) => setTimeout(res, 20));
  }
  return null;
}

test('markdown becomes plain LINE text with full links', () => {
  assert.equal(toLineText('**มีครับ** [ค้นหางาน](/jobs.html)\n- ข้อ 1'), 'มีครับ ค้นหางาน: https://site.test/jobs.html\n• ข้อ 1');
});

test('any question gets a MiniMax answer, with real open postings as context', async () => {
  const reply = await send('มีงานธุรการที่เชียงใหม่ไหม');
  assert.equal(reply, 'มีครับ ดูได้ที่ ค้นหางาน: https://site.test/jobs.html\n• ข้อ 1');
  const system = aiRequests.at(-1).messages[0].content;
  assert.match(system, /เจ้าพนักงานธุรการ \| กรมทดสอบ \| เชียงใหม่ \| ปิดรับ 2099-12-31 \| https:\/\/site\.test\/jobs\//);
  assert.ok(lineCalls.some((c) => c.url.endsWith('/chat/loading/start')), 'typing indicator shown');
  // Wow: a swipeable Flex carousel of real job cards follows the text, with quick-reply chips.
  const [, flex] = lastMessages;
  assert.equal(flex.type, 'flex');
  assert.equal(flex.contents.type, 'carousel');
  const card = flex.contents.contents[0];
  assert.equal(card.header.contents[1].text, 'เจ้าพนักงานธุรการ');
  assert.equal(card.header.background.type, 'linearGradient');
  assert.match(card.footer.contents[0].action.uri, /^https:\/\/site\.test\/jobs\/\d+-clerk\.html$/);
  assert.ok(flex.quickReply.items.length >= 4);
});

test('small talk gets text with quick replies but no job cards', async () => {
  await send('สวัสดีครับ', { type: 'user', userId: 'U5' });
  assert.equal(lastMessages.length, 1);
  assert.ok(lastMessages[0].quickReply);
});

test('the conversation is remembered, and "เริ่มใหม่" clears it', async () => {
  await send('สอบภาค ก. ต้องอ่านอะไรบ้าง');
  const msgs = aiRequests.at(-1).messages;
  assert.equal(msgs.at(-1).content, 'สอบภาค ก. ต้องอ่านอะไรบ้าง');
  assert.ok(msgs.some((m) => m.role === 'user' && m.content === 'มีงานธุรการที่เชียงใหม่ไหม'), 'earlier turn sent as history');
  assert.match(await send('เริ่มใหม่'), /เริ่มคุยใหม่/);
  // The chat stays in the admin inbox, but the AI no longer sees what came before.
  await send('ต่อเลย');
  assert.ok(!aiRequests.at(-1).messages.some((m) => m.content === 'มีงานธุรการที่เชียงใหม่ไหม'));
  assert.ok(Number((await db('line_chat_messages').where({ line_user_id: 'U1' }).count({ n: '*' }))[0].n) > 0);
});

test('accounts not linked to the website get a daily limit', async () => {
  for (const q of ['ถาม 1', 'ถาม 2', 'ถาม 3']) await send(q, { type: 'user', userId: 'U2' });
  const calls = aiRequests.length;
  assert.match(await send('ถาม 4', { type: 'user', userId: 'U2' }), /ครบแล้ว/);
  assert.equal(aiRequests.length, calls, 'no AI call after the limit');
});

test('in group chats น้องติด answers only when called', async () => {
  const calls = aiRequests.length;
  assert.equal(await send('คุยกันเองนะ', { type: 'group', groupId: 'G1', userId: 'U3' }), null);
  assert.equal(aiRequests.length, calls);
  assert.ok(await send('น้องติด สอบ ก.พ. สมัครที่ไหน', { type: 'group', groupId: 'G1', userId: 'U3' }));
  assert.equal(aiRequests.at(-1).messages.at(-1).content, 'สอบ ก.พ. สมัครที่ไหน');
});

test('turning AI replies off falls back to a short message', async () => {
  process.env.LINE_AI_REPLY = 'off';
  const calls = aiRequests.length;
  assert.match(await send('สวัสดี', { type: 'user', userId: 'U4' }), /ยังตอบคำถามใน LINE ไม่ได้/);
  assert.equal(aiRequests.length, calls);
  delete process.env.LINE_AI_REPLY;
});
