// Readiness score (0-100) toward passing ภาค ก., plus the AI study plan.
import { z } from 'zod';
import { db } from '../db.js';
import { chatJson } from '../ai/minimax.js';
import { studyPlanMessages } from '../ai/prompts.js';
import { parseJson, todayBangkok } from '../lib/util.js';
import { MOCK_BLUEPRINT, PASS_PERCENT } from './exams.js';
import { SUBJECTS } from '../../db/seeds/exam-categories.js';

const TARGET_ACCURACY = 75; // aim above the 60% pass line for a safety margin
const COVERAGE_TARGET = 150; // distinct questions per subject that count as "well practised"

export async function computeReadiness(userId) {
  const today = todayBangkok();
  const since = new Date(Date.parse(`${today}T00:00:00Z`) - 13 * 86400000).toISOString().slice(0, 10);
  const [perCat, activeDays, lastMock] = await Promise.all([
    db('user_question_stats as s').join('questions as q', 'q.id', 's.question_id').join('exam_categories as c', 'c.id', 'q.category_id')
      .where('s.user_id', userId).select('c.id', 'c.name_th', 'c.subject')
      .sum({ ok: 's.correct_count' }).sum({ bad: 's.wrong_count' }).count({ seen: 's.question_id' }).groupBy('c.id', 'c.name_th', 'c.subject'),
    db('xp_ledger').where({ user_id: userId }).where('day', '>=', since).where('amount', '>', 0).countDistinct({ n: 'day' }).first(),
    db('exam_attempts').where({ user_id: userId, mode: 'mock' }).whereNotNull('submitted_at').orderBy('id', 'desc').first('score', 'total'),
  ]);

  const subjects = Object.entries(SUBJECTS).map(([key, s]) => {
    const cats = perCat.filter((c) => c.subject === key);
    const ok = cats.reduce((n, c) => n + Number(c.ok), 0);
    const bad = cats.reduce((n, c) => n + Number(c.bad), 0);
    const seen = cats.reduce((n, c) => n + Number(c.seen), 0);
    return { key, name: s.name_th, weight: MOCK_BLUEPRINT.shares[key], seen, accuracy: ok + bad ? Math.round((ok / (ok + bad)) * 100) : null };
  });
  const weighted = (fn) => Math.round(subjects.reduce((n, s) => n + fn(s) * s.weight, 0));
  const accuracy = weighted((s) => s.accuracy ?? 0);
  const accuracyComp = Math.min(100, Math.round((accuracy / TARGET_ACCURACY) * 100));
  const coverage = weighted((s) => Math.min(100, (s.seen / COVERAGE_TARGET) * 100));
  const consistency = Math.round((Number(activeDays?.n || 0) / 14) * 100);
  const mockPct = lastMock?.total ? Math.round((lastMock.score / lastMock.total) * 100) : null;
  const mockComp = mockPct == null ? accuracyComp * 0.8 : Math.min(100, (mockPct / TARGET_ACCURACY) * 100);
  const score = Math.round(0.45 * accuracyComp + 0.2 * coverage + 0.15 * consistency + 0.2 * mockComp);
  const totalSeen = subjects.reduce((n, s) => n + s.seen, 0);

  const catScores = perCat.map((c) => ({ id: c.id, name: c.name_th, seen: Number(c.seen), acc: Math.round((Number(c.ok) / Math.max(1, Number(c.ok) + Number(c.bad))) * 100) }))
    .filter((c) => c.seen >= 3);
  const weak = [...catScores].sort((a, b) => a.acc - b.acc).filter((c) => c.acc < TARGET_ACCURACY).slice(0, 3);
  const strong = [...catScores].sort((a, b) => b.acc - a.acc).filter((c) => c.acc >= TARGET_ACCURACY).slice(0, 3);
  const untouched = Object.entries(SUBJECTS).filter(([k]) => !subjects.find((s) => s.key === k && s.seen > 0)).map(([, s]) => s.name_th);

  const focus = [];
  if (untouched.length) focus.push(`เริ่มฝึกวิชา ${untouched.join(', ')} (ยังไม่เคยทำ)`);
  for (const w of weak.slice(0, 2)) focus.push(`ฝึกหมวด "${w.name}" เพิ่ม (แม่นยำ ${w.acc}%)`);
  if (consistency < 50) focus.push('ฝึกให้สม่ำเสมอทุกวัน แม้วันละ 10 ข้อ');
  if (mockPct == null && totalSeen >= 40) focus.push('ลองทำข้อสอบเสมือนจริงเพื่อวัดผลจริง');
  if (!focus.length) focus.push('รักษาระดับ ทำข้อสอบเสมือนจริงสัปดาห์ละ 1-2 ชุด');

  return {
    score: Math.max(0, Math.min(100, score)),
    confidence: totalSeen >= 100 ? 'high' : totalSeen >= 30 ? 'medium' : 'low',
    label: score >= 80 ? 'พร้อมสอบ' : score >= 60 ? 'ใกล้พร้อม' : score >= 35 ? 'กำลังพัฒนา' : 'เริ่มต้น',
    components: { accuracy, coverage, consistency, mock: mockPct },
    subjects, weak, strong, focus, pass_percent: PASS_PERCENT, total_seen: totalSeen,
  };
}

const PlanSchema = z.object({
  summary: z.string().catch('แผนอ่านหนังสือที่จัดตามจุดอ่อนของคุณ'),
  weeks: z.array(z.object({ week: z.coerce.number(), theme: z.string(), goals: z.array(z.string()).default([]), daily: z.array(z.string()).default([]) })).min(1).max(12),
  tips: z.array(z.string()).default([]),
});

export async function generateStudyPlan(user, { inspiration = null } = {}) {
  const profile = await db('user_profiles').where({ user_id: user.id }).first();
  const readiness = await computeReadiness(user.id);
  const examDate = profile?.goal_exam_date ? String(profile.goal_exam_date).slice(0, 10) : null;
  const daysLeft = examDate ? Math.round((Date.parse(examDate) - Date.parse(todayBangkok())) / 86400000) : null;
  // Up to 6 weeks keeps the answer short enough to arrive whole and fast.
  const weeks = Math.max(1, Math.min(6, daysLeft != null && daysLeft > 0 ? Math.ceil(daysLeft / 7) : 4));
  const plan = await chatJson({
    purpose: 'study_plan',
    messages: studyPlanMessages({
      name: user.display_name, goal: [profile?.goal_position, profile?.goal_agency].filter(Boolean).join(' · '),
      examDate, weeks, readiness, weakCategories: readiness.weak.map((w) => `${w.name} (${w.acc}%)`), strongCategories: readiness.strong.map((w) => w.name), inspiration,
    }),
    schema: PlanSchema,
    maxTokens: 6000,
    effort: 'low',
    timeoutMs: 50_000, // stay under the web server's proxy timeout
    attempts: 1,
  });
  const [id] = await db('study_plans').insert({ user_id: user.id, plan: JSON.stringify(plan), readiness: readiness.score, exam_date: examDate });
  return { id: typeof id === 'object' ? id.id : id, plan, readiness: readiness.score, exam_date: examDate, created_at: new Date().toISOString() };
}

export async function latestStudyPlan(userId) {
  const row = await db('study_plans').where({ user_id: userId }).orderBy('id', 'desc').first();
  return row ? { id: row.id, plan: parseJson(row.plan, null), readiness: row.readiness, exam_date: row.exam_date, created_at: row.created_at } : null;
}
