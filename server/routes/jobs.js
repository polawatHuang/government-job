import { Router } from 'express';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import { db } from '../db.js';
import { ah, ok, HttpError } from '../middleware/http.js';
import { requireUser } from '../middleware/auth.js';
import { SearchQuery, searchJobs } from '../services/search.js';
import { serializePosting } from '../services/postings.js';
import { EDUCATION_LEVELS, KOR_STATUS, checkEligibility } from '../services/eligibility.js';
import { aiEnabled, cached, chat, chatJson } from '../ai/minimax.js';
import { PROMPT_VERSION, askPostingMessages, eligibilityMessages, smartSearchMessages } from '../ai/prompts.js';
import { JOB_TYPES } from '../services/postings.js';
import { todayBangkok } from '../lib/util.js';
import { readPdf, savePdf } from '../services/media.js';
import { politeFetch } from '../services/fetcher.js';
import { sha256 } from '../lib/util.js';
import { withQuota } from '../services/plans.js';

const r = Router();
// Burst protection; the daily allowance per tier is enforced by withQuota().
const aiLimiter = rateLimit({
  windowMs: 60000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false,
  keyGenerator: (req) => `u${req.user?.id}`,
  message: { ok: false, error: { code: 'rate_limited', message: 'ถามเร็วเกินไป รอสักครู่นะ' } },
});

export async function getPublishedPosting(id) {
  const row = await db('job_postings as j').leftJoin('provinces as p', 'p.code', 'j.province_code')
    .leftJoin('sources as s', 's.id', 'j.source_id')
    .where('j.id', Number(id)).where('j.status', 'published')
    .first('j.*', 'p.name_th as province_name', 'p.lat', 'p.lng', 's.name as source_name');
  return row ? serializePosting(row, { full: true }) : null;
}

r.get('/', ah(async (req, res) => ok(res, await searchJobs(req.query))));

/** Natural-language search: MiniMax turns the sentence into filters; the DB does the searching. */
const SmartFilters = SearchQuery.pick({ q: true, province: true, region: true, job_type: true, education: true, kor: true, status: true, salary_min: true, sort: true })
  .partial().extend({ job_type: z.enum(Object.keys(JOB_TYPES)).optional(), education: z.enum(Object.keys(EDUCATION_LEVELS)).optional(), near_me: z.boolean().optional() });
r.post('/smart-search', requireUser, aiLimiter, ah(async (req, res) => {
  const { query } = z.object({ query: z.string().trim().min(2).max(200) }).parse(req.body);
  const norm = query.toLowerCase().replace(/\s+/g, ' ');
  const key = [PROMPT_VERSION, norm, todayBangkok().slice(0, 7)];
  const hit = await db('ai_cache').where({ cache_key: sha256(`smart_search:${JSON.stringify(key)}`) }).first();
  const run = async () => {
    const provinces = (await db('provinces').select('code', 'name_th')).map((p) => `${p.code}=${p.name_th}`).join(', ');
    return cached('smart_search', key, () => chatJson({
      purpose: 'smart_search',
      messages: smartSearchMessages({
        query, provinces, today: todayBangkok(),
        jobTypes: Object.entries(JOB_TYPES).map(([k, v]) => `${k}=${v}`).join(', '),
        education: Object.entries(EDUCATION_LEVELS).map(([k, v]) => `${k}=${v.label}`).join(', '),
      }),
      // Drop anything the model invents that isn't a valid filter.
      schema: z.object({ filters: z.record(z.string(), z.any()).default({}), explain: z.string().default('') }).transform((v) => {
        const clean = {};
        for (const [k, val] of Object.entries(v.filters)) {
          if (val === null || val === '' || val === undefined) continue;
          const one = SmartFilters.safeParse({ [k]: k === 'salary_min' ? Number(val) : val });
          if (one.success && one.data[k] !== undefined) clean[k] = one.data[k];
        }
        return { filters: clean, explain: v.explain };
      }),
      maxTokens: 1200,
    }));
  };
  const parsed = hit ? JSON.parse(hit.value) : await withQuota(req.user.id, 'smart_search', run);
  const { near_me: nearMe, ...filters } = parsed.filters;
  ok(res, { filters, near_me: Boolean(nearMe), explain: parsed.explain });
}));

r.get('/:id', ah(async (req, res) => {
  const p = await getPublishedPosting(req.params.id);
  if (!p) throw new HttpError(404, 'ไม่พบประกาศ', 'not_found');
  ok(res, p);
}));

/** The notice PDF for the in-page viewer: cached copy, or fetched once (robots-respecting) and cached. */
r.get('/:id/pdf', ah(async (req, res) => {
  const p = await db('job_postings').where({ id: Number(req.params.id), status: 'published' }).first('id', 'pdf_file', 'pdf_url');
  if (!p) throw new HttpError(404, 'ไม่พบประกาศ', 'not_found');
  let buf = p.pdf_file ? await readPdf(p.pdf_file) : null;
  if (!buf && p.pdf_url) {
    try {
      const f = await politeFetch(p.pdf_url, { accept: 'application/pdf' });
      if (f.buffer.subarray(0, 5).toString() === '%PDF-') {
        buf = f.buffer;
        const file = await savePdf(buf);
        await db('job_postings').where({ id: p.id }).update({ pdf_file: file });
      }
    } catch (e) { console.error('pdf fetch', p.id, e.message); }
  }
  if (!buf) throw new HttpError(404, 'ไม่มีไฟล์ PDF ของประกาศนี้', 'no_pdf');
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="notice-${p.id}.pdf"`, 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
  res.send(buf);
}));

r.get('/:id/eligibility', requireUser, ah(async (req, res) => {
  const p = await getPublishedPosting(req.params.id);
  if (!p) throw new HttpError(404, 'ไม่พบประกาศ', 'not_found');
  const profile = await db('user_profiles').where({ user_id: req.user.id }).first();
  const rules = checkEligibility(p, profile);
  let ai = null;
  if (req.query.ai === '1' && profile?.education_level && aiEnabled()) {
    const key = [PROMPT_VERSION, p.id, p.updated_at, profile.education_level, profile.major, profile.kor_status];
    const cacheKey = sha256(`eligibility:${JSON.stringify(key)}`);
    const hit = await db('ai_cache').where({ cache_key: cacheKey }).first();
    ai = hit ? JSON.parse(hit.value) : await withQuota(req.user.id, 'ai_eligibility', () => cached('eligibility', key, () => chatJson({
      purpose: 'eligibility',
      messages: eligibilityMessages({
        posting: p, profile,
        educationLabel: EDUCATION_LEVELS[profile.education_level]?.label || '-',
        korLabel: KOR_STATUS[profile.kor_status] || '-',
      }),
      schema: z.object({
        verdict: z.enum(['eligible', 'maybe', 'not_eligible']).catch('maybe'),
        reasons: z.array(z.string()).default([]),
        tips: z.array(z.string()).default([]),
      }),
      maxTokens: 1200,
    })));
  }
  ok(res, { rules, ai, ai_available: aiEnabled() });
}));

r.post('/:id/ask', requireUser, aiLimiter, ah(async (req, res) => {
  const { question } = z.object({ question: z.string().trim().min(2).max(300) }).parse(req.body);
  const p = await getPublishedPosting(req.params.id);
  if (!p) throw new HttpError(404, 'ไม่พบประกาศ', 'not_found');
  const raw = await db('job_posting_raw').where({ posting_id: p.id }).first();
  const text = raw?.text || [p.summary, p.qualifications, (p.documents_required || []).join('\n'), (p.exam_subjects || []).join('\n'), p.selection_method].filter(Boolean).join('\n\n');
  // Same question on the same notice is answered once and shared.
  const key = [PROMPT_VERSION, p.id, p.updated_at, sha256(question.toLowerCase().replace(/\s+/g, ' '))];
  const hit = await db('ai_cache').where({ cache_key: sha256(`ask_posting:${JSON.stringify(key)}`) }).first();
  const run = () => cached('ask_posting', key, async () =>
    (await chat({ purpose: 'ask_posting', messages: askPostingMessages({ posting: p, text: text.slice(0, 40_000), question }), maxTokens: 1200 })).content);
  const answer = hit ? JSON.parse(hit.value) : await withQuota(req.user.id, 'ask_posting', run);
  ok(res, { answer });
}));

export default r;
