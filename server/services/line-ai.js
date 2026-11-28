// น้องติด in LINE OA: MiniMax answers any chat message, grounded with real open postings.
import { db } from '../db.js';
import { config } from '../config.js';
import { aiEnabled, chat } from '../ai/minimax.js';
import { lineChatbotSystemPrompt } from '../ai/prompts.js';
import { consumeQuota, refundQuota } from './plans.js';
import { searchJobs } from './search.js';
import { todayBangkok } from '../lib/util.js';

const env = (k, d = '') => process.env[k] ?? d;
export const lineAiEnabled = () => aiEnabled() && env('LINE_AI_REPLY', 'on') !== 'off';
const KEEP = 20; // turns stored per LINE user
const RESET = /^(เริ่มใหม่|ล้างแชท|reset|clear)$/i;
// Words that say "I'm asking about jobs" and filler to drop before searching.
const JOBBY = /งาน|สมัคร|ตำแหน่ง|เปิดรับ|ประกาศ|ราชการ|พนักงาน|ลูกจ้าง|อัตรา|บรรจุ|สอบ/;
const FILLER = /(มี|ไหม|มั้ย|บ้าง|อะไร|อยาก|หา|ขอ|ช่วย|หน่อย|ครับ|ค่ะ|คะ|นะ|จ้า|ที่|เปิดรับ(สมัคร)?|ประกาศ|รับสมัคร|สมัคร|งาน(ราชการ)?|ตอนนี้|ล่าสุด|แนะนำ|ทำ|ได้|ใน|จังหวัด|เกี่ยวกับ|[?？!.,])/g;

/** LINE shows plain text: turn markdown into readable text with full links. */
export function toLineText(md) {
  const site = config.appUrl;
  return String(md)
    .replace(/\[([^\]]+)\]\((\/[^)\s]*)\)/g, (_, t, p) => `${t}: ${site}${p}`)
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '$1: $2')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/^\s*[-*]\s+/gm, '• ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 4900);
}

/** Up to 5 real open postings that relate to the message (none if it is not about jobs). */
export async function relatedJobs(text) {
  if (!JOBBY.test(text)) return { jobs: [], query: null };
  const q = text.replace(FILLER, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
  try {
    const closing = /ใกล้ปิด|ปิดรับ|ด่วน/.test(text);
    let r = q.length >= 2 && !closing ? await searchJobs({ q, status: 'active', per_page: 5 }) : { items: [] };
    if (r.items.length) return { jobs: r.items, query: q };
    r = await searchJobs(closing ? { status: 'closing', per_page: 5 } : { status: 'active', sort: 'newest', per_page: 5 });
    return { jobs: r.items, query: null };
  } catch (e) {
    console.warn('line ai search', e.message);
    return { jobs: [], query: null };
  }
}

async function guestAllowance(lineUserId) {
  const limit = Number(env('LINE_AI_DAILY_LIMIT', '15')) || 15;
  // created_at is UTC; "today" in Bangkok starts at 17:00 UTC the previous day.
  const start = new Date(`${todayBangkok()}T00:00:00+07:00`).toISOString().slice(0, 19).replace('T', ' ');
  const [{ n }] = await db('line_chat_messages').where({ line_user_id: lineUserId, role: 'user' }).where('created_at', '>=', start).count({ n: '*' });
  return Number(n) < limit;
}

/** Answer one LINE text message. Returns a string, or { text, jobs, query } when job cards should follow. */
export async function answerLine(lineUserId, text) {
  const msg = String(text).trim().slice(0, 1500);
  if (RESET.test(msg)) {
    await db('line_chat_messages').where({ line_user_id: lineUserId }).del();
    return 'เริ่มคุยใหม่แล้ว ✨ ถามน้องติดได้เลย';
  }
  if (!lineAiEnabled()) {
    return 'สวัสดีครับ 😊 ตอนนี้น้องติดยังตอบคำถามใน LINE ไม่ได้\nค้นหางานราชการได้ที่ ' + `${config.appUrl}/jobs.html`;
  }

  const link = await db('line_links as l').join('users as u', 'u.id', 'l.user_id').where('l.line_user_id', lineUserId).first('u.id', 'u.display_name');
  let charged = false;
  if (link) {
    try { await consumeQuota(link.id, 'chatbot'); charged = true; } catch (e) {
      if (e.code === 'quota_exceeded') return `${e.message} 🙏\n${config.appUrl}/pricing.html`;
      // No AI consent on the web account yet: fall back to the guest allowance.
      if (!(await guestAllowance(lineUserId))) return 'วันนี้ถามครบแล้วน้า 😊 พรุ่งนี้มาคุยกันใหม่';
    }
  } else if (!(await guestAllowance(lineUserId))) {
    return `วันนี้ถามน้องติดครบแล้ว 😊\nสมัครสมาชิกฟรีแล้วเชื่อมบัญชี LINE เพื่อถามได้มากขึ้น: ${config.appUrl}/auth.html`;
  }

  const history = (await db('line_chat_messages').where({ line_user_id: lineUserId }).orderBy('id', 'desc').limit(10).select('role', 'content')).reverse();
  const { jobs, query } = await relatedJobs(msg);
  let reply;
  try {
    const { content } = await chat({
      purpose: 'line_chatbot', model: config.minimax.chatbotModel, maxTokens: 900, effort: 'low', timeoutMs: 45_000,
      messages: [
        { role: 'system', content: lineChatbotSystemPrompt({ name: link?.display_name, today: todayBangkok(), siteUrl: config.appUrl, jobs }) },
        ...history,
        { role: 'user', content: msg },
      ],
    });
    reply = toLineText(content) || 'ขอโทษนะ น้องติดยังตอบไม่ได้ ลองถามใหม่อีกครั้ง';
  } catch (e) {
    if (charged) await refundQuota(link.id, 'chatbot');
    console.error('line ai', e.message);
    return 'ขอโทษนะ ตอนนี้น้องติดตอบไม่ได้ ลองใหม่อีกครั้งในอีกสักครู่ 🙏';
  }

  await db('line_chat_messages').insert([
    { line_user_id: lineUserId, role: 'user', content: msg },
    { line_user_id: lineUserId, role: 'assistant', content: reply.slice(0, 4000) },
  ]);
  const old = await db('line_chat_messages').where({ line_user_id: lineUserId }).orderBy('id', 'desc').offset(KEEP).limit(1).first('id');
  if (old) await db('line_chat_messages').where({ line_user_id: lineUserId }).where('id', '<=', old.id).del();
  return jobs.length ? { text: reply, jobs, query } : reply;
}
