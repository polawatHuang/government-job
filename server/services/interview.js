// AI mock interview (ภาค ค.). Questions are planned per position/agency; each answer is scored
// on content, structure, relevance and attitude (1-5); a final report summarises the session.
import { z } from 'zod';
import { db, now } from '../db.js';
import { chatJson } from '../ai/minimax.js';
import { interviewFeedbackMessages, interviewPlanMessages, interviewReportMessages } from '../ai/prompts.js';
import { parseJson } from '../lib/util.js';
import { awardBadge } from './gamification.js';

export const CRITERIA = { content: 'สาระของคำตอบ', structure: 'การเรียบเรียง', relevance: 'เชื่อมกับตำแหน่ง', attitude: 'ทัศนคติ' };
const score = z.coerce.number().min(1).max(5).catch(3);
const Feedback = z.object({
  scores: z.object({ content: score, structure: score, relevance: score, attitude: score }),
  strengths: z.array(z.string()).default([]),
  improve: z.array(z.string()).default([]),
  better_answer: z.string().default(''),
});

export async function startInterview({ userId, posting = null, position, agency, mode = 'coach', total = 5 }) {
  const pos = (posting?.position || posting?.title || position || '').slice(0, 191);
  const ag = (posting?.agency || agency || '').slice(0, 191);
  if (!pos) throw Object.assign(new Error('ระบุตำแหน่งที่จะซ้อมสัมภาษณ์'), { status: 400 });
  const context = posting ? [posting.summary, posting.qualifications && `คุณสมบัติ: ${posting.qualifications}`, posting.selection_method && `วิธีคัดเลือก: ${posting.selection_method}`].filter(Boolean).join('\n').slice(0, 3000) : '';
  const plan = await chatJson({
    purpose: 'interview_plan', messages: interviewPlanMessages({ position: pos, agency: ag, context, total }), maxTokens: 2000,
    schema: z.object({ questions: z.array(z.object({ focus: z.string().default('อื่นๆ'), question: z.string().min(5) })).min(3).max(8) }),
  });
  const qs = plan.questions.slice(0, total);
  const [id] = await db('interview_sessions').insert({ user_id: userId, posting_id: posting?.id ?? null, position: pos, agency: ag || null, mode, total_questions: qs.length, created_at: now() });
  const sessionId = typeof id === 'object' ? id.id : id;
  await db('interview_turns').insert(qs.map((q, i) => ({ session_id: sessionId, idx: i + 1, question: q.question.slice(0, 1000), focus: q.focus.slice(0, 60) })));
  return sessionId;
}

export async function loadInterview(id, userId) {
  const s = await db('interview_sessions').where({ id: Number(id), user_id: userId }).first();
  if (!s) throw Object.assign(new Error('ไม่พบการสัมภาษณ์'), { status: 404 });
  const turns = await db('interview_turns').where({ session_id: s.id }).orderBy('idx');
  return { ...s, report: parseJson(s.report, null), turns: turns.map((t) => ({ ...t, feedback: parseJson(t.feedback, null) })) };
}

/** Public view: in "real" mode, feedback stays hidden until the end. */
export function interviewView(s) {
  const hide = s.mode === 'real' && s.status !== 'finished';
  const nextIdx = s.turns.find((t) => !t.answer)?.idx ?? null;
  return {
    id: s.id, position: s.position, agency: s.agency, mode: s.mode, status: s.status, total: s.total_questions,
    overall_score: s.overall_score, report: s.report, next_idx: nextIdx, criteria: CRITERIA,
    turns: s.turns.filter((t) => t.answer || t.idx === nextIdx).map((t) => ({ idx: t.idx, focus: t.focus, question: t.question, answer: t.answer, feedback: hide ? null : t.feedback })),
  };
}

async function feedbackFor(s, turn, answer) {
  return chatJson({ purpose: 'interview_feedback', messages: interviewFeedbackMessages({ position: s.position, agency: s.agency, question: turn.question, focus: turn.focus, answer }), schema: Feedback, maxTokens: 1500 });
}

export async function answerInterview(s, idx, answer) {
  if (s.status !== 'active') throw Object.assign(new Error('การสัมภาษณ์นี้จบแล้ว'), { status: 409 });
  const turn = s.turns.find((t) => t.idx === idx);
  if (!turn) throw Object.assign(new Error('ไม่มีคำถามข้อนี้'), { status: 400 });
  if (turn.answer) throw Object.assign(new Error('ตอบข้อนี้ไปแล้ว'), { status: 409 });
  const feedback = s.mode === 'coach' ? await feedbackFor(s, turn, answer) : null;
  await db('interview_turns').where({ id: turn.id }).update({ answer: answer.slice(0, 4000), feedback: feedback ? JSON.stringify(feedback) : null });
  return feedback;
}

const avgScore = (f) => (f ? (f.scores.content + f.scores.structure + f.scores.relevance + f.scores.attitude) / 4 : null);

export async function finishInterview(s) {
  if (s.status === 'finished') return s;
  // "Real" mode scores everything at the end.
  for (const t of s.turns) {
    if (t.answer && !t.feedback) {
      t.feedback = await feedbackFor(s, t, t.answer);
      await db('interview_turns').where({ id: t.id }).update({ feedback: JSON.stringify(t.feedback) });
    }
  }
  const answered = s.turns.filter((t) => t.answer && t.feedback);
  const per = Object.fromEntries(Object.keys(CRITERIA).map((k) => [k, answered.length ? +(answered.reduce((n, t) => n + t.feedback.scores[k], 0) / answered.length).toFixed(2) : 0]));
  // Unanswered questions count as zero so skipping isn't rewarded.
  const overall = Math.round((s.turns.reduce((n, t) => n + (avgScore(t.feedback) || 0), 0) / (s.turns.length * 5)) * 100);
  let ai = { summary: '', top_strengths: [], top_improvements: [], practice_next: '' };
  if (answered.length) {
    try {
      ai = await chatJson({
        purpose: 'interview_report', maxTokens: 1500,
        messages: interviewReportMessages({ position: s.position, agency: s.agency, turns: s.turns.map((t) => ({ idx: t.idx, focus: t.focus, question: t.question, answer: t.answer, scores: t.feedback?.scores })) }),
        schema: z.object({ summary: z.string().default(''), top_strengths: z.array(z.string()).default([]), top_improvements: z.array(z.string()).default([]), practice_next: z.string().default('') }),
      });
    } catch (e) { ai.summary = `สรุปอัตโนมัติไม่สำเร็จ (${e.message})`; }
  }
  const weakest = answered.slice().sort((a, b) => avgScore(a.feedback) - avgScore(b.feedback))[0];
  const report = { ...ai, per_criterion: per, answered: answered.length, weakest_idx: weakest?.idx ?? null };
  await db('interview_sessions').where({ id: s.id }).update({ status: 'finished', overall_score: overall, report: JSON.stringify(report), finished_at: now() });
  const badges = await awardBadge(s.user_id, 'interview_first');
  if (overall >= 80) badges.push(...(await awardBadge(s.user_id, 'interview_star')));
  return { ...(await loadInterview(s.id, s.user_id)), badges };
}
