// LINE Official Account (Messaging API): webhook handling, account linking by one-time code, push notifications.
// Every 1:1 chat is kept in the LINE inbox (services/line-inbox.js) for admins.
// Docs: https://developers.line.biz/en/reference/messaging-api/
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { db, now } from '../db.js';
import { answerLine, lineAiEnabled } from './line-ai.js';
import { lineEnabled, pushMessages, replyMessages, showLoading } from './line-api.js';
import {
  aiPaused, ensureContact, HANDOFF, keepReplyToken, logMessage, pushNotification, refreshProfile, requestHandoff, RESUME_AI, setAi,
} from './line-inbox.js';

export { lineEnabled, pushMessages, replyMessages, showLoading };
const env = (k, d = '') => process.env[k] ?? d;
export const addFriendUrl = () => (env('LINE_OA_ID') ? `https://line.me/R/ti/p/${encodeURIComponent(env('LINE_OA_ID'))}` : null);

export function verifySignature(rawBody, signature, secret = env('LINE_CHANNEL_SECRET')) {
  if (!signature || !secret) return false;
  const expected = createHmac('sha256', secret).update(rawBody).digest();
  let given;
  try { given = Buffer.from(String(signature), 'base64'); } catch { return false; }
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export const replyText = (replyToken, text) => replyMessages(replyToken, [{ type: 'text', text: text.slice(0, 4900) }]);
/** Push a notification to a linked user; it is also kept in the LINE inbox. */
export const pushText = (to, text) => pushNotification(to, text);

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

const MEDIA_LABEL = { image: '[รูปภาพ]', video: '[วิดีโอ]', audio: '[ข้อความเสียง]', file: '[ไฟล์]', sticker: '[สติกเกอร์]', location: '[ตำแหน่ง]' };

/** Keep what a user sent in a 1:1 chat (the LINE inbox). Returns the message id or null. */
async function logInbound(lineUserId, ev) {
  if (ev.type === 'follow') {
    await ensureContact(lineUserId);
    await db('line_contacts').where({ line_user_id: lineUserId }).update({ followed: true });
    return logMessage(lineUserId, { sender: 'system', kind: 'event', content: 'เพิ่มเพื่อน LINE OA' });
  }
  if (ev.type === 'unfollow') {
    await ensureContact(lineUserId);
    await db('line_contacts').where({ line_user_id: lineUserId }).update({ followed: false, reply_token: null });
    return logMessage(lineUserId, { sender: 'system', kind: 'event', content: 'บล็อก LINE OA' });
  }
  if (ev.type !== 'message' || !ev.message) return null;
  const m = ev.message;
  if (m.type === 'text') return logMessage(lineUserId, { sender: 'user', content: String(m.text) });
  const label = MEDIA_LABEL[m.type] || `[${m.type}]`;
  if (m.type === 'location') return logMessage(lineUserId, { sender: 'user', kind: 'location', content: [label, m.title, m.address].filter(Boolean).join(' '), meta: { lat: m.latitude, lng: m.longitude } });
  if (m.type === 'sticker') return logMessage(lineUserId, { sender: 'user', kind: 'sticker', content: m.keywords?.length ? `${label} ${m.keywords.slice(0, 3).join(', ')}` : label });
  const kind = ['image', 'video', 'audio', 'file'].includes(m.type) ? m.type : 'text';
  return logMessage(lineUserId, { sender: 'user', kind, content: m.fileName ? `${label} ${m.fileName}` : label, meta: kind === 'text' ? null : { mid: String(m.id) } });
}

/** Keep what the OA answered (AI or a fixed bot message). */
async function logOutbound(lineUserId, reply) {
  const r = typeof reply === 'string' ? { text: reply } : reply;
  const meta = r.jobs?.length ? { jobs: r.jobs.map((j) => ({ id: j.id, title: j.position || j.title, url: j.url || null })) } : null;
  await logMessage(lineUserId, { sender: r.sender || 'bot', content: r.text, meta });
}

/** Webhook entry: log, decide a reply, deliver it, log the reply. */
export async function processEvent(ev, { toMessages }) {
  const lineUserId = ev.source?.userId;
  const direct = Boolean(lineUserId) && ev.source?.type === 'user';
  let inboundId = null;
  if (direct) {
    const contact = await ensureContact(lineUserId);
    refreshProfile(contact); // best effort, not awaited: never delays the answer
    inboundId = await logInbound(lineUserId, ev);
  }
  const reply = await handleEvent(ev, { inboundId });
  if (!reply) {
    if (direct && inboundId && ev.type === 'message' && ev.replyToken) await keepReplyToken(lineUserId, ev.replyToken);
    return null;
  }
  if (!ev.replyToken) return reply;
  // A slow AI answer can outlive the reply token: fall back to a push message.
  const messages = toMessages(reply);
  try { await replyMessages(ev.replyToken, messages); }
  catch (e) { if (lineUserId) await pushMessages(lineUserId, messages); else throw e; }
  if (direct) await logOutbound(lineUserId, reply);
  return reply;
}

/** Decide the reply to one webhook event: a string (fixed message), { text, jobs, sender } (AI), or null. */
export async function handleEvent(ev, { inboundId = null } = {}) {
  const lineUserId = ev.source?.userId;
  if (!lineUserId) return null;
  const group = ['group', 'room'].includes(ev.source?.type);
  if (ev.type === 'unfollow') { await db('line_links').where({ line_user_id: lineUserId }).del(); return null; }
  if (ev.type === 'follow') {
    return `ยินดีต้อนรับสู่สอบติด.ไทย 🎉 น้องติดเอง!
${lineAiEnabled() ? '💬 พิมพ์ถามได้ทุกเรื่อง เช่น "มีงานราชการวุฒิ ปวส. ที่เชียงใหม่ไหม" หรือ "สอบภาค ก. ต้องอ่านอะไร"\n' : ''}🙋 อยากคุยกับเจ้าหน้าที่ พิมพ์ "คุยกับเจ้าหน้าที่"
🔔 เชื่อมบัญชีเพื่อรับแจ้งเตือนงานใหม่และวันปิดรับ: เข้าเว็บ > หน้า "ของฉัน" > การแจ้งเตือน > เชื่อม LINE แล้วส่งรหัส 6 หลักมาที่แชทนี้`;
  }
  const contact = group ? null : await db('line_contacts').where({ line_user_id: lineUserId }).first();
  const paused = group ? false : await aiPaused(contact);
  if (ev.type !== 'message' || ev.message?.type !== 'text') {
    // While a person handles the chat, stickers/images just wait in the inbox.
    return ev.type === 'message' && !group && !paused ? 'ตอนนี้น้องติดอ่านได้เฉพาะข้อความตัวอักษรนะ พิมพ์ถามมาได้เลย 😊\n(อยากคุยกับเจ้าหน้าที่ พิมพ์ "คุยกับเจ้าหน้าที่")' : null;
  }
  const text = String(ev.message.text).trim();
  // In group chats, answer only when someone calls น้องติด (nothing is kept from groups).
  if (group) {
    const called = text.match(/^(น้องติด|@?สอบติด)[\s,:]*(.*)$/s);
    return called && called[2] ? answerLine(lineUserId, called[2], { remember: false }) : null;
  }
  // A short message carrying a 6-digit number ("123456", "รหัส 123456") is a link code.
  const m = text.length <= 24 ? text.match(/(?<!\d)(\d{6})(?!\d)/) : null;
  if (m) return linkAccount(lineUserId, m[1]);
  if (text.length <= 40 && HANDOFF.test(text)) {
    const already = Boolean(contact?.handoff_at);
    await requestHandoff(lineUserId);
    return already ? null : '🙋 ส่งเรื่องให้เจ้าหน้าที่แล้ว จะตอบกลับในแชทนี้โดยเร็วที่สุด\nระหว่างนี้พิมพ์รายละเอียดทิ้งไว้ได้เลย (ถ้าอยากให้น้องติดตอบต่อ พิมพ์ "คุยกับน้องติด")';
  }
  if (paused) {
    // The user may call น้องติด back while still waiting for a human (not once an admin has taken over).
    if (contact?.handoff_at && RESUME_AI.test(text)) { await setAi(lineUserId, true); return 'น้องติดกลับมาแล้ว ✨ ถามได้เลย'; }
    return null;
  }
  if (lineAiEnabled()) await showLoading(lineUserId);
  return answerLine(lineUserId, text, { beforeId: inboundId });
}

async function linkAccount(lineUserId, code) {
  const row = await db('line_link_codes').where({ code }).where('expires_at', '>', now()).first();
  if (!row) return 'รหัสไม่ถูกต้องหรือหมดอายุแล้ว ขอรหัสใหม่ได้ที่หน้า "ของฉัน" บนเว็บ';
  await db.transaction(async (trx) => {
    await trx('line_links').where({ line_user_id: lineUserId }).orWhere({ user_id: row.user_id }).del();
    await trx('line_links').insert({ user_id: row.user_id, line_user_id: lineUserId, linked_at: now() });
    await trx('line_link_codes').where({ code: row.code }).del();
  });
  return '✅ เชื่อมบัญชีเรียบร้อย! เราจะแจ้งเตือนประกาศใหม่ วันปิดรับสมัคร และวันสอบทาง LINE นี้';
}
