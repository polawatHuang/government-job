import { z } from 'zod';
import { db, now } from '../db.js';
import { chatJson } from '../ai/minimax.js';
import { extractPostingMessages } from '../ai/prompts.js';
import { politeFetch } from './fetcher.js';
import { htmlToText, isPdf, looksScanned, pdfToText } from './documents.js';
import { parseJson, sha256, slugify, todayBangkok } from '../lib/util.js';
import { locatePosting } from './geocode.js';
import { savePdf } from './media.js';

export const JOB_TYPES = {
  civil_servant: 'ข้าราชการ',
  government_employee: 'พนักงานราชการ',
  permanent_employee: 'ลูกจ้างประจำ',
  temporary_employee: 'ลูกจ้างชั่วคราว',
  state_enterprise: 'รัฐวิสาหกิจ/องค์การมหาชน',
  other: 'อื่นๆ',
};
const EDU_KEYS = ['m3', 'm6', 'vocational', 'high_vocational', 'bachelor', 'master', 'doctorate'];
const JSON_FIELDS = ['education_levels', 'majors', 'documents_required', 'exam_subjects', 'highlights'];
const MAX_AI_CHARS = 14_000;
// Recruitment notices put what we extract in the first pages; later pages are forms and annexes.
const NOTICE_PAGES = 10;
// Lines worth keeping even when they sit past the opening section.
const KEY_LINE = /รับสมัคร|ตั้งแต่วันที่|ถึงวันที่|ภายในวันที่|ค่าธรรมเนียม|วันสอบ|สอบข้อเขียน|ประกาศรายชื่อ|เงินเดือน|ค่าจ้าง|ค่าตอบแทน|อัตราว่าง|จำนวน.{0,10}อัตรา|วุฒิ|ปริญญา|ปวส|ปวช|สมัครทาง|เว็บไซต์|https?:\/\//;

/** A short version of a long notice for the AI: the opening, plus key lines from the rest. */
export function focusText(text, max = MAX_AI_CHARS) {
  const t = String(text || '');
  if (t.length <= max) return t;
  const head = t.slice(0, Math.floor(max * 0.6));
  const keep = [];
  let size = 0;
  for (const line of t.slice(head.length).split(/\n+/)) {
    const l = line.trim();
    if (!l || !KEY_LINE.test(l)) continue;
    if (size + l.length > max - head.length) break;
    keep.push(l);
    size += l.length + 1;
  }
  return `${head}\n…\n${keep.join('\n')}`;
}
export const AUTO_PUBLISH_CONFIDENCE = 0.7;

// --- AI output schema -------------------------------------------------------
const nullableStr = z.string().trim().nullish().transform((v) => (v ? v : null));
const nullableInt = z.union([z.number(), z.string()]).nullish().transform((v) => {
  if (v == null || v === '') return null;
  const n = Number(String(v).replace(/[^\d.]/g, ''));
  return Number.isFinite(n) ? Math.round(n) : null;
});
/** Accept YYYY-MM-DD; fix Buddhist-era years the model forgot to convert; drop nonsense. */
const isoDate = z.string().nullish().transform((v) => {
  const m = String(v || '').match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!m) return null;
  let y = Number(m[1]);
  if (y > 2400) y -= 543;
  if (y < 2015 || y > 2040) return null;
  const d = new Date(Date.UTC(y, Number(m[2]) - 1, Number(m[3])));
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
});
const strList = z.array(z.string()).nullish().transform((v) => (v || []).map((s) => s.trim()).filter(Boolean).slice(0, 40));

export const ExtractionSchema = z.object({
  is_job_posting: z.boolean().default(true),
  title: nullableStr,
  agency: nullableStr,
  ministry: nullableStr,
  position: nullableStr,
  job_type: z.string().nullish().transform((v) => (v && JOB_TYPES[v] ? v : 'other')),
  vacancies: nullableInt,
  salary_min: nullableInt,
  salary_max: nullableInt,
  education_levels: z.array(z.string()).nullish().transform((v) => (v || []).filter((x) => EDU_KEYS.includes(x))),
  majors: strList,
  kor_required: z.boolean().nullish().transform((v) => (v == null ? null : v)),
  province_code: z.union([z.string(), z.number()]).nullish().transform((v) => (v == null ? null : String(v).padStart(2, '0').slice(0, 2))),
  location_text: nullableStr,
  district: z.string().trim().max(120).nullish().transform((v) => (v ? v.replace(/^(อ\.|อำเภอ|เขต)\s*/, '') : null)),
  apply_start: isoDate,
  apply_end: isoDate,
  exam_date: isoDate,
  fee: nullableInt,
  apply_url: z.string().nullish().transform((v) => (v && /^https?:\/\//.test(v) ? v.slice(0, 500) : null)),
  qualifications: nullableStr,
  documents_required: strList,
  exam_subjects: strList,
  selection_method: nullableStr,
  summary: z.string().default(''),
  highlights: strList.transform((v) => v.slice(0, 4)),
  confidence: z.coerce.number().min(0).max(1).catch(0.5),
});

// --- helpers ----------------------------------------------------------------
export function jobStatus(row, today = todayBangkok()) {
  if (row.apply_start && row.apply_start > today) return 'upcoming';
  if (!row.apply_end) return 'open';
  if (row.apply_end < today) return 'closed';
  const daysLeft = Math.round((Date.parse(row.apply_end) - Date.parse(today)) / 86400000);
  return daysLeft <= 3 ? 'closing' : 'open';
}

export function serializePosting(row, { full = false } = {}) {
  if (!row) return null;
  const out = { ...row };
  for (const f of JSON_FIELDS) out[f] = parseJson(row[f], []);
  out.kor_required = row.kor_required == null ? null : Boolean(row.kor_required);
  out.job_type_label = JOB_TYPES[row.job_type] || 'อื่นๆ';
  out.open_status = jobStatus(row);
  out.days_left = row.apply_end ? Math.round((Date.parse(row.apply_end) - Date.parse(todayBangkok())) / 86400000) : null;
  out.url = `/jobs/${row.id}-${row.slug}.html`;
  delete out.source_hash;
  delete out.error;
  if (!full) {
    for (const f of ['qualifications', 'documents_required', 'exam_subjects', 'selection_method']) delete out[f];
  }
  return out;
}

/** Register a notice URL to be processed later. Returns { id, created }. */
export async function enqueuePosting({ sourceId, url, title, pdfUrl = null }) {
  const source_hash = sha256(url);
  const existing = await db('job_postings').where({ source_hash }).first('id');
  if (existing) return { id: existing.id, created: false };
  const [id] = await db('job_postings').insert({
    source_id: sourceId, source_url: url, source_hash, pdf_url: pdfUrl,
    title: (title || url).slice(0, 500), slug: slugify(title), status: 'pending',
  });
  return { id: typeof id === 'object' ? id.id : id, created: true };
}

/** Download the notice (HTML and/or PDF) and store its text. */
export async function fetchPostingText(posting) {
  const parts = [];
  let pdfUrl = posting.pdf_url;
  let title = posting.title;

  let pdfFile = null;
  const keep = async (buf) => { if (!pdfFile) pdfFile = await savePdf(buf).catch(() => null); };
  const main = await politeFetch(posting.source_url);
  if (isPdf(main.buffer, main.contentType)) {
    parts.push(await pdfToText(main.buffer, { maxPages: NOTICE_PAGES }));
    await keep(main.buffer);
    pdfUrl ||= main.finalUrl;
  } else {
    const page = htmlToText(main.buffer.toString('utf8'), main.finalUrl);
    if (page.title && (!title || title === posting.source_url)) title = page.title;
    parts.push(page.text.slice(0, 15_000));
    pdfUrl ||= page.pdfLinks.find((l) => /ประกาศ|รับสมัคร|สอบ/.test(l.text))?.url || page.pdfLinks[0]?.url || null;
  }
  if (pdfUrl && pdfUrl !== main.finalUrl) {
    // The attached PDF is a bonus: if the site forbids or fails it, the page text is still used.
    try {
      const pdf = await politeFetch(pdfUrl, { accept: 'application/pdf' });
      if (isPdf(pdf.buffer, pdf.contentType)) { parts.push(await pdfToText(pdf.buffer, { maxPages: NOTICE_PAGES })); await keep(pdf.buffer); }
    } catch (e) { if (!parts.some(Boolean)) throw e; }
  }
  const text = parts.filter(Boolean).join('\n\n----\n\n');
  return { text, pdfUrl, title, pdfFile };
}

/** Full pipeline for one posting: fetch -> AI extract -> publish or queue for review. */
export async function processPosting(id) {
  const posting = await db('job_postings').where({ id }).first();
  if (!posting) throw new Error(`posting ${id} not found`);
  try {
    let raw = await db('job_posting_raw').where({ posting_id: id }).first();
    let title = posting.title;
    if (!raw) {
      const fetched = await fetchPostingText(posting);
      title = fetched.title || title;
      await db('job_posting_raw').insert({ posting_id: id, text: fetched.text });
      await db('job_postings').where({ id }).update({ pdf_url: fetched.pdfUrl, pdf_file: fetched.pdfFile, title: title.slice(0, 500) });
      raw = { text: fetched.text };
    }
    if (looksScanned(raw.text)) {
      await db('job_postings').where({ id }).update({ status: 'needs_review', error: 'เอกสารอาจเป็นภาพสแกน อ่านข้อความไม่ได้', updated_at: now() });
      return { id, status: 'needs_review' };
    }

    const provinces = (await db('provinces').select('code', 'name_th')).map((p) => `${p.code}=${p.name_th}`).join(', ');
    const data = await chatJson({
      purpose: 'extract_posting',
      messages: extractPostingMessages({ title, text: focusText(raw.text), provinces }),
      schema: ExtractionSchema,
      maxTokens: 2500,
      timeoutMs: 60_000,
      attempts: 2,
    });
    // A provincial source (e.g. a Samut Prakan municipality) implies the province when the notice does not say.
    if (!data.province_code && posting.source_id) {
      const src = await db('sources').where({ id: posting.source_id }).first('province_code').catch(() => null);
      if (src?.province_code) data.province_code = src.province_code;
    }
    return await applyExtraction(id, data);
  } catch (e) {
    await db('job_postings').where({ id }).update({ status: 'error', error: String(e.message).slice(0, 500), updated_at: now() });
    throw e;
  }
}

export async function applyExtraction(id, data) {
  const validProvince = data.province_code && (await db('provinces').where({ code: data.province_code }).first());
  let status = 'published';
  const problems = [];
  if (!data.is_job_posting) { status = 'rejected'; problems.push('ไม่ใช่ประกาศรับสมัคร'); }
  else {
    if (data.confidence < AUTO_PUBLISH_CONFIDENCE) problems.push(`AI มั่นใจต่ำ (${data.confidence})`);
    if (!data.apply_end) problems.push('ไม่พบวันปิดรับสมัคร');
    if (data.apply_start && data.apply_end && data.apply_start > data.apply_end) problems.push('วันเปิด-ปิดรับสมัครขัดกัน');
    if (problems.length) status = 'needs_review';
  }
  const update = {
    ...data,
    title: (data.title || undefined)?.slice(0, 500),
    province_code: validProvince ? data.province_code : null,
    ai_confidence: data.confidence,
    status,
    error: problems.join('; ') || null,
    updated_at: now(),
  };
  if (update.title) update.slug = slugify(update.position || update.title);
  if (status === 'published') update.published_at = now();
  for (const f of JSON_FIELDS) update[f] = JSON.stringify(data[f] || []);
  delete update.is_job_posting;
  delete update.confidence;
  if (!update.title) delete update.title;
  await db('job_postings').where({ id }).update(update);
  if (status !== 'rejected') await locatePosting(id).catch((e) => console.error('geocode', id, e.message));
  return { id, status, problems };
}
