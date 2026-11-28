// Success stories: moderation (rules + MiniMax), publishing, verification.
import { z } from 'zod';
import { db, now } from '../db.js';
import { aiEnabled, chatJson } from '../ai/minimax.js';
import { moderationMessages } from '../ai/prompts.js';
import { parseJson } from '../lib/util.js';
import { notify } from './notify.js';
import { awardBadge } from './gamification.js';
import { hasConsent } from './consent.js';

export const FEATURES = {
  search: 'ค้นหางาน / AI สรุปประกาศ',
  exams: 'คลังข้อสอบ',
  mock: 'ข้อสอบเสมือนจริง',
  review: 'ทบทวนข้อผิด',
  tutor: 'ครูติว AI',
  plan: 'แผนอ่านหนังสือ',
  missions: 'ภารกิจรายวัน / streak',
};

/** Cheap first pass: catch obvious personal data before spending AI tokens. */
export function detectPersonalData(text) {
  const t = String(text);
  const flags = [];
  if (/(?<!\d)\d[\s-]?\d{4}[\s-]?\d{5}[\s-]?\d{2}[\s-]?\d(?!\d)/.test(t)) flags.push('personal_data'); // 13-digit Thai ID
  if (/(?<!\d)0[689]\d[\s-]?\d{3}[\s-]?\d{4}(?!\d)/.test(t) || /(?<!\d)0[2-7]\d?[\s-]?\d{3}[\s-]?\d{4}(?!\d)/.test(t)) flags.push('personal_data'); // phone
  if (/(line\s*id|ไลน์\s*ไอดี|แอดไลน์|@[a-z0-9._]{3,})/i.test(t) && /(ขาย|รับติว|สนใจทัก|inbox|ทักแชท)/i.test(t)) flags.push('spam');
  return [...new Set(flags)];
}

const Moderation = z.object({
  decision: z.enum(['approve', 'review', 'reject']).catch('review'),
  flags: z.array(z.string()).default([]),
  reason: z.string().default(''),
});

/** Returns { decision, flags, reason }. Falls back to human review if AI is unavailable. */
export async function moderate(kind, text, { allowAi = true } = {}) {
  const ruleFlags = detectPersonalData(text);
  let ai = null;
  if (aiEnabled() && allowAi) {
    try { ai = await chatJson({ purpose: 'moderation', messages: moderationMessages({ kind, text: text.slice(0, 8000) }), schema: Moderation, maxTokens: 800 }); }
    catch (e) { ai = { decision: 'review', flags: [], reason: `ตรวจด้วย AI ไม่สำเร็จ: ${e.message}`.slice(0, 200) }; }
  }
  const flags = [...new Set([...(ai?.flags || []), ...ruleFlags])];
  let decision = ai?.decision || 'review';
  if (ruleFlags.includes('personal_data') && decision === 'approve') decision = 'review';
  return { decision, flags, reason: ai?.reason || (ruleFlags.length ? 'พบข้อมูลที่อาจเป็นข้อมูลส่วนตัว' : 'รอผู้ดูแลตรวจ') };
}

export function storyText(s) {
  return [s.title, `${s.position} ${s.agency}`, s.body, ...(Array.isArray(s.tips) ? s.tips : parseJson(s.tips, []))].join('\n');
}

/** Run moderation on a story and set its status; notify the author. */
export async function moderateStory(storyId) {
  const s = await db('stories').where({ id: storyId }).first();
  const m = await moderate('story', storyText(s), { allowAi: await hasConsent(s.user_id, 'ai_processing') });
  const status = m.decision === 'approve' ? 'published' : m.decision === 'reject' ? 'rejected' : 'pending';
  await db('stories').where({ id: storyId }).update({
    status, ai_flags: JSON.stringify(m.flags), moderation_note: m.reason.slice(0, 500), updated_at: now(),
    ...(status === 'published' && !s.published_at ? { published_at: now() } : {}),
  });
  await onStatusChange(s.user_id, storyId, status, m.reason);
  return { status, ...m };
}

export async function onStatusChange(userId, storyId, status, reason = '') {
  const url = `/story.html?id=${storyId}`;
  if (status === 'published') {
    await awardBadge(userId, 'storyteller');
    await notify(userId, { type: 'community', title: '🌟 เรื่องเล่าของคุณเผยแพร่แล้ว', body: 'ขอบคุณที่แบ่งปัน เรื่องของคุณจะเป็นแรงบันดาลใจให้คนอื่นอีกมาก', url, dedupe: `story-pub:${storyId}` });
  } else if (status === 'rejected') {
    await notify(userId, { type: 'community', title: 'เรื่องเล่าของคุณยังเผยแพร่ไม่ได้', body: reason || 'เนื้อหาไม่ตรงตามแนวทางของชุมชน แก้ไขแล้วส่งใหม่ได้', url: '/stories.html?mine=1', dedupe: `story-rej:${storyId}:${Date.now()}` });
  }
}

export function serializeStory(s, images = [], { viewerId = null, cheered = false } = {}) {
  return {
    id: s.id, agency: s.agency, position: s.position, exam_year: s.exam_year, prep_months: s.prep_months, title: s.title, body: s.body,
    tips: parseJson(s.tips, []), features_used: parseJson(s.features_used, []), verified: s.verified === 'verified', cheers: s.cheers,
    author: s.display_name, published_at: s.published_at, created_at: s.created_at,
    images: images.map((i) => ({ url: `/media/stories/${i.file}`, width: i.width, height: i.height })),
    cheered, is_mine: viewerId != null && s.user_id === viewerId,
    ...(viewerId != null && s.user_id === viewerId ? { status: s.status, moderation_note: s.moderation_note, verification: s.verified } : {}),
  };
}
