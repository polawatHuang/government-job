import { Router } from 'express';
import { z } from 'zod';
import { db, now } from '../db.js';
import { ah, ok, HttpError } from '../middleware/http.js';
import { requireAdmin, requireUser } from '../middleware/auth.js';
import { enqueuePosting, processPosting, serializePosting, ExtractionSchema, applyExtraction } from '../services/postings.js';
import { scrapeSource } from '../services/scraper.js';
import { aiEnabled } from '../ai/minimax.js';
import { parseJson, todayBangkok } from '../lib/util.js';
import { generateQuestions, insertManualQuestion, QuestionInput, questionHash, verifyQuestion } from '../services/questions.js';
import { grantSubscription, purchasablePlans } from '../services/plans.js';
import { paymentView } from '../services/billing.js';

const r = Router();
r.use(requireUser, requireAdmin);

const audit = (req, action, target, meta) =>
  db('audit_log').insert({ user_id: req.user.id, action, target, meta: meta ? JSON.stringify(meta) : null });

r.get('/overview', ah(async (_req, res) => {
  const since = new Date(`${todayBangkok()}T00:00:00+07:00`).toISOString().slice(0, 19).replace('T', ' ');
  const counts = Object.fromEntries((await db('job_postings').select('status').count({ n: 'id' }).groupBy('status')).map((r) => [r.status, Number(r.n)]));
  const usage = await db('ai_usage_log').where('created_at', '>=', since)
    .select(db.raw('COUNT(*) as calls'), db.raw('SUM(total_tokens) as tokens'), db.raw('SUM(CASE WHEN ok THEN 0 ELSE 1 END) as errors')).first();
  const byPurpose = await db('ai_usage_log').where('created_at', '>=', since).select('purpose').sum({ tokens: 'total_tokens' }).count({ calls: 'id' }).groupBy('purpose');
  const runs = await db('cron_runs').orderBy('id', 'desc').limit(15);
  ok(res, { counts, ai_enabled: aiEnabled(), usage_today: usage, usage_by_purpose: byPurpose, cron_runs: runs });
}));

r.get('/postings', ah(async (req, res) => {
  const status = z.enum(['pending', 'needs_review', 'published', 'rejected', 'error', 'all']).default('needs_review').parse(req.query.status);
  const q = db('job_postings as j').leftJoin('sources as s', 's.id', 'j.source_id').orderBy('j.id', 'desc').limit(100)
    .select('j.id', 'j.slug', 'j.title', 'j.agency', 'j.status', 'j.error', 'j.ai_confidence', 'j.apply_end', 'j.source_url', 'j.pdf_url', 'j.created_at', 's.name as source_name');
  if (status !== 'all') q.where('j.status', status);
  ok(res, await q);
}));

r.get('/postings/:id', ah(async (req, res) => {
  const row = await db('job_postings').where({ id: Number(req.params.id) }).first();
  if (!row) throw new HttpError(404, 'ไม่พบประกาศ');
  const raw = await db('job_posting_raw').where({ posting_id: row.id }).first();
  ok(res, { ...serializePosting(row, { full: true }), status: row.status, error: row.error, raw_text: raw?.text?.slice(0, 20000) || '' });
}));

/** Add a notice by URL (HTML page or PDF) and process it right away. */
r.post('/postings', ah(async (req, res) => {
  const { url, title } = z.object({ url: z.string().url().max(500), title: z.string().max(300).optional() }).parse(req.body);
  const source = await db('sources').where({ type: 'manual' }).first();
  const { id, created } = await enqueuePosting({ sourceId: source?.id ?? null, url, title });
  await audit(req, 'posting_add', `posting:${id}`, { url });
  let result = { id, status: 'pending', created };
  if (aiEnabled()) {
    try { result = { ...(await processPosting(id)), created }; } catch (e) { result = { id, status: 'error', created, error: e.message }; }
  }
  ok(res, result, 201);
}));

/** Admin edits fields (same shape as AI output) and/or sets status. */
r.put('/postings/:id', ah(async (req, res) => {
  const id = Number(req.params.id);
  const { status, fields } = z.object({
    status: z.enum(['needs_review', 'published', 'rejected']).optional(),
    fields: z.record(z.string(), z.any()).optional(),
  }).parse(req.body);
  if (fields) {
    const data = ExtractionSchema.parse({ is_job_posting: true, confidence: 1, summary: '', ...fields });
    await applyExtraction(id, data);
  }
  if (status) await db('job_postings').where({ id }).update({ status, updated_at: now(), ...(status === 'published' ? { published_at: now(), error: null } : {}) });
  await audit(req, 'posting_update', `posting:${id}`, { status, fields: fields ? Object.keys(fields) : undefined });
  ok(res, serializePosting(await db('job_postings').where({ id }).first(), { full: true }));
}));

r.post('/postings/:id/reprocess', ah(async (req, res) => {
  const id = Number(req.params.id);
  if (req.body?.refetch) await db('job_posting_raw').where({ posting_id: id }).del();
  await db('job_postings').where({ id }).update({ status: 'pending', error: null });
  await audit(req, 'posting_reprocess', `posting:${id}`);
  ok(res, await processPosting(id));
}));

// --- sources ---
const Source = z.object({
  name: z.string().trim().min(1).max(191),
  type: z.enum(['html', 'rss']),
  url: z.string().url().max(500),
  config: z.record(z.string(), z.any()).default({}),
  enabled: z.boolean().default(true),
});

r.get('/sources', ah(async (_req, res) => ok(res, await db('sources').orderBy('id'))));

r.post('/sources', ah(async (req, res) => {
  const s = Source.parse(req.body);
  const [id] = await db('sources').insert({ ...s, config: JSON.stringify(s.config) });
  await audit(req, 'source_add', `source:${id}`, { url: s.url });
  ok(res, { id: typeof id === 'object' ? id.id : id }, 201);
}));

r.put('/sources/:id', ah(async (req, res) => {
  const s = Source.partial().parse(req.body);
  await db('sources').where({ id: Number(req.params.id) }).update({ ...s, ...(s.config ? { config: JSON.stringify(s.config) } : {}) });
  await audit(req, 'source_update', `source:${req.params.id}`);
  ok(res, true);
}));

r.delete('/sources/:id', ah(async (req, res) => {
  await db('sources').where({ id: Number(req.params.id) }).whereNot({ type: 'manual' }).del();
  await audit(req, 'source_delete', `source:${req.params.id}`);
  ok(res, true);
}));

/** Run discovery for one source now (no AI processing; the cron does that). */
r.post('/sources/:id/run', ah(async (req, res) => {
  const s = await db('sources').where({ id: Number(req.params.id) }).first();
  if (!s) throw new HttpError(404, 'ไม่พบแหล่งข้อมูล');
  try { ok(res, await scrapeSource(s)); }
  catch (e) {
    await db('sources').where({ id: s.id }).update({ last_run_at: now(), last_status: `error: ${String(e.message).slice(0, 400)}` });
    throw new HttpError(502, `ดึงข้อมูลไม่สำเร็จ: ${e.message}`, 'scrape_failed');
  }
}));

// --- question bank ---
r.get('/questions', ah(async (req, res) => {
  const status = z.enum(['needs_review', 'approved', 'rejected', 'all']).default('needs_review').parse(req.query.status);
  const q = db('questions as q').join('exam_categories as c', 'c.id', 'q.category_id').orderBy('q.id', 'desc').limit(200)
    .select('q.*', 'c.name_th as category_name');
  if (status !== 'all') q.where('q.status', status);
  if (req.query.category_id) q.where('q.category_id', Number(req.query.category_id));
  const counts = Object.fromEntries((await db('questions').select('status').count({ n: 'id' }).groupBy('status')).map((x) => [x.status, Number(x.n)]));
  ok(res, { counts, items: (await q).map((x) => ({ ...x, choices: parseJson(x.choices, []) })) });
}));

r.post('/questions/generate', ah(async (req, res) => {
  if (!aiEnabled()) throw new HttpError(503, 'ยังไม่ได้ตั้งค่า MINIMAX_API_KEY', 'ai_disabled');
  const body = z.object({
    category_id: z.coerce.number().int().positive(),
    difficulty: z.coerce.number().int().min(1).max(3).default(2),
    count: z.coerce.number().int().min(1).max(10).default(5),
  }).parse(req.body);
  const result = await generateQuestions({ categoryId: body.category_id, difficulty: body.difficulty, count: body.count, userId: req.user.id });
  await audit(req, 'questions_generate', `category:${body.category_id}`, result);
  ok(res, result, 201);
}));

const ManualQuestion = z.object({
  category_id: z.coerce.number().int().positive(),
  source_type: z.enum(['manual', 'public']).default('manual'),
  source_note: z.string().trim().max(500).optional(),
  license: z.string().trim().max(191).optional(),
}).passthrough();

/** Add one question, or import many (`questions: [...]`). Public-source questions need a source and license. */
r.post('/questions', ah(async (req, res) => {
  const meta = ManualQuestion.parse(req.body);
  if (meta.source_type === 'public' && (!meta.source_note || !meta.license)) throw new HttpError(400, 'ข้อสอบจากแหล่งสาธารณะต้องระบุแหล่งที่มาและสิทธิ์การใช้งาน');
  const list = Array.isArray(req.body.questions) ? req.body.questions.slice(0, 200) : [req.body];
  const out = { created: 0, duplicates: 0, invalid: [] };
  for (const [i, item] of list.entries()) {
    try {
      const r2 = await insertManualQuestion(item, { categoryId: meta.category_id, sourceType: meta.source_type, sourceNote: meta.source_note, license: meta.license, userId: req.user.id });
      if (r2.duplicate) out.duplicates++; else out.created++;
    } catch (e) { out.invalid.push({ index: i, error: e.issues?.[0]?.message || e.message }); }
  }
  await audit(req, 'questions_add', `category:${meta.category_id}`, { created: out.created });
  ok(res, out, 201);
}));

r.put('/questions/:id', ah(async (req, res) => {
  const id = Number(req.params.id);
  const body = z.object({
    status: z.enum(['needs_review', 'approved', 'rejected']).optional(),
    category_id: z.coerce.number().int().positive().optional(),
    question: QuestionInput.partial().optional(),
  }).parse(req.body);
  const current = await db('questions').where({ id }).first();
  if (!current) throw new HttpError(404, 'ไม่พบข้อสอบ');
  const update = {};
  if (body.question) {
    const merged = QuestionInput.parse({
      stem: current.stem, choices: parseJson(current.choices, []), answer_index: current.answer_index,
      explanation: current.explanation, difficulty: current.difficulty, ...body.question,
    });
    Object.assign(update, { ...merged, choices: JSON.stringify(merged.choices), content_hash: questionHash(merged.stem, merged.choices) });
    if (merged.stem !== current.stem || merged.answer_index !== current.answer_index || update.choices !== current.choices) Object.assign(update, { ai_verified: null, verify_note: 'แก้ไขโดยผู้ดูแล' });
  }
  if (body.category_id) update.category_id = body.category_id;
  if (body.status) Object.assign(update, { status: body.status, approved_at: body.status === 'approved' ? now() : null });
  if (Object.keys(update).length) await db('questions').where({ id }).update(update);
  await audit(req, 'question_update', `question:${id}`, { status: body.status, edited: Boolean(body.question) });
  ok(res, true);
}));

r.post('/questions/bulk', ah(async (req, res) => {
  const { ids, status } = z.object({ ids: z.array(z.number().int()).min(1).max(200), status: z.enum(['approved', 'rejected']) }).parse(req.body);
  const n = await db('questions').whereIn('id', ids).update({ status, approved_at: status === 'approved' ? now() : null });
  await audit(req, 'questions_bulk', status, { count: n });
  ok(res, { updated: n });
}));

r.post('/questions/:id/verify', ah(async (req, res) => {
  const q = await db('questions').where({ id: Number(req.params.id) }).first();
  if (!q) throw new HttpError(404, 'ไม่พบข้อสอบ');
  const v = await verifyQuestion({ stem: q.stem, choices: parseJson(q.choices, []), answer_index: q.answer_index });
  await db('questions').where({ id: q.id }).update({ ai_verified: v.match, verify_note: v.note });
  ok(res, v);
}));

// --- payments & subscriptions ---
r.get('/payments', ah(async (req, res) => {
  const rows = await db('payments as p').join('users as u', 'u.id', 'p.user_id').orderBy('p.id', 'desc').limit(100)
    .select('p.*', 'u.email', 'u.display_name');
  const revenue = await db('payments').where({ status: 'paid' }).sum({ total: 'amount' }).count({ n: 'id' }).first();
  const activeSubs = await db('subscriptions').where('expires_at', '>', now()).countDistinct({ n: 'user_id' }).first();
  ok(res, {
    revenue: Number(revenue?.total || 0), paid_count: Number(revenue?.n || 0), active_subscribers: Number(activeSubs?.n || 0),
    items: rows.map((p) => ({ ...paymentView(p), email: p.email, display_name: p.display_name, trans_ref: p.trans_ref, result_code: p.result_code, attempts: p.attempts, promptpay: undefined })),
  });
}));

/** Manually grant Pro (e.g. a support case where the slip was valid but verification failed). */
r.post('/subscriptions', ah(async (req, res) => {
  const body = z.object({ email: z.string().email(), plan: z.string(), days: z.coerce.number().int().min(1).max(400).optional(), note: z.string().max(300).optional() }).parse(req.body);
  const user = await db('users').where({ email: body.email.toLowerCase() }).first();
  if (!user) throw new HttpError(404, 'ไม่พบผู้ใช้');
  const plan = purchasablePlans()[body.plan];
  if (!plan) throw new HttpError(400, 'ไม่พบแพ็กเกจ');
  const result = await grantSubscription({ userId: user.id, plan: body.plan, days: body.days || plan.days, grantedBy: 'admin' });
  await audit(req, 'subscription_grant', `user:${user.id}`, { plan: body.plan, days: body.days || plan.days, note: body.note });
  ok(res, result, 201);
}));

export default r;
