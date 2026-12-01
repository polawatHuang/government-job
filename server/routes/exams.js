import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db.js';
import { ah, ok, HttpError } from '../middleware/http.js';
import { requireUser } from '../middleware/auth.js';
import { answerQuestion, attemptView, createAttempt, dueReviewIds, FULL_PAPER, loadAttempt, MOCK_BLUEPRINT, PASS_PERCENT, shuffle, submitAttempt, updateStats, userCategoryStats, yearSets } from '../services/exams.js';
import { recordEvent } from '../services/gamification.js';
import { generateKhor, khorCategory, khorStatus, reportQuestion } from '../services/khor.js';
import { aiEnabled } from '../ai/minimax.js';
import { todayBangkok } from '../lib/util.js';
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
    .whereNot('c.subject', 'khor')
    .groupBy('c.id', 'c.slug', 'c.subject', 'c.name_th', 'c.icon', 'c.description', 'c.sort').orderBy('c.sort');
  ok(res, { subjects: SUBJECTS, categories: cats.map((c) => ({ ...c, question_count: Number(c.n), n: undefined })), mock: MOCK_BLUEPRINT, pass_percent: PASS_PERCENT });
}));

/** Public: how many ภาค ข. questions exist for a posting. */
r.get('/khor/:postingId', ah(async (req, res) => {
  const p = await db('job_postings').where({ id: Number(req.params.postingId), status: 'published' }).first();
  if (!p) throw new HttpError(404, 'ไม่พบประกาศ', 'not_found');
  ok(res, { ...(await khorStatus(p)), ai_enabled: aiEnabled(), position: p.position || p.title });
}));

// Public: exams by year and study notes can be browsed before signing in.
// ---- exams by year ----
r.get('/years', ah(async (_req, res) => ok(res, { sets: await yearSets(), full_paper: FULL_PAPER })));

// ---- study notes (our own summaries per topic) ----
r.get('/notes', ah(async (_req, res) => {
  ok(res, await db('study_notes').where({ status: 'published' }).orderBy('sort').orderBy('id').select('slug', 'category_slug', 'subject', 'title', 'summary', 'updated_at'));
}));
r.get('/notes/:slug', ah(async (req, res) => {
  const note = await db('study_notes').where({ slug: String(req.params.slug).slice(0, 80), status: 'published' }).first('slug', 'category_slug', 'subject', 'title', 'summary', 'body', 'updated_at');
  if (!note) throw new HttpError(404, 'ไม่พบสรุปเนื้อหานี้');
  ok(res, note);
}));

r.use(requireUser);

/** Generate the next batch of ภาค ข. questions for a posting (shared by everyone afterwards). */
r.post('/khor/:postingId/generate', ah(async (req, res) => {
  const p = await db('job_postings').where({ id: Number(req.params.postingId), status: 'published' }).first();
  if (!p) throw new HttpError(404, 'ไม่พบประกาศ', 'not_found');
  const st = await khorStatus(p);
  if (!st.can_generate) return ok(res, { ...st, created: 0, full: true });
  const out = await withQuota(req.user.id, 'khor_generate', () => generateKhor(p));
  ok(res, { ...(await khorStatus(p)), ...out }, 201);
}));

r.post('/questions/:id/report', ah(async (req, res) => {
  const { reason } = z.object({ reason: z.string().trim().min(3).max(300) }).parse(req.body);
  const r2 = await reportQuestion(Number(req.params.id), req.user.id, reason);
  if (!r2) throw new HttpError(404, 'ไม่พบข้อสอบ');
  ok(res, r2, 201);
}));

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
  mode: z.enum(['practice', 'category', 'mock', 'review', 'khor', 'year']),
  year: z.coerce.number().int().min(2500).max(2700).optional().nullable(),
  round: z.string().trim().max(40).optional().nullable(),
  category_id: z.coerce.number().int().positive().optional().nullable(),
  posting_id: z.coerce.number().int().positive().optional().nullable(),
  count: z.coerce.number().int().min(5).max(50).default(10),
});

r.post('/attempts', ah(async (req, res) => {
  const body = NewAttempt.parse(req.body);
  if (body.mode === 'khor') {
    const p = body.posting_id && await db('job_postings').where({ id: body.posting_id, status: 'published' }).first();
    const cat = p && await khorCategory(p);
    if (!cat) throw new HttpError(404, 'ยังไม่มีแนวข้อสอบภาค ข. ของประกาศนี้', 'no_questions');
    body.category_id = cat.id;
  }
  if (body.mode === 'year' && !body.year) throw new HttpError(400, 'เลือกปีของข้อสอบ');
  const run = () => createAttempt({ userId: req.user.id, mode: body.mode, categoryId: body.category_id || null, count: body.count, year: body.year || null, round: body.round || null });
  // Timed formats are the premium part of the free tier; practice and review stay unlimited.
  const created = ['mock', 'year'].includes(body.mode) ? await withQuota(req.user.id, 'mock_exam', run)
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
  const row = await db('questions').where({ id: qid }).whereIn('status', ['approved', 'ai_verified']).first();
  if (!row) throw new HttpError(404, 'ไม่พบข้อสอบ');
  const question = serializeQuestion(row, { withAnswer: true });
  // Cached per question+style, so the quota is only spent when the AI actually runs.
  const key = [PROMPT_VERSION, qid, style, row.explanation];
  const hit = await db('ai_cache').where({ cache_key: sha256(`explain:${JSON.stringify(key)}`) }).first();
  const run = () => cached('explain', key, async () => (await chat({ purpose: 'explain', messages: explainMessages({ question, style }), maxTokens: 1500 })).content);
  const text = hit ? JSON.parse(hit.value) : await withQuota(req.user.id, 'explain', run);
  ok(res, { explanation: text });
}));

/**
 * Offline practice pack: due-for-review first, then unseen questions, with keys and explanations
 * (it's self-study, graded on the device). XP for synced offline answers is capped and flat.
 */
const OFFLINE_PACK_SIZE = 30;
const OFFLINE_DAILY_SYNC = 50;
r.get('/offline-pack', ah(async (req, res) => {
  const due = await dueReviewIds(req.user.id, OFFLINE_PACK_SIZE);
  const seen = new Set((await db('user_question_stats').where({ user_id: req.user.id }).select('question_id')).map((x) => x.question_id));
  const unseen = shuffle((await db('questions as q').join('exam_categories as c', 'c.id', 'q.category_id').where('q.status', 'approved').whereNot('c.subject', 'khor').select('q.id')).map((x) => x.id).filter((id) => !seen.has(id) && !due.includes(id)));
  const ids = [...due, ...unseen].slice(0, OFFLINE_PACK_SIZE);
  if (ids.length < OFFLINE_PACK_SIZE) ids.push(...shuffle([...seen].filter((id) => !ids.includes(id))).slice(0, OFFLINE_PACK_SIZE - ids.length));
  const rows = ids.length ? await db('questions as q').join('exam_categories as c', 'c.id', 'q.category_id').whereIn('q.id', ids).where('q.status', 'approved').select('q.*', 'c.name_th as category_name') : [];
  ok(res, { fetched_at: new Date().toISOString(), questions: rows.map((q) => ({ ...serializeQuestion(q, { withAnswer: true }), category_name: q.category_name })) });
}));

r.post('/offline-sync', ah(async (req, res) => {
  const { answers } = z.object({ answers: z.array(z.object({ qid: z.number().int().positive(), choice: z.number().int().min(0).max(3) })).max(200) }).parse(req.body);
  const day = todayBangkok();
  const row = await db('usage_counters').where({ user_id: req.user.id, feature: 'offline_sync', day }).first();
  const room = Math.max(0, OFFLINE_DAILY_SYNC - (row?.count || 0));
  let synced = 0;
  let xp = 0;
  for (const a of answers.slice(0, room)) {
    const q = await db('questions').where({ id: a.qid, status: 'approved' }).first('id', 'answer_index', 'category_id');
    if (!q) continue;
    const correct = a.choice === q.answer_index;
    await updateStats(req.user.id, q.id, correct);
    // Flat XP: the device knew the answer key, so correctness earns no bonus here.
    const g = await recordEvent(req.user.id, 'answer', { correct: false, category_id: q.category_id, mode: 'offline', ref: `offline:${q.id}` });
    xp += g.xp;
    synced++;
  }
  if (synced) {
    if (row) await db('usage_counters').where({ user_id: req.user.id, feature: 'offline_sync', day }).increment('count', synced);
    else await db('usage_counters').insert({ user_id: req.user.id, feature: 'offline_sync', day, count: synced });
  }
  ok(res, { synced, skipped: answers.length - synced, xp });
}));

export default r;
