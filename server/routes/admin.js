import { Router } from 'express';
import { z } from 'zod';
import { db, now } from '../db.js';
import { ah, ok, HttpError } from '../middleware/http.js';
import { requireAdmin, requireUser } from '../middleware/auth.js';
import { enqueuePosting, processPosting, serializePosting, ExtractionSchema, applyExtraction } from '../services/postings.js';
import { scrapeSource } from '../services/scraper.js';
import { aiEnabled } from '../ai/minimax.js';
import { todayBangkok } from '../lib/util.js';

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

export default r;
