// LINE Official Account (Messaging API): account linking by one-time code, and push notifications.
// Docs: https://developers.line.biz/en/reference/messaging-api/
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { db, now } from '../db.js';
import { answerLine, lineAiEnabled } from './line-ai.js';

const env = (k, d = '') => process.env[k] ?? d;
export const lineEnabled = () => Boolean(env('LINE_CHANNEL_SECRET') && env('LINE_CHANNEL_ACCESS_TOKEN'));
export const addFriendUrl = () => (env('LINE_OA_ID') ? `https://line.me/R/ti/p/${encodeURIComponent(env('LINE_OA_ID'))}` : null);

export function verifySignature(rawBody, signature, secret = env('LINE_CHANNEL_SECRET')) {
  if (!signature || !secret) return false;
  const expected = createHmac('sha256', secret).update(rawBody).digest();
  let given;
  try { given = Buffer.from(String(signature), 'base64'); } catch { return false; }
  return given.length === expected.length && timingSafeEqual(given, expected);
}

async function lineApi(path, body) {
  const res = await fetch(`https://api.line.me/v2/bot/message/${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env('LINE_CHANNEL_ACCESS_TOKEN')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`LINE ${path} HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
}
export const replyMessages = (replyToken, messages) => lineApi('reply', { replyToken, messages: messages.slice(0, 5) });
export const pushMessages = (to, messages) => lineApi('push', { to, messages: messages.slice(0, 5) });
export const replyText = (replyToken, text) => lineApi('reply', { replyToken, messages: [{ type: 'text', text: text.slice(0, 4900) }] });
export const pushText = (to, text) => lineApi('push', { to, messages: [{ type: 'text', text: text.slice(0, 4900) }] });

/** "typing…" dots in a 1:1 chat while the AI thinks (best effort). */
export async function showLoading(chatId, seconds = 20) {
  try {
    await fetch('https://api.line.me/v2/bot/chat/loading/start', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env('LINE_CHANNEL_ACCESS_TOKEN')}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ chatId, loadingSeconds: seconds }),
      signal: AbortSignal.timeout(5_000),
    });
  } catch { /* cosmetic only */ }
}

export async function createLinkCode(userId) {
  await db('line_link_codes').where({ user_id: userId }).del();
  for (let i = 0; i < 5; i++) {
    const code = String(randomInt(100000, 1000000));
    const expires = new Date(Date.now() + 15 * 60000).toISOString().slice(0, 19).replace('T', ' ');
    try { await db('line_link_codes').insert({ code, user_id: userId, expires_at: expires }); return { code, expires_at: `${expires.replace(' ', 'T')}Z` }; }
    catch { /* code collision, retry */ }
  }
  throw new Error('สร้างรหัสไม่สำเร็จ ลองใหม่อีกครั้ง');
}

/** Handle one webhook event. Returns a reply (string, or { text, jobs } for job cards) or null. */
export async function handleEvent(ev) {
  const lineUserId = ev.source?.userId;
  if (!lineUserId) return null;
  if (ev.type === 'unfollow') { await db('line_links').where({ line_user_id: lineUserId }).del(); return null; }
  if (ev.type === 'follow') {
    return `ยินดีต้อนรับสู่สอบติด.ไทย 🎉 น้องติดเอง!
${lineAiEnabled() ? '💬 พิมพ์ถามได้ทุกเรื่อง เช่น "มีงานราชการวุฒิ ปวส. ที่เชียงใหม่ไหม" หรือ "สอบภาค ก. ต้องอ่านอะไร"\n' : ''}🔔 เชื่อมบัญชีเพื่อรับแจ้งเตือนงานใหม่และวันปิดรับ: เข้าเว็บ > หน้า "ของฉัน" > การแจ้งเตือน > เชื่อม LINE แล้วส่งรหัส 6 หลักมาที่แชทนี้`;
  }
  if (ev.type !== 'message' || ev.message?.type !== 'text') {
    return ev.type === 'message' && !['group', 'room'].includes(ev.source?.type) ? 'ตอนนี้น้องติดอ่านได้เฉพาะข้อความตัวอักษรนะ พิมพ์ถามมาได้เลย 😊' : null;
  }
  const text = String(ev.message.text).trim();
  // In group chats, answer only when someone calls น้องติด.
  if (['group', 'room'].includes(ev.source?.type)) {
    const called = text.match(/^(น้องติด|@?สอบติด)[\s,:]*(.*)$/s);
    return called && called[2] ? answerLine(lineUserId, called[2]) : null;
  }
  // A short message carrying a 6-digit number ("123456", "รหัส 123456") is a link code; anything else goes to the AI.
  const m = text.length <= 24 ? text.match(/(?<!\d)(\d{6})(?!\d)/) : null;
  if (!m) {
    if (lineAiEnabled()) await showLoading(lineUserId);
    return answerLine(lineUserId, text);
  }
  const row = await db('line_link_codes').where({ code: m[1] }).where('expires_at', '>', now()).first();
  if (!row) return 'รหัสไม่ถูกต้องหรือหมดอายุแล้ว ขอรหัสใหม่ได้ที่หน้า "ของฉัน" บนเว็บ';
  await db.transaction(async (trx) => {
    await trx('line_links').where({ line_user_id: lineUserId }).orWhere({ user_id: row.user_id }).del();
    await trx('line_links').insert({ user_id: row.user_id, line_user_id: lineUserId, linked_at: now() });
    await trx('line_link_codes').where({ code: row.code }).del();
  });
  return '✅ เชื่อมบัญชีเรียบร้อย! เราจะแจ้งเตือนประกาศใหม่ วันปิดรับสมัคร และวันสอบทาง LINE นี้';
}
