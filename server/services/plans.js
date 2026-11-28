// Tier definitions and daily quotas. Prices come from .env so they can change without a deploy.
import { db, now } from '../db.js';
import { todayBangkok } from '../lib/util.js';
import { assertConsent } from './consent.js';

/** Features that send the user's own input to the AI provider. */
export const AI_FEATURES = new Set(['ask_posting', 'ai_eligibility', 'explain', 'tutor_message', 'smart_search', 'study_plan', 'story_polish', 'chatbot', 'khor_generate', 'interview']);

const num = (k, d) => (process.env[k] ? Number(process.env[k]) : d);

/** Daily limits per feature. null = unlimited. */
export const TIERS = {
  free: {
    name: 'Free',
    limits: { ask_posting: 5, ai_eligibility: 3, explain: 5, tutor_message: 10, mock_exam: 1, category_quiz: 5, smart_search: 10, study_plan: 1, story_polish: 3, chatbot: 20, khor_generate: 2, interview: 1 },
  },
  pro: {
    name: 'Pro',
    limits: { ask_posting: 50, ai_eligibility: 30, explain: 100, tutor_message: 150, mock_exam: null, category_quiz: null, smart_search: 100, study_plan: 5, story_polish: 30, chatbot: 200, khor_generate: 20, interview: 10 },
  },
};

export const FEATURE_LABELS = {
  ask_posting: 'ถาม AI เกี่ยวกับประกาศ',
  ai_eligibility: 'AI วิเคราะห์คุณสมบัติ',
  explain: 'AI อธิบายเฉลยใหม่',
  tutor_message: 'ข้อความถึงครูติว AI',
  mock_exam: 'ข้อสอบเสมือนจริง',
  category_quiz: 'แบบทดสอบจับเวลารายหมวด',
  smart_search: 'ค้นหางานด้วย AI',
  study_plan: 'AI จัดแผนอ่านหนังสือ',
  story_polish: 'AI ช่วยเกลาเรื่องเล่า',
  chatbot: 'ถาม น้องติด (AI ผู้ช่วย)',
  khor_generate: 'AI สร้างแนวข้อสอบภาค ข. ชุดใหม่',
  interview: 'ซ้อมสัมภาษณ์กับ AI',
};

/** Purchasable plans (all grant the "pro" tier for N days). */
export function purchasablePlans() {
  return {
    pro_monthly: { tier: 'pro', label: 'Pro รายเดือน', days: num('PLAN_PRO_MONTHLY_DAYS', 30), price: num('PLAN_PRO_MONTHLY_PRICE', 99) },
    pro_quarterly: { tier: 'pro', label: 'Pro 3 เดือน', days: num('PLAN_PRO_QUARTERLY_DAYS', 90), price: num('PLAN_PRO_QUARTERLY_PRICE', 249) },
  };
}

export async function activeSubscription(userId) {
  return db('subscriptions').where({ user_id: userId }).where('expires_at', '>', now()).orderBy('expires_at', 'desc').first();
}

export async function userTier(userId) {
  if (!userId) return 'free';
  return (await activeSubscription(userId)) ? 'pro' : 'free';
}

export async function usageToday(userId) {
  const rows = await db('usage_counters').where({ user_id: userId, day: todayBangkok() });
  return Object.fromEntries(rows.map((r) => [r.feature, r.count]));
}

/** Throws 402 when the user's tier quota for `feature` is used up today; otherwise counts one use. */
export async function consumeQuota(userId, feature) {
  if (AI_FEATURES.has(feature)) await assertConsent(userId, 'ai_processing');
  const tier = await userTier(userId);
  const limit = TIERS[tier].limits[feature];
  const day = todayBangkok();
  const row = await db('usage_counters').where({ user_id: userId, feature, day }).first();
  const used = row?.count || 0;
  if (limit != null && used >= limit) {
    const err = new Error(tier === 'free'
      ? `ใช้ "${FEATURE_LABELS[feature]}" ครบ ${limit} ครั้งของวันนี้แล้ว อัปเกรดเป็น Pro เพื่อใช้ได้มากขึ้น`
      : `ใช้ "${FEATURE_LABELS[feature]}" ครบโควตาของวันนี้แล้ว พรุ่งนี้มาใหม่นะ`);
    Object.assign(err, { status: 402, code: 'quota_exceeded', feature, tier, limit });
    throw err;
  }
  if (row) await db('usage_counters').where({ user_id: userId, feature, day }).increment('count', 1);
  else await db('usage_counters').insert({ user_id: userId, feature, day, count: 1 }).onConflict(['user_id', 'feature', 'day']).merge({ count: db.raw('usage_counters.count + 1') });
  return { tier, limit, used: used + 1 };
}

/** Give back one use when the feature failed for reasons that aren't the user's fault (AI error). */
export async function refundQuota(userId, feature) {
  await db('usage_counters').where({ user_id: userId, feature, day: todayBangkok() }).where('count', '>', 0).decrement('count', 1);
}

/** Wrap a feature call: count it, and refund if the work throws. */
export async function withQuota(userId, feature, fn) {
  await consumeQuota(userId, feature);
  try { return await fn(); } catch (e) { await refundQuota(userId, feature); throw e; }
}

export async function grantSubscription({ userId, plan, days, paymentId = null, grantedBy = 'payment' }) {
  const current = await activeSubscription(userId);
  const start = current ? new Date(`${String(current.expires_at).replace(' ', 'T')}Z`) : new Date();
  const end = new Date(start.getTime() + days * 86400000);
  const fmt = (d) => d.toISOString().slice(0, 19).replace('T', ' ');
  await db('subscriptions').insert({ user_id: userId, plan, starts_at: fmt(start), expires_at: fmt(end), payment_id: paymentId, granted_by: grantedBy });
  return { expires_at: end.toISOString() };
}
