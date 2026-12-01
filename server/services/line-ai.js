// น้องติด in LINE OA: MiniMax answers any chat message, grounded with real open postings.
import { db } from '../db.js';
import { config } from '../config.js';
import { aiEnabled, chat } from '../ai/minimax.js';
import { lineChatbotSystemPrompt } from '../ai/prompts.js';
import { consumeQuota, refundQuota } from './plans.js';
import { searchJobs } from './search.js';
import { todayBangkok } from '../lib/util.js';
import { aiHistory, countGuestAi, guestAiUsed, resetAiContext } from './line-inbox.js';

const env = (k, d = '') => process.env[k] ?? d;
export const lineAiEnabled = () => aiEnabled() && env('LINE_AI_REPLY', 'on') !== 'off';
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
  return (await guestAiUsed(lineUserId, todayBangkok())) < limit;
}

/**
 * Answer one LINE text message. Returns a string (fixed message) or { text, jobs, query, sender: 'ai' }.
 * The conversation itself is kept by the LINE inbox; `beforeId` is the id of the message being answered.
 * `remember: false` (group chats) answers without history.
 */
export async function answerLine(lineUserId, text, { beforeId = null, remember = true } = {}) {
  const msg = String(text).trim().slice(0, 1500);
  if (RESET.test(msg)) {
    await resetAiContext(lineUserId);
    return 'เริ่มคุยใหม่แล้ว ✨ ถามน้องติดได้เลย';
  }
  if (!lineAiEnabled()) {
    return 'สวัสดีครับ 😊 ตอนนี้น้องติดยังตอบคำถามใน LINE ไม่ได้\nค้นหางานราชการได้ที่ ' + `${config.appUrl}/jobs.html`;
  }

  const link = await db('line_links as l').join('users as u', 'u.id', 'l.user_id').where('l.line_user_id', lineUserId).first('u.id', 'u.display_name');
  let charged = false;
  let guest = !link;
  if (link) {
    try { await consumeQuota(link.id, 'chatbot'); charged = true; } catch (e) {
      if (e.code === 'quota_exceeded') return `${e.message} 🙏\n${config.appUrl}/pricing.html`;
      // No AI consent on the web account yet: fall back to the guest allowance.
      guest = true;
      if (!(await guestAllowance(lineUserId))) return 'วันนี้ถามครบแล้วน้า 😊 พรุ่งนี้มาคุยกันใหม่';
    }
  } else if (!(await guestAllowance(lineUserId))) {
    return `วันนี้ถามน้องติดครบแล้ว 😊\nสมัครสมาชิกฟรีแล้วเชื่อมบัญชี LINE เพื่อถามได้มากขึ้น: ${config.appUrl}/auth.html`;
  }

  const history = remember ? await aiHistory(lineUserId, { beforeId }) : [];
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

  if (guest) await countGuestAi(lineUserId, todayBangkok());
  return { text: reply, jobs, query, sender: 'ai' };
}
