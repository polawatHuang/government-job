// LINE inbox (รวมแชต LINE): every 1:1 chat is kept, admins read and reply, AI pauses for humans, handoff.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import path from 'node:path';
import { useTestDb } from './_testdb.js';

await useTestDb('lineinbox', {
  ADMIN_EMAILS: 'admin@example.test', MINIMAX_API_KEY: 'test-key', MINIMAX_BASE_URL: 'https://minimax.test/v1', APP_URL: 'https://site.test',
  LINE_CHANNEL_SECRET: 'line-secret', LINE_CHANNEL_ACCESS_TOKEN: 'line-token', LINE_AI_DAILY_LIMIT: '50', LINE_HANDOFF_HOURS: '12', SMTP_HOST: '',
});

const { db } = await import('../server/db.js');
const { createApp } = await import('../server/app.js');
const { notify } = await import('../server/services/notify.js');

const realFetch = globalThis.fetch;
let server;
let base;
const jars = {};
const aiRequests = [];
const lineCalls = [];
let failPush = false;

before(async () => {
  await db.migrate.latest({ directory: path.resolve('db/migrations'), loadExtensions: ['.js'] });
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (u.startsWith('http://127.0.0.1')) return realFetch(url, opts);
    if (u.startsWith('https://minimax.test')) {
      aiRequests.push(JSON.parse(opts.body));
      return new Response(JSON.stringify({ choices: [{ message: { content: 'คำตอบจากน้องติด' } }], usage: { total_tokens: 5 }, base_resp: { status_code: 0 } }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (u.startsWith('https://api.line.me/v2/bot/profile/')) return new Response(JSON.stringify({ displayName: 'สมหญิง ใจดี', pictureUrl: 'https://profile.line-scdn.net/abc' }), { status: 200 });
    if (u.startsWith('https://api-data.line.me/v2/bot/message/')) return new Response(Buffer.from([0xff, 0xd8, 0xff]), { status: 200, headers: { 'content-type': 'image/jpeg' } });
    if (u.startsWith('https://api.line.me')) {
      lineCalls.push({ url: u, body: opts.body ? JSON.parse(opts.body) : null });
      if (failPush && u.endsWith('/push')) return new Response('{"message":"limit"}', { status: 429 });
      return new Response('{}', { status: 200 });
    }
    return new Response('no', { status: 503 });
  };
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  for (const [who, email] of [['admin', 'admin@example.test'], ['member', 'member@example.test']]) {
    await call(who, 'POST', '/api/auth/register', { email, password: 'test-pass-123', display_name: who, accept_terms: true, consents: { ai_processing: true } });
  }
});
after(async () => { globalThis.fetch = realFetch; server?.close(); await db.destroy(); });

async function call(who, method, url, body) {
  const res = await realFetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch', ...(jars[who] ? { Cookie: jars[who] } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get('set-cookie');
  if (set) jars[who] = set.split(';')[0];
  const ct = res.headers.get('content-type') || '';
  return { status: res.status, json: ct.includes('json') ? await res.json() : null, headers: res.headers, buf: ct.includes('image') ? Buffer.from(await res.arrayBuffer()) : null };
}

const tick = () => new Promise((r) => setTimeout(r, 20));
/** Send a webhook event and wait until it has been fully processed (logged + answered or not). */
async function webhook(event, userId = 'Uaaa') {
  const ev = { replyToken: `rt-${Math.random()}`, source: { type: 'user', userId }, timestamp: Date.now(), ...event };
  const payload = JSON.stringify({ events: [ev] });
  const sig = createHmac('sha256', 'line-secret').update(payload).digest('base64');
  const before = lineCalls.length;
  const countBefore = Number((await db('line_chat_messages').count({ n: '*' }))[0].n);
  const r = await realFetch(`${base}/webhooks/line`, { method: 'POST', headers: { 'x-line-signature': sig, 'Content-Type': 'application/json' }, body: payload });
  assert.equal(r.status, 200);
  // Done when the message count stops changing for a few ticks.
  let last = -1; let stable = 0;
  for (let i = 0; i < 100 && stable < 4; i++) {
    await tick();
    const n = Number((await db('line_chat_messages').count({ n: '*' }))[0].n);
    stable = n === last && n > countBefore ? stable + 1 : 0;
    last = n;
  }
  const reply = lineCalls.slice(before).find((c) => c.url.endsWith('/reply') && c.body.replyToken === ev.replyToken);
  return reply ? reply.body.messages[0].text : null;
}
const text = (t, userId) => webhook({ type: 'message', message: { id: String(Date.now()), type: 'text', text: t } }, userId);

test('every message and answer is kept, with the LINE profile, and appears in the admin inbox', async () => {
  assert.equal(await text('สวัสดีครับ มีงานไหม'), 'คำตอบจากน้องติด');
  const msgs = await db('line_chat_messages').where({ line_user_id: 'Uaaa' }).orderBy('id');
  assert.deepEqual(msgs.map((m) => m.sender), ['user', 'ai']);
  for (let i = 0; i < 20 && !(await db('line_contacts').where({ line_user_id: 'Uaaa' }).first()).display_name; i++) await tick();

  assert.equal((await call('member', 'GET', '/api/admin/line/chats')).status, 403, 'members cannot read the inbox');
  const list = await call('admin', 'GET', '/api/admin/line/chats');
  assert.equal(list.status, 200);
  const c = list.json.data.items[0];
  assert.equal(c.display_name, 'สมหญิง ใจดี');
  assert.equal(c.picture_url, 'https://profile.line-scdn.net/abc');
  assert.equal(c.unread, 1);
  assert.equal(c.last_sender, 'ai');
  assert.equal(list.json.data.counts.unread, 1);
  assert.equal((await call('admin', 'GET', '/api/admin/overview')).json.data.line.unread, 1);

  const thread = await call('admin', 'GET', '/api/admin/line/chats/Uaaa');
  assert.deepEqual(thread.json.data.messages.map((m) => [m.sender, m.content]), [['user', 'สวัสดีครับ มีงานไหม'], ['ai', 'คำตอบจากน้องติด']]);
  assert.equal(thread.json.data.contact.unread, 0, 'opening a chat marks it read');
});

test('an admin reply goes out as push, is logged, and pauses the AI for that chat', async () => {
  const pushes = lineCalls.filter((c) => c.url.endsWith('/push')).length;
  const r = await call('admin', 'POST', '/api/admin/line/chats/Uaaa/messages', { text: 'สวัสดีค่ะ เจ้าหน้าที่ตอบเองนะคะ' });
  assert.equal(r.status, 201);
  assert.equal(r.json.data.via, 'push');
  const push = lineCalls.filter((c) => c.url.endsWith('/push')).at(-1);
  assert.equal(lineCalls.filter((c) => c.url.endsWith('/push')).length, pushes + 1);
  assert.deepEqual(push.body, { to: 'Uaaa', messages: [{ type: 'text', text: 'สวัสดีค่ะ เจ้าหน้าที่ตอบเองนะคะ' }] });
  const c = (await call('admin', 'GET', '/api/admin/line/chats/Uaaa')).json.data;
  assert.equal(c.contact.ai_paused, true);
  assert.ok(c.contact.ai_paused_until, 'paused for LINE_HANDOFF_HOURS');
  assert.equal(c.messages.at(-1).sender, 'admin');
  assert.equal(c.messages.at(-1).admin_name, 'admin');
  assert.ok(await db('audit_log').where({ action: 'line_reply' }).first());

  // While paused the AI stays quiet; the message waits in the inbox and its reply token is kept.
  const calls = aiRequests.length;
  assert.equal(await text('ขอบคุณค่ะ แล้วสมัครยังไง'), null);
  assert.equal(aiRequests.length, calls);
  const contact = (await call('admin', 'GET', '/api/admin/line/chats')).json.data.items.find((x) => x.line_user_id === 'Uaaa');
  assert.equal(contact.unread, 1);
  assert.equal(contact.reply_free, true);

  // Answering within the minute uses the free reply token instead of a push.
  const r2 = await call('admin', 'POST', '/api/admin/line/chats/Uaaa/messages', { text: 'สมัครที่ลิงก์ในประกาศได้เลยค่ะ' });
  assert.equal(r2.json.data.via, 'reply');
  assert.equal(lineCalls.at(-1).url.endsWith('/reply'), true);
});

test('admins switch the AI back on; the AI then sees the admin turns as history', async () => {
  const r = await call('admin', 'PUT', '/api/admin/line/chats/Uaaa', { ai: true });
  assert.equal(r.json.data.ai_paused, false);
  assert.equal(await text('ขอถามต่อนะ'), 'คำตอบจากน้องติด');
  const sent = aiRequests.at(-1).messages;
  assert.equal(sent.at(-1).content, 'ขอถามต่อนะ');
  assert.equal(sent.filter((m) => m.content === 'ขอถามต่อนะ').length, 1, 'current message not duplicated in history');
  assert.ok(sent.some((m) => m.role === 'assistant' && m.content === 'สมัครที่ลิงก์ในประกาศได้เลยค่ะ'));
});

test('"คุยกับเจ้าหน้าที่" hands the chat to a human; the user can call น้องติด back while waiting', async () => {
  assert.match(await text('ขอคุยกับเจ้าหน้าที่ครับ', 'Ubbb'), /ส่งเรื่องให้เจ้าหน้าที่แล้ว/);
  let list = (await call('admin', 'GET', '/api/admin/line/chats', undefined)).json.data;
  assert.equal(list.items[0].line_user_id, 'Ubbb', 'people waiting for a human come first');
  assert.equal(list.items[0].handoff, true);
  assert.equal(list.counts.handoff, 1);
  assert.equal((await call('admin', 'GET', '/api/admin/line/chats?filter=handoff')).json.data.items.length, 1);

  const calls = aiRequests.length;
  assert.equal(await text('เรื่องสลิปโอนเงินครับ', 'Ubbb'), null, 'AI quiet while waiting for a human');
  assert.equal(aiRequests.length, calls);
  assert.match(await text('คุยกับน้องติด', 'Ubbb'), /น้องติดกลับมาแล้ว/);
  assert.equal(await text('งั้นถามน้องติดแทน', 'Ubbb'), 'คำตอบจากน้องติด');

  // Once an admin answers, the handoff is cleared and "คุยกับน้องติด" no longer overrides the admin.
  await text('ขอคุยกับแอดมิน', 'Ubbb');
  await call('admin', 'POST', '/api/admin/line/chats/Ubbb/messages', { text: 'แอดมินมาแล้วค่ะ' });
  list = (await call('admin', 'GET', '/api/admin/line/chats?filter=handoff')).json.data;
  assert.equal(list.items.length, 0);
  assert.equal(await text('คุยกับน้องติด', 'Ubbb'), null);

  const done = await call('admin', 'PUT', '/api/admin/line/chats/Ubbb', { done: true });
  assert.equal(done.json.data.done, true);
  await text('อีกเรื่องค่ะ', 'Ubbb');
  assert.equal((await call('admin', 'GET', '/api/admin/line/chats/Ubbb')).json.data.contact.done, false, 'a new message reopens the chat');
});

test('stickers, images, follow and block are kept; images are viewable by admins', async () => {
  await webhook({ type: 'message', message: { id: '111', type: 'sticker', packageId: '1', stickerId: '2', keywords: ['happy'] } }, 'Uccc');
  await webhook({ type: 'message', message: { id: '222', type: 'image' } }, 'Uccc');
  await webhook({ type: 'unfollow' }, 'Uccc');
  const t = (await call('admin', 'GET', '/api/admin/line/chats/Uccc')).json.data;
  assert.deepEqual(t.messages.map((m) => [m.sender, m.kind]), [['user', 'sticker'], ['bot', 'text'], ['user', 'image'], ['bot', 'text'], ['system', 'event']]);
  assert.equal(t.messages[2].media_id, '222');
  assert.equal(t.contact.followed, false);
  const img = await call('admin', 'GET', '/api/admin/line/chats/Uccc/media/222');
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('content-type'), 'image/jpeg');
  assert.equal((await call('admin', 'GET', '/api/admin/line/chats/Uccc/media/999')).status, 404, 'only media from this chat');
  const blocked = await call('admin', 'POST', '/api/admin/line/chats/Uccc/messages', { text: 'hi' });
  assert.equal(blocked.status, 400);
  assert.match(blocked.json.error.message, /บล็อก/);
});

test('LINE notifications to linked users show in the chat without bumping it up the list', async () => {
  const member = await db('users').where({ email: 'member@example.test' }).first();
  await db('line_links').insert({ user_id: member.id, line_user_id: 'Uddd', linked_at: '2026-12-01 00:00:00' });
  await text('สวัสดี', 'Uddd');
  const lastAt = (await db('line_contacts').where({ line_user_id: 'Uddd' }).first()).last_message_at;
  await notify(member.id, { type: 'closing_soon', title: 'ประกาศใกล้ปิดรับ', body: 'เหลือ 1 วัน', url: '/jobs/1-x.html' });
  const t = (await call('admin', 'GET', '/api/admin/line/chats/Uddd')).json.data;
  assert.equal(t.messages.at(-1).sender, 'notify');
  assert.match(t.messages.at(-1).content, /ประกาศใกล้ปิดรับ/);
  assert.equal(t.contact.user.email, 'member@example.test');
  assert.equal((await db('line_contacts').where({ line_user_id: 'Uddd' }).first()).last_message_at, lastAt);
  const found = (await call('admin', 'GET', '/api/admin/line/chats?q=member%40example')).json.data.items;
  assert.deepEqual(found.map((c) => c.line_user_id), ['Uddd']);
});

test('a push that LINE refuses (monthly quota) gives the admin a clear error and is not logged', async () => {
  await call('admin', 'PUT', '/api/admin/line/chats/Uaaa', { ai: true });
  failPush = true;
  const n = Number((await db('line_chat_messages').where({ line_user_id: 'Uaaa', sender: 'admin' }).count({ n: '*' }))[0].n);
  const r = await call('admin', 'POST', '/api/admin/line/chats/Uaaa/messages', { text: 'ทดสอบ' });
  failPush = false;
  assert.equal(r.status, 409);
  assert.match(r.json.error.message, /โควตา/);
  assert.equal(Number((await db('line_chat_messages').where({ line_user_id: 'Uaaa', sender: 'admin' }).count({ n: '*' }))[0].n), n);
});

test('PDPA: linked users get their LINE chat in the data export and it is deleted with the account; admins can delete any chat', async () => {
  const exp = await call('member', 'GET', '/api/me/export');
  assert.equal(exp.status, 200);
  assert.ok(exp.json.data.line_chat.some((m) => m.content === 'สวัสดี' && m.sender === 'user'));

  assert.equal((await call('member', 'DELETE', '/api/admin/line/chats/Ubbb')).status, 403);
  const del = await call('admin', 'DELETE', '/api/admin/line/chats/Ubbb');
  assert.equal(del.status, 200);
  assert.ok(del.json.data.deleted_messages > 0);
  assert.equal(Number((await db('line_chat_messages').where({ line_user_id: 'Ubbb' }).count({ n: '*' }))[0].n), 0);
  assert.equal(await db('line_contacts').where({ line_user_id: 'Ubbb' }).first(), undefined);
  assert.ok(await db('audit_log').where({ action: 'line_chat_deleted' }).first());

  const gone = await call('member', 'DELETE', '/api/me/account');
  assert.equal(gone.status, 200);
  assert.equal(Number((await db('line_chat_messages').where({ line_user_id: 'Uddd' }).count({ n: '*' }))[0].n), 0);
  assert.equal(await db('line_contacts').where({ line_user_id: 'Uddd' }).first(), undefined);
});
