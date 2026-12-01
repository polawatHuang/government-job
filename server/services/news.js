// ข่าวสาร: ข่าวการสอบ ประกาศของเว็บ และเทคนิค เขียนโดยผู้ดูแล แสดงที่ /news.html และ /news/<slug>
import { z } from 'zod';
import { db, now } from '../db.js';
import { config } from '../config.js';
import { HttpError } from '../middleware/http.js';
import { escapeHtml as e, slugify, todayBangkok } from '../lib/util.js';
import { renderMarkdown } from '../lib/markdown.js';
import { pageShell } from '../views/shell.js';
import { thDate } from '../views/job-page.js';

export const NEWS_CATEGORIES = { exam: 'ข่าวสอบ', announcement: 'ประกาศจากสอบติด.ไทย', tips: 'เทคนิคการสอบ' };
const day = (d) => (d ? String(d).slice(0, 10) : null);
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

/** Where a post's key period stands today (Bangkok): upcoming / open (with days left) / ended. */
export function eventState(p, today = todayBangkok()) {
  const start = day(p.event_start); const end = day(p.event_end);
  if (!start && !end) return null;
  if (start && today < start) return { state: 'upcoming', days: daysBetween(today, start) };
  if (end && today > end) return { state: 'ended', days: 0 };
  return { state: 'open', days: end ? daysBetween(today, end) : null };
}

export function serializeNews(p, { withBody = false } = {}) {
  const out = {
    id: p.id, slug: p.slug, url: `/news/${p.slug}`, title: p.title, category: p.category, category_label: NEWS_CATEGORIES[p.category] || p.category,
    summary: p.summary, source_name: p.source_name, source_url: p.source_url, event_label: p.event_label,
    event_start: day(p.event_start), event_end: day(p.event_end), event: eventState(p), pinned: Boolean(p.pinned),
    status: p.status, published_at: p.published_at ? `${String(p.published_at).replace(' ', 'T')}Z` : null,
    updated_at: p.updated_at ? `${String(p.updated_at).replace(' ', 'T')}Z` : null,
  };
  if (withBody) Object.assign(out, { body: p.body, body_html: renderMarkdown(p.body) });
  return out;
}

const published = () => db('news_posts').where({ status: 'published' }).where('published_at', '<=', now());

export async function listNews({ category, limit = 30 } = {}) {
  const q = published().orderBy('pinned', 'desc').orderBy('published_at', 'desc').limit(Math.min(limit, 100));
  if (category && NEWS_CATEGORIES[category]) q.where({ category });
  return (await q).map((p) => serializeNews(p));
}

export async function getNews(slug, { includeDraft = false } = {}) {
  const q = includeDraft ? db('news_posts').where({ slug }) : published().where({ slug });
  const p = await q.first();
  return p ? serializeNews(p, { withBody: true }) : null;
}

export const NewsInput = z.object({
  title: z.string().trim().min(5).max(191),
  slug: z.string().trim().max(120).regex(/^[a-z0-9-]*$/, 'slug ใช้ได้เฉพาะ a-z 0-9 และ -').optional().nullable(),
  category: z.enum(Object.keys(NEWS_CATEGORIES)).default('exam'),
  summary: z.string().trim().max(500).optional().nullable(),
  body: z.string().trim().min(10).max(60000),
  source_name: z.string().trim().max(191).optional().nullable(),
  source_url: z.string().trim().url().max(500).refine((u) => u.startsWith('https://'), 'ลิงก์ที่มาต้องขึ้นต้นด้วย https://').optional().nullable().or(z.literal('').transform(() => null)),
  event_label: z.string().trim().max(80).optional().nullable(),
  event_start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable().or(z.literal('').transform(() => null)),
  event_end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable().or(z.literal('').transform(() => null)),
  pinned: z.boolean().default(false),
  status: z.enum(['draft', 'published']).default('draft'),
});

async function uniqueSlug(base, exceptId) {
  const root = (base || '').slice(0, 100) || `news-${Date.now().toString(36)}`;
  for (let i = 0; i < 50; i++) {
    const s = i ? `${root}-${i + 1}` : root;
    const hit = await db('news_posts').where({ slug: s }).first('id');
    if (!hit || hit.id === exceptId) return s;
  }
  throw new HttpError(409, 'ตั้ง slug ไม่ได้');
}

const toRow = (v) => ({
  title: v.title, category: v.category, summary: v.summary || null, body: v.body, source_name: v.source_name || null, source_url: v.source_url || null,
  event_label: v.event_label || null, event_start: v.event_start || null, event_end: v.event_end || null, pinned: v.pinned, status: v.status,
});

export async function createNews(input, userId) {
  const v = NewsInput.parse(input);
  if (v.event_start && v.event_end && v.event_end < v.event_start) throw new HttpError(400, 'วันสิ้นสุดต้องไม่ก่อนวันเริ่ม');
  const slug = await uniqueSlug(v.slug || slugify(v.title).replace(/[^a-z0-9-]/g, ''));
  const [id] = await db('news_posts').insert({ ...toRow(v), slug, created_by: userId, published_at: v.status === 'published' ? now() : null });
  return getNews(slug, { includeDraft: true }).then((p) => ({ ...p, id: typeof id === 'object' ? id.id : id }));
}

export async function updateNews(id, input) {
  const cur = await db('news_posts').where({ id }).first();
  if (!cur) throw new HttpError(404, 'ไม่พบข่าวนี้');
  const v = NewsInput.parse(input);
  if (v.event_start && v.event_end && v.event_end < v.event_start) throw new HttpError(400, 'วันสิ้นสุดต้องไม่ก่อนวันเริ่ม');
  const slug = v.slug && v.slug !== cur.slug ? await uniqueSlug(v.slug, cur.id) : cur.slug;
  await db('news_posts').where({ id }).update({
    ...toRow(v), slug, updated_at: now(),
    published_at: v.status === 'published' ? cur.published_at || now() : cur.published_at,
  });
  return getNews(slug, { includeDraft: true });
}

export async function adminListNews() {
  return (await db('news_posts').orderBy('pinned', 'desc').orderByRaw('CASE WHEN published_at IS NULL THEN 0 ELSE 1 END')
    .orderBy('published_at', 'desc')).map((p) => serializeNews(p, { withBody: true }));
}

// ---------------------------------------------------------------- server-rendered post page (SEO)
const EVENT_TEXT = (p) => {
  const ev = p.event; if (!ev) return '';
  const range = `${p.event_start ? thDate(p.event_start) : ''}${p.event_end ? ` – ${thDate(p.event_end)}` : ''}`;
  const status = ev.state === 'upcoming' ? `เริ่มในอีก ${ev.days} วัน` : ev.state === 'open' ? (ev.days != null ? (ev.days === 0 ? 'วันสุดท้ายวันนี้' : `เหลืออีก ${ev.days} วัน`) : 'เปิดอยู่') : 'สิ้นสุดแล้ว';
  const tone = ev.state === 'open' ? 'ok' : ev.state === 'upcoming' ? 'info' : 'muted';
  return `<div class="news-event news-event--${ev.state}"><span class="news-event__label">${e(p.event_label || 'ช่วงเวลา')}</span><strong>${e(range)}</strong><span class="chip chip--${tone}">${e(status)}</span></div>`;
};

export function renderNewsPage(p) {
  const body = `<article class="container news-article">
  <nav class="small crumbs"><a href="/news.html">ข่าวสาร</a> › ${e(p.category_label)}</nav>
  <header class="news-article__head">
    <span class="chip chip--info">${e(p.category_label)}</span>
    <h1>${e(p.title)}</h1>
    <p class="muted small">อัปเดต ${e(thDate((p.updated_at || p.published_at || '').slice(0, 10)))}${p.source_name ? ` · ที่มา: ${p.source_url ? `<a href="${e(p.source_url)}" target="_blank" rel="noopener">${e(p.source_name)}</a>` : e(p.source_name)}` : ''}</p>
  </header>
  ${EVENT_TEXT(p)}
  ${p.summary ? `<p class="news-article__lead">${e(p.summary)}</p>` : ''}
  <div class="news-body">${p.body_html}</div>
  ${p.source_url ? `<p class="news-source"><a class="btn btn--primary" href="${e(p.source_url)}" target="_blank" rel="noopener">ไปที่เว็บไซต์ทางการ ↗</a></p>` : ''}
  <p class="small muted">สอบติด.ไทยสรุปข่าวนี้เพื่อความสะดวก ข้อมูลที่ใช้สมัครและสอบจริงให้ยึดตามประกาศของหน่วยงานที่เป็นทางการ</p>
  <p><a href="/news.html">← ข่าวสารทั้งหมด</a></p>
</article>`;
  return pageShell({
    title: `${p.title} | สอบติด.ไทย`,
    description: p.summary || p.title,
    path: p.url,
    page: 'news-post',
    body,
    jsonLd: {
      '@context': 'https://schema.org', '@type': 'NewsArticle', headline: p.title.slice(0, 110), description: p.summary || undefined,
      datePublished: p.published_at, dateModified: p.updated_at || p.published_at, mainEntityOfPage: `${config.appUrl}${p.url}`,
      publisher: { '@type': 'Organization', name: 'สอบติด.ไทย', logo: { '@type': 'ImageObject', url: `${config.appUrl}/img/logo.svg` } },
    },
  });
}
