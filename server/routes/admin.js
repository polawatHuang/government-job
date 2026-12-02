import { Router } from 'express';
import { z } from 'zod';
import { db, now } from '../db.js';
import { ah, ok, HttpError } from '../middleware/http.js';
import { requireAdmin, requireUser } from '../middleware/auth.js';
import { enqueuePosting, processPosting, serializePosting, ExtractionSchema, applyExtraction } from '../services/postings.js';
import { scrapeSource } from '../services/scraper.js';
import { harvestStatus, pendingCount, startHarvest, stopHarvest } from '../services/harvest.js';
import { qbankStatus, startQbank, stopQbank } from '../services/qbank.js';
import { aiEnabled } from '../ai/minimax.js';
import { parseJson, todayBangkok } from '../lib/util.js';
import { generateQuestions, insertManualQuestion, QuestionInput, questionHash, verifyQuestion } from '../services/questions.js';
import { grantSubscription, purchasablePlans } from '../services/plans.js';
import { billingEnabled, paymentView } from '../services/billing.js';
import { harvestLast, todoCounts } from '../services/admin-overview.js';
import { onStatusChange, serializeStory } from '../services/stories.js';
import { deleteImage, readImage } from '../services/media.js';
import { notify } from '../services/notify.js';
import { describeSettings, saveSettings } from '../services/settings.js';
import { smtp } from '../services/mailer.js';
import * as webpush from 'web-push';
import { chat, chatJson as chatJsonAi } from '../ai/minimax.js';
import { legalDraftMessages } from '../ai/prompts.js';
import { chatThread, deleteChat, listChats, mediaMessage, sendAsAdmin, updateChat } from '../services/line-inbox.js';
import { getContent, lineEnabled } from '../services/line-api.js';
import { adminListNews, createNews, updateNews } from '../services/news.js';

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
  const [todo, harvest] = await Promise.all([todoCounts(), harvestLast()]);
  ok(res, { counts, ai_enabled: aiEnabled(), usage_today: usage, usage_by_purpose: byPurpose, cron_runs: runs, line: { unread: todo.line_unread, handoff: todo.line_handoff },
    todo, harvest_last: harvest, billing_enabled: billingEnabled() });
}));

// ---------------- ข่าวสาร ----------------
r.get('/news', ah(async (_req, res) => ok(res, await adminListNews())));
r.post('/news', ah(async (req, res) => { const p = await createNews(req.body, req.user.id); await audit(req, 'news_create', `news:${p.slug}`); ok(res, p, 201); }));
r.put('/news/:id', ah(async (req, res) => { const p = await updateNews(Number(req.params.id), req.body); await audit(req, 'news_update', `news:${p.slug}`); ok(res, p); }));
r.delete('/news/:id', ah(async (req, res) => {
  const n = await db('news_posts').where({ id: Number(req.params.id) }).del();
  if (!n) throw new HttpError(404, 'ไม่พบข่าวนี้');
  await audit(req, 'news_delete', `news:${req.params.id}`);
  ok(res, true);
}));

// ---------------- LINE inbox (รวมแชต LINE) ----------------
const LineId = z.string().regex(/^U[\w-]{1,63}$/); // LINE user ids look like U + 32 hex
r.get('/line/chats', ah(async (req, res) => {
  const filter = ['all', 'unread', 'handoff', 'paused', 'open'].includes(req.query.filter) ? req.query.filter : 'all';
  ok(res, { ...(await listChats({ filter, q: req.query.q || '' })), line_enabled: lineEnabled(), ai_enabled: aiEnabled() && process.env.LINE_AI_REPLY !== 'off' });
}));
r.get('/line/chats/:id', ah(async (req, res) => {
  const id = LineId.parse(req.params.id);
  ok(res, await chatThread(id, { before: req.query.before ? Number(req.query.before) : null, after: req.query.after ? Number(req.query.after) : null }));
}));
r.post('/line/chats/:id/messages', ah(async (req, res) => {
  const id = LineId.parse(req.params.id);
  const { text } = z.object({ text: z.string().trim().min(1).max(2000) }).parse(req.body);
  const sent = await sendAsAdmin(id, text, req.user);
  await audit(req, 'line_reply', `line:${id}`, { via: sent.via });
  ok(res, sent, 201);
}));
r.put('/line/chats/:id', ah(async (req, res) => {
  const id = LineId.parse(req.params.id);
  const body = z.object({ ai: z.boolean().optional(), done: z.boolean().optional() }).parse(req.body);
  await updateChat(id, body);
  ok(res, (await chatThread(id, { limit: 1, markRead: false })).contact);
}));
r.delete('/line/chats/:id', ah(async (req, res) => {
  const id = LineId.parse(req.params.id);
  const r2 = await deleteChat(id);
  await audit(req, 'line_chat_deleted', `line:${id}`, r2);
  ok(res, r2);
}));
// Images/files a user sent: streamed from LINE (which keeps them only for a while).
r.get('/line/chats/:id/media/:mid', ah(async (req, res) => {
  const id = LineId.parse(req.params.id);
  const mid = z.string().regex(/^\d{1,32}$/).parse(req.params.mid);
  if (!(await mediaMessage(id, mid))) throw new HttpError(404, 'ไม่พบไฟล์');
  const upstream = await getContent(mid).catch(() => null);
  if (!upstream?.ok) throw new HttpError(upstream?.status === 404 ? 410 : 409, upstream ? 'LINE ไม่เก็บไฟล์นี้แล้ว' : 'เชื่อมต่อ LINE ไม่ได้');
  const type = upstream.headers.get('content-type') || 'application/octet-stream';
  res.set({ 'Content-Type': type, 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': type.startsWith('image/') ? 'inline' : 'attachment' });
  res.send(Buffer.from(await upstream.arrayBuffer()));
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
  type: z.enum(['html', 'rss', 'auto']),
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

/** One-click nationwide harvest: starts in the background, poll GET for progress. */
r.post('/harvest', ah(async (req, res) => {
  try {
    const run = await startHarvest(req.user.id, { mode: req.body?.mode === 'ai' ? 'ai' : 'full' });
    await audit(req, 'harvest_start', `run:${run.id}`);
    ok(res, run, 202);
  } catch (e) { throw new HttpError(e.status || 500, e.message, 'harvest_busy'); }
}));
r.get('/harvest', ah(async (_req, res) => { const run = await harvestStatus(); ok(res, run && { ...run, waiting: await pendingCount() }); }));
r.post('/harvest/stop', ah(async (req, res) => { const run = await stopHarvest(req.user.id); await audit(req, 'harvest_stop', `run:${run?.id}`); ok(res, run); }));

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

/** One click: fill every category with AI-written, AI-checked questions (background, poll GET). */
r.post('/questions/bank', ah(async (req, res) => {
  const body = z.object({ target: z.coerce.number().int().min(5).max(100).default(20), auto_approve: z.boolean().default(true) }).parse(req.body || {});
  try {
    const run = await startQbank(req.user.id, { target: body.target, autoApprove: body.auto_approve });
    await audit(req, 'qbank_start', `run:${run.id}`, { target: body.target, auto_approve: body.auto_approve });
    ok(res, run, 202);
  } catch (e) { throw new HttpError(e.status || 500, e.message, 'qbank_failed'); }
}));
r.get('/questions/bank', ah(async (_req, res) => ok(res, await qbankStatus())));
r.post('/questions/bank/stop', ah(async (req, res) => ok(res, await stopQbank(req.user.id))));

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
  exam_year: z.coerce.number().int().min(2500).max(2700).optional().nullable(), // พ.ศ. of a real ก.พ. paper
  exam_round: z.string().trim().max(40).optional().nullable(),
  source_type: z.enum(['manual', 'public']).default('manual'),
  source_note: z.string().trim().max(500).optional(),
  license: z.string().trim().max(191).optional(),
}).passthrough();

/** Add one question, or import many (`questions: [...]`). Public-source questions need a source and license. */
r.post('/questions', ah(async (req, res) => {
  const meta = ManualQuestion.parse(req.body);
  if (meta.source_type === 'public' && (!meta.source_note || !meta.license)) throw new HttpError(400, 'ข้อสอบจากแหล่งสาธารณะต้องระบุแหล่งที่มาและสิทธิ์การใช้งาน');
  // A year's paper is someone else's work: always record where it came from and the permission to use it.
  if (meta.exam_year && (!meta.source_note || !meta.license)) throw new HttpError(400, 'ข้อสอบตามปีต้องระบุแหล่งที่มาและสิทธิ์การใช้งาน');
  const list = Array.isArray(req.body.questions) ? req.body.questions.slice(0, 200) : [req.body];
  const cats = new Map((await db('exam_categories').whereNot('subject', 'khor').select('id', 'slug')).map((c) => [c.slug, c.id]));
  const out = { created: 0, duplicates: 0, invalid: [] };
  for (const [i, item] of list.entries()) {
    try {
      // A paper spans many topics: each item may name its own category ("category": "number-series").
      const categoryId = item.category ? cats.get(String(item.category)) : meta.category_id;
      if (!categoryId) throw new Error(`ไม่รู้จักหมวด ${item.category}`);
      const examOrder = item.exam_order != null && Number.isInteger(Number(item.exam_order)) ? Number(item.exam_order) : null;
      const r2 = await insertManualQuestion(item, { categoryId, sourceType: meta.source_type, sourceNote: meta.source_note, license: meta.license, userId: req.user.id, examYear: meta.exam_year || null, examRound: meta.exam_round || null, examOrder });
      if (r2.duplicate) out.duplicates++; else out.created++;
    } catch (e) { out.invalid.push({ index: i, error: e.issues?.[0]?.message || e.message }); }
  }
  await audit(req, 'questions_add', `category:${meta.category_id}`, { created: out.created, exam_year: meta.exam_year || undefined, exam_round: meta.exam_round || undefined });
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

// --- community moderation ---
r.get('/stories', ah(async (req, res) => {
  const tab = z.enum(['pending', 'published', 'rejected', 'hidden', 'verify']).default('pending').parse(req.query.status);
  const q = db('stories as s').join('users as u', 'u.id', 's.user_id').orderBy('s.id', 'desc').limit(100).select('s.*', 'u.display_name', 'u.email');
  if (tab === 'verify') q.where('s.verified', 'pending'); else q.where('s.status', tab);
  const rows = await q;
  const imgs = rows.length ? await db('story_images').whereIn('story_id', rows.map((x) => x.id)).orderBy('sort') : [];
  const counts = Object.fromEntries((await db('stories').select('status').count({ n: 'id' }).groupBy('status')).map((x) => [x.status, Number(x.n)]));
  counts.verify = Number((await db('stories').where({ verified: 'pending' }).count({ n: 'id' }).first()).n);
  ok(res, {
    counts,
    items: rows.map((x) => ({
      ...serializeStory(x, imgs.filter((i) => i.story_id === x.id)), status: x.status, verification: x.verified, email: x.email,
      moderation_note: x.moderation_note, ai_flags: parseJson(x.ai_flags, []), has_proof: Boolean(x.proof_file),
    })),
  });
}));

r.put('/stories/:id', ah(async (req, res) => {
  const { status, note } = z.object({ status: z.enum(['published', 'rejected', 'hidden', 'pending']), note: z.string().max(500).optional() }).parse(req.body);
  const s = await db('stories').where({ id: Number(req.params.id) }).first();
  if (!s) throw new HttpError(404, 'ไม่พบเรื่องเล่า');
  await db('stories').where({ id: s.id }).update({ status, moderation_note: note ?? s.moderation_note, updated_at: now(), ...(status === 'published' && !s.published_at ? { published_at: now() } : {}) });
  if (status !== s.status) await onStatusChange(s.user_id, s.id, status, note);
  await audit(req, 'story_status', `story:${s.id}`, { status, note });
  ok(res, true);
}));

/** Proof images are private: only admins can view them, and they are deleted once reviewed. */
r.get('/stories/:id/proof', ah(async (req, res) => {
  const s = await db('stories').where({ id: Number(req.params.id) }).first('proof_file');
  const buf = s?.proof_file ? await readImage('proofs', s.proof_file) : null;
  if (!buf) throw new HttpError(404, 'ไม่มีหลักฐาน');
  res.set({ 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-store' }).send(buf);
}));

r.post('/stories/:id/verify', ah(async (req, res) => {
  const { verified } = z.object({ verified: z.boolean() }).parse(req.body);
  const s = await db('stories').where({ id: Number(req.params.id) }).first();
  if (!s) throw new HttpError(404, 'ไม่พบเรื่องเล่า');
  await deleteImage('proofs', s.proof_file);
  await db('stories').where({ id: s.id }).update({ verified: verified ? 'verified' : 'rejected', proof_file: null, updated_at: now() });
  if (verified) await notify(s.user_id, { type: 'community', title: '✅ ยืนยันแล้วว่าคุณสอบติด!', body: 'เรื่องเล่าของคุณได้ป้าย "ยืนยันแล้ว" ขอบคุณที่ช่วยให้ชุมชนน่าเชื่อถือ', url: `/story.html?id=${s.id}`, dedupe: `verified:${s.id}` });
  await audit(req, 'story_verify', `story:${s.id}`, { verified });
  ok(res, true);
}));

r.get('/reports', ah(async (req, res) => {
  const rows = await db('reports as r').join('users as u', 'u.id', 'r.user_id').whereNull('r.resolved_at').orderBy('r.id', 'desc').limit(100)
    .select('r.*', 'u.display_name as reporter');
  const storyIds = rows.filter((x) => x.target_type === 'story').map((x) => x.target_id);
  const commentIds = rows.filter((x) => x.target_type === 'comment').map((x) => x.target_id);
  const stories = new Map((storyIds.length ? await db('stories').whereIn('id', storyIds).select('id', 'title', 'status') : []).map((x) => [x.id, x]));
  const comments = new Map((commentIds.length ? await db('comments').whereIn('id', commentIds).select('id', 'body', 'story_id', 'status') : []).map((x) => [x.id, x]));
  ok(res, rows.map((x) => ({ ...x, target: x.target_type === 'story' ? stories.get(x.target_id) : comments.get(x.target_id) })));
}));

r.post('/reports/:id/resolve', ah(async (req, res) => {
  const { action } = z.object({ action: z.enum(['dismiss', 'hide']) }).parse(req.body);
  const rep = await db('reports').where({ id: Number(req.params.id) }).first();
  if (!rep) throw new HttpError(404, 'ไม่พบรายงาน');
  if (action === 'hide') await db(rep.target_type === 'story' ? 'stories' : 'comments').where({ id: rep.target_id }).update({ status: 'hidden' });
  else if (rep.target_type === 'story') await db('stories').where({ id: rep.target_id, status: 'pending' }).update({ status: 'published' });
  else await db('comments').where({ id: rep.target_id, status: 'pending' }).update({ status: 'published' });
  await db('reports').where({ target_type: rep.target_type, target_id: rep.target_id }).whereNull('resolved_at').update({ resolved_at: now(), resolution: action });
  await audit(req, 'report_resolve', `${rep.target_type}:${rep.target_id}`, { action });
  ok(res, true);
}));

r.get('/comments', ah(async (_req, res) => {
  ok(res, await db('comments as c').join('users as u', 'u.id', 'c.user_id').where('c.status', 'pending').orderBy('c.id', 'desc').limit(100)
    .select('c.id', 'c.body', 'c.story_id', 'c.created_at', 'u.display_name'));
}));

r.put('/comments/:id', ah(async (req, res) => {
  const { status } = z.object({ status: z.enum(['published', 'hidden']) }).parse(req.body);
  await db('comments').where({ id: Number(req.params.id) }).update({ status });
  await audit(req, 'comment_status', `comment:${req.params.id}`, { status });
  ok(res, true);
}));

// --- service settings (API keys) ---
r.get('/settings', ah(async (_req, res) => ok(res, describeSettings())));

r.put('/settings', ah(async (req, res) => {
  const { changes } = z.object({ changes: z.record(z.string(), z.string().max(4000).nullable()) }).parse(req.body);
  const touched = await saveSettings(changes, req.user.id);
  // Audit which keys changed, never their values.
  await audit(req, 'settings_update', 'settings', { keys: touched });
  ok(res, { updated: touched, settings: describeSettings() });
}));

r.post('/settings/vapid', ah(async (req, res) => {
  const keys = webpush.generateVAPIDKeys();
  await saveSettings({ VAPID_PUBLIC_KEY: keys.publicKey, VAPID_PRIVATE_KEY: keys.privateKey }, req.user.id);
  await audit(req, 'settings_update', 'settings', { keys: ['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY'], generated: true });
  ok(res, describeSettings());
}));

/** Live connection checks. Each returns { ok, message } and never echoes secrets. */
r.post('/settings/test/:group', ah(async (req, res) => {
  const env = (k) => process.env[k] || '';
  const t0 = Date.now();
  const done = (okv, message) => ok(res, { ok: okv, message, ms: Date.now() - t0 });
  try {
    switch (req.params.group) {
      case 'minimax': {
        if (!env('MINIMAX_API_KEY')) return done(false, 'ยังไม่ได้ใส่ API Key');
        const r2 = await chat({ purpose: 'settings_test', messages: [{ role: 'user', content: 'ตอบคำว่า OK คำเดียว' }], maxTokens: 300, effort: 'low' });
        return done(true, `เชื่อมต่อได้ (${process.env.MINIMAX_MODEL_CHAT || 'MiniMax-M3.1-Flash'}) ตอบว่า: ${r2.content.slice(0, 40)}`);
      }
      case 'slip2go': {
        if (!env('SLIP2GO_API_URL') || !env('SLIP2GO_SECRET_KEY')) return done(false, 'ยังไม่ได้ใส่ API URL หรือ Secret Key');
        const r2 = await fetch(`${env('SLIP2GO_API_URL').replace(/\/$/, '')}/api/account/info`, { headers: { Authorization: `Bearer ${env('SLIP2GO_SECRET_KEY')}` }, signal: AbortSignal.timeout(15_000) });
        const j = await r2.json().catch(() => ({}));
        if (String(j.code) === '200001') return done(true, `ร้าน ${j.data?.shopName || '-'} · แพ็กเกจ ${j.data?.package || '-'} · ตรวจได้อีกประมาณ ${j.data?.estimatedQuotaSlip ?? '-'} สลิป`);
        return done(false, `Slip2Go ตอบกลับ ${j.code || r2.status}: ${j.message || 'ไม่สำเร็จ'}`);
      }
      case 'email': {
        if (!env('SMTP_HOST') || !env('MAIL_FROM')) return done(false, 'ยังไม่ได้ใส่ SMTP Host หรือผู้ส่ง');
        await smtp().verify();
        return done(true, `เชื่อมต่อ ${env('SMTP_HOST')} ได้`);
      }
      case 'push': {
        if (!env('VAPID_PUBLIC_KEY') || !env('VAPID_PRIVATE_KEY')) return done(false, 'ยังไม่มีคีย์ กด "สร้างคีย์ใหม่"');
        webpush.setVapidDetails(env('VAPID_SUBJECT') || 'mailto:admin@example.com', env('VAPID_PUBLIC_KEY'), env('VAPID_PRIVATE_KEY'));
        return done(true, 'คีย์ถูกต้อง');
      }
      case 'line_oa': {
        if (!env('LINE_CHANNEL_ACCESS_TOKEN')) return done(false, 'ยังไม่ได้ใส่ Channel Access Token');
        const r2 = await fetch('https://api.line.me/v2/bot/info', { headers: { Authorization: `Bearer ${env('LINE_CHANNEL_ACCESS_TOKEN')}` }, signal: AbortSignal.timeout(15_000) });
        const j = await r2.json().catch(() => ({}));
        return r2.ok ? done(true, `เชื่อมต่อ OA "${j.displayName || '-'}" (${j.basicId || ''}) ได้`) : done(false, `LINE ตอบกลับ ${r2.status}: ${j.message || ''}`);
      }
      case 'line_login': {
        const id = env('LINE_LOGIN_CHANNEL_ID');
        if (!id || !env('LINE_LOGIN_CHANNEL_SECRET')) return done(false, 'ยังไม่ได้ใส่ Channel ID หรือ Secret');
        if (!/^\d{10}$/.test(id)) return done(false, 'Channel ID ควรเป็นตัวเลข 10 หลัก');
        return done(true, `พร้อมใช้งาน · Callback URL ที่ต้องตั้งใน LINE: ${process.env.APP_URL || ''}/auth/line/callback`);
      }
      default: return done(false, 'ไม่มีการทดสอบสำหรับกลุ่มนี้');
    }
  } catch (e) { return done(false, e.message); }
}));

// --- legal knowledge base ---
const LegalRef = z.object({
  law_name: z.string().trim().min(3).max(255),
  section: z.string().trim().max(60).optional().nullable(),
  title: z.string().trim().min(2).max(255),
  content: z.string().trim().min(10).max(8000),
  keywords: z.string().trim().max(500).optional().nullable(),
  source_url: z.string().trim().url().max(500).optional().nullable().or(z.literal('').transform(() => null)),
});

r.get('/legal', ah(async (_req, res) => ok(res, await db('legal_refs').orderBy([{ column: 'status' }, { column: 'law_name' }, { column: 'id' }]))));

r.post('/legal', ah(async (req, res) => {
  const data = LegalRef.parse(req.body);
  const [id] = await db('legal_refs').insert({ ...data, status: 'draft', updated_by: req.user.id, updated_at: now() });
  await audit(req, 'legal_add', `legal:${typeof id === 'object' ? id.id : id}`);
  ok(res, { id: typeof id === 'object' ? id.id : id }, 201);
}));

r.put('/legal/:id', ah(async (req, res) => {
  const body = LegalRef.partial().extend({ status: z.enum(['draft', 'approved']).optional() }).parse(req.body);
  const update = { ...body, updated_by: req.user.id, updated_at: now() };
  if (body.status === 'approved') update.approved_at = now();
  // Editing an approved entry's text sends it back to draft so a human re-checks it.
  if (!body.status && (body.content || body.section || body.law_name)) update.status = 'draft';
  await db('legal_refs').where({ id: Number(req.params.id) }).update(update);
  await audit(req, 'legal_update', `legal:${req.params.id}`, { status: update.status });
  ok(res, true);
}));

r.delete('/legal/:id', ah(async (req, res) => {
  await db('legal_refs').where({ id: Number(req.params.id) }).del();
  await audit(req, 'legal_delete', `legal:${req.params.id}`);
  ok(res, true);
}));

/** AI drafts an entry from pasted law text; always saved as draft for a human to approve. */
r.post('/legal/draft', ah(async (req, res) => {
  if (!aiEnabled()) throw new HttpError(503, 'ยังไม่ได้ตั้งค่า MINIMAX_API_KEY', 'ai_disabled');
  const { law_name, text, source_url } = z.object({ law_name: z.string().trim().min(3).max(255), text: z.string().trim().min(30).max(12000), source_url: z.string().url().max(500).optional() }).parse(req.body);
  const d = await chatJsonAi({
    purpose: 'legal_draft', messages: legalDraftMessages({ lawName: law_name, text }), maxTokens: 1500,
    schema: z.object({ section: z.string().nullish(), title: z.string(), content: z.string(), keywords: z.string().default('') }),
  });
  const [id] = await db('legal_refs').insert({ law_name, section: d.section || null, title: d.title.slice(0, 255), content: d.content, keywords: d.keywords.slice(0, 500), source_url: source_url || null, status: 'draft', updated_by: req.user.id, updated_at: now() });
  ok(res, { id: typeof id === 'object' ? id.id : id }, 201);
}));

export default r;
