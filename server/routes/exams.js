import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db.js';
import { ah, ok, HttpError } from '../middleware/http.js';
import { requireUser } from '../middleware/auth.js';
import { answerQuestion, attemptView, createAttempt, dueReviewIds, loadAttempt, MOCK_BLUEPRINT, PASS_PERCENT, submitAttempt, userCategoryStats } from '../services/exams.js';
import { serializeQuestion } from '../services/questions.js';
import { withQuota } from '../services/plans.js';
import { cached, chat } from '../ai/minimax.js';
import { PROMPT_VERSION, explainMessages } from '../ai/prompts.js';
import { SUBJECTS } from '../../db/seeds/exam-categories.js';
import { sha256 } from '../lib/util.js';

const r = Router();

/** Public: categories with approved question counts. */
r.get('/categories', ah(async (_req, res) => {
  const cats = await db('exam_categories as c').leftJoin('questions as q', function join() { this.on('q.category_id', 'c.id').andOn('q.status', db.raw('?', ['approved'])); })
    .select('c.id', 'c.slug', 'c.subject', 'c.name_th', 'c.icon', 'c.description', 'c.sort').count({ n: 'q.id' })
    .groupBy('c.id', 'c.slug', 'c.subject', 'c.name_th', 'c.icon', 'c.description', 'c.sort').orderBy('c.sort');
  ok(res, { subjects: SUBJECTS, categories: cats.map((c) => ({ ...c, question_count: Number(c.n), n: undefined })), mock: MOCK_BLUEPRINT, pass_percent: PASS_PERCENT });
}));

r.use(requireUser);

r.get('/overview', ah(async (req, res) => {
  const uid = req.user.id;
  const [stats, due, recent, totals] = await Promise.all([
    userCategoryStats(uid),
    dueReviewIds(uid, 200),
    db('exam_attempts').where({ user_id: uid }).orderBy('id', 'desc').limit(8).select('id', 'mode', 'title', 'score', 'total', 'started_at', 'submitted_at'),
    db('attempt_answers as a').join('exam_attempts as e', 'e.id', 'a.attempt_id').where('e.user_id', uid).whereNotNull('a.chosen_index')
      .select(db.raw('COUNT(*) as answered'), db.raw('SUM(CASE WHEN a.is_correct THEN 1 ELSE 0 END) as correct')).first(),
  ]);
  ok(res, { stats, review_due: due.length, recent, answered: Number(totals?.answered || 0), correct: Number(totals?.correct || 0) });
}));

const NewAttempt = z.object({
  mode: z.enum(['practice', 'category', 'mock', 'review']),
  category_id: z.coerce.number().int().positive().optional().nullable(),
  count: z.coerce.number().int().min(5).max(50).default(10),
});

r.post('/attempts', ah(async (req, res) => {
  const body = NewAttempt.parse(req.body);
  const run = () => createAttempt({ userId: req.user.id, mode: body.mode, categoryId: body.category_id || null, count: body.count });
  // Timed formats are the premium part of the free tier; practice and review stay unlimited.
  const created = body.mode === 'mock' ? await withQuota(req.user.id, 'mock_exam', run)
    : body.mode === 'category' ? await withQuota(req.user.id, 'category_quiz', run)
      : await run();
  ok(res, created, 201);
}));

r.get('/attempts/:id', ah(async (req, res) => ok(res, await attemptView(await loadAttempt(req.params.id, req.user.id)))));

r.put('/attempts/:id/answers/:qid', ah(async (req, res) => {
  const body = z.object({
    choice: z.number().int().min(0).max(3).nullable().optional(),
    time_ms: z.number().int().min(0).optional(),
    flagged: z.boolean().optional(),
  }).parse(req.body);
  const a = await loadAttempt(req.params.id, req.user.id);
  ok(res, await answerQuestion(a, { questionId: req.params.qid, shownIndex: body.choice ?? null, timeMs: body.time_ms, flagged: body.flagged }));
}));

r.post('/attempts/:id/submit', ah(async (req, res) => ok(res, await submitAttempt(await loadAttempt(req.params.id, req.user.id)))));

/** AI re-explanation of a question the user has already answered. */
r.post('/questions/:id/explain', ah(async (req, res) => {
  const { style } = z.object({ style: z.enum(['simple', 'detailed']).default('simple') }).parse(req.body || {});
  const qid = Number(req.params.id);
  const answered = await db('attempt_answers as a').join('exam_attempts as e', 'e.id', 'a.attempt_id')
    .where({ 'e.user_id': req.user.id, 'a.question_id': qid }).whereNotNull('a.chosen_index').first('a.question_id');
  if (!answered) throw new HttpError(403, 'ตอบข้อนี้ก่อนนะ แล้วค่อยดูคำอธิบาย', 'not_answered');
  const row = await db('questions').where({ id: qid, status: 'approved' }).first();
  if (!row) throw new HttpError(404, 'ไม่พบข้อสอบ');
  const question = serializeQuestion(row, { withAnswer: true });
  // Cached per question+style, so the quota is only spent when the AI actually runs.
  const key = [PROMPT_VERSION, qid, style, row.explanation];
  const hit = await db('ai_cache').where({ cache_key: sha256(`explain:${JSON.stringify(key)}`) }).first();
  const run = () => cached('explain', key, async () => (await chat({ purpose: 'explain', messages: explainMessages({ question, style }), maxTokens: 1500 })).content);
  const text = hit ? JSON.parse(hit.value) : await withQuota(req.user.id, 'explain', run);
  ok(res, { explanation: text });
}));

export default r;
