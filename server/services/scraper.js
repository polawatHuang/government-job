// Source adapters. A source row has type html|rss|manual and a JSON config.
//
// html config example:
// { "listUrl": "https://agency.go.th/jobs", "itemSelector": ".news-item",
//   "linkSelector": "a", "titleSelector": ".title", "include": "รับสมัคร|สอบ", "maxItems": 30 }
// rss config: { "include": "รับสมัคร", "maxItems": 30 }  (url = feed URL)
import * as cheerio from 'cheerio';
import { db, now } from '../db.js';
import { politeFetch } from './fetcher.js';
import { enqueuePosting } from './postings.js';
import { parseJson } from '../lib/util.js';
import { aiEnabled, chatJson } from '../ai/minimax.js';
import { config } from '../config.js';
import { z } from 'zod';

const DEFAULT_INCLUDE = 'รับสมัคร|สอบแข่งขัน|คัดเลือก|สรรหา|จ้างเหมา|พนักงานราชการ|ลูกจ้าง';
// Procurement, results and cancellations look like recruitment by keyword but are not openings.
const DEFAULT_EXCLUDE = /รายชื่อผู้|บัญชีรายชื่อ|ขึ้นบัญชี|ประกาศผล|ผลการสอบ|ผลการคัดเลือก|ผู้สอบได้|ผู้ผ่าน|ยกเลิก|ปิดรับสมัคร|ประกวดราคา|จัดซื้อ|จัดจ้าง|e-?bidding|ผู้ชนะ|สาระสำคัญของสัญญา|ราคากลาง|เผยแพร่แผน|ผู้ผลิต|ผู้ประกอบการ|สมัครสมาชิก|ทุนการศึกษา|ฝึกงาน|วิธีเฉพาะเจาะจง|วิธีประกาศเชิญชวน|ซ่อมแซม|ซ่อมบำรุง|บำรุงรักษา|ปรับปรุงซ่อม|ก่อสร้าง|เช่าเครื่อง|เงินสะสมและเงินสมทบ|มาตรฐานทั่วไปเกี่ยวกับ|ผลการพิจารณา|รับแจ้งเบาะแส/i;
// Procurement systems live on their own paths/hosts.
const EXCLUDE_URL = /procure|bidding|egp|\/tender|\/auction/i;
// Links that lead to an agency's recruitment section (followed one level deep).
const HUB = /รับสมัครงาน|ข่าวรับสมัคร|ประกาศรับสมัคร|สมัครงาน|ร่วมงานกับ|สรรหาบุคลากร|ข่าวการสอบ|สอบแข่งขัน|ตำแหน่งว่าง|career|recruit|\bjobs?\b/i;

export function parseHtmlList(html, baseUrl, cfg) {
  const $ = cheerio.load(html);
  const include = new RegExp(cfg.include || DEFAULT_INCLUDE);
  const exclude = cfg.exclude ? new RegExp(cfg.exclude) : DEFAULT_EXCLUDE;
  const items = [];
  $(cfg.itemSelector || 'a').each((_, el) => {
    const $el = $(el);
    const $a = cfg.itemSelector ? $el.find(cfg.linkSelector || 'a').first() : $el;
    const href = $a.attr('href');
    if (!href) return;
    const title = (cfg.titleSelector ? $el.find(cfg.titleSelector).first().text() : linkText($, $a)).replace(/\s+/g, ' ').trim();
    if (!title || !include.test(title) || exclude.test(title)) return;
    try { items.push({ title, url: new URL(href, baseUrl).href }); } catch { /* bad href */ }
  });
  const seen = new Set();
  return items.filter((i) => !seen.has(i.url) && seen.add(i.url)).slice(0, cfg.maxItems || 30);
}

/** Visible text of a link, falling back to its title/aria-label/img alt (icon links). */
function linkText($, $a) {
  const t = $a.clone().find('script, style, noscript').remove().end().text();
  return (t.replace(/\s+/g, ' ').trim() || $a.attr('title') || $a.attr('aria-label') || $a.find('img').attr('alt') || '')
    .replace(/^(Permalink to|อ่านต่อ|Read more|pdf)\s*/i, '').trim();
}

/** Every same-site link on a page as { text, url }, de-duplicated. */
export function harvestLinks(html, baseUrl) {
  const $ = cheerio.load(html);
  const base = new URL(baseUrl);
  const root = base.hostname.replace(/^www\./, '');
  const seen = new Set();
  const out = [];
  $('a[href]').each((_, el) => {
    const $a = $(el);
    const text = linkText($, $a).slice(0, 300);
    let u;
    try { u = new URL($a.attr('href'), baseUrl); } catch { return; }
    if (!['http:', 'https:'].includes(u.protocol) || !text) return;
    // Same agency (sub-domains allowed: job.x.go.th, www.x.go.th).
    if (!u.hostname.replace(/^www\./, '').endsWith(root) && !root.endsWith(u.hostname.replace(/^www\./, ''))) return;
    u.hash = '';
    if (seen.has(u.href)) return;
    seen.add(u.href);
    out.push({ text, url: u.href });
  });
  return out;
}

const noticeRule = (l) => new RegExp(DEFAULT_INCLUDE).test(l.text) && !DEFAULT_EXCLUDE.test(l.text) && !EXCLUDE_URL.test(l.url) && l.text.length >= 28;
const hubRule = (l) => HUB.test(`${l.text} ${l.url}`) && l.text.length < 40 && !EXCLUDE_URL.test(l.url) && !/สมัครสมาชิก|register|signup/i.test(`${l.text} ${l.url}`);

const AiPick = z.object({
  notices: z.array(z.number().int()).default([]),
  hubs: z.array(z.number().int()).default([]),
});

/**
 * Ask MiniMax which links are individual recruitment notices and which lead to the
 * agency's recruitment section. MiniMax never browses: it only reads the links we fetched.
 */
// Broad net before asking the AI: only links whose text could plausibly be a notice or a jobs section.
const MAYBE = /รับสมัคร|สอบ|คัดเลือก|สรรหา|จ้าง|พนักงาน|ลูกจ้าง|ข้าราชการ|ตำแหน่ง|อัตรา|บรรจุ|งาน|ประกาศ|career|recruit|job/i;

export async function aiPickLinks(links, siteName) {
  // Keep the prompt small (fast + cheap): drop menus, procurement and anything unrelated.
  const list = links.filter((l) => MAYBE.test(`${l.text} ${l.url}`) && !EXCLUDE_URL.test(l.url) && !DEFAULT_EXCLUDE.test(l.text)).slice(0, 60);
  if (!list.length) return { notices: [], hubs: [] };
  const r = await chatJson({
    purpose: 'harvest_links',
    maxTokens: 600,
    effort: 'low',
    model: config.minimax.chatbotModel, // the fast model is plenty for picking links
    timeoutMs: 25_000,
    attempts: 1,
    fixTries: 1,
    messages: [
      { role: 'system', content: 'คุณช่วยคัดลิงก์จากเว็บไซต์หน่วยงานรัฐไทย ตอบเป็น JSON เท่านั้น' },
      { role: 'user', content: `เว็บไซต์: ${siteName}
ด้านล่างคือลิงก์ทั้งหมดในหน้า (เลขลำดับ | ข้อความลิงก์ | URL)
เลือก:
- "notices": ลิงก์ที่เป็นประกาศรับสมัครงาน/สอบแข่งขัน/คัดเลือก/สรรหาบุคคลเข้าทำงาน "รายการเดียว" (ไม่เอา ประกาศผล รายชื่อผู้มีสิทธิ์สอบ ยกเลิก จัดซื้อจัดจ้าง ประกวดราคา)
- "hubs": ลิงก์ที่พาไปหน้ารวมประกาศรับสมัครงาน/ข่าวรับสมัครของหน่วยงาน (ไม่เกิน 3 ลิงก์)
ตอบรูปแบบ {"notices":[เลข,...],"hubs":[เลข,...]}

${list.map((l, i) => `${i} | ${l.text.slice(0, 120)} | ${l.url.slice(0, 160)}`).join('\n')}` },
    ],
    schema: AiPick,
  });
  const at = (i) => list[i];
  return { notices: r.notices.map(at).filter((l) => l && !EXCLUDE_URL.test(l.url)), hubs: r.hubs.map(at).filter(Boolean).slice(0, 3) };
}

/** Pick notices + hubs with MiniMax when available, keyword rules otherwise (or if AI fails). */
async function pick(links, siteName, useAi) {
  if (useAi && links.length) {
    try { return { ...(await aiPickLinks(links, siteName)), ai: true }; } catch (e) { console.warn('harvest ai pick failed:', e.message); }
  }
  return { notices: links.filter(noticeRule), hubs: links.filter(hubRule).slice(0, 3), ai: false };
}

// ---------- feeds the agency publishes itself (more reliable than reading menus) ----------
const RECENT_DAYS = 150;
const SEARCH_TERMS = ['รับสมัคร', 'สอบแข่งขัน', 'คัดเลือก'];
// Feed titles are clean, so a shorter title is fine here than for menu links.
const feedRule = (l) => new RegExp(DEFAULT_INCLUDE).test(l.text) && !DEFAULT_EXCLUDE.test(l.text) && !EXCLUDE_URL.test(l.url) && l.text.length >= 12;

/** The WordPress REST root and RSS feeds a page advertises in its <head>. */
export function feedHints(html, baseUrl) {
  const $ = cheerio.load(html);
  const abs = (h) => { try { return h ? new URL(h, baseUrl).href : null; } catch { return null; } };
  return {
    wpApi: abs($('link[rel="https://api.w.org/"]').attr('href')),
    rss: $('link[rel="alternate"][type*="rss"], link[rel="alternate"][type*="atom"]').map((_, el) => abs($(el).attr('href'))).get().filter(Boolean).slice(0, 2),
  };
}

const wpUrl = (apiRoot, route, params) => {
  const u = new URL(apiRoot);
  if (u.searchParams.has('rest_route')) u.searchParams.set('rest_route', `/${route}`);
  else u.pathname = `${u.pathname.replace(/\/?$/, '/')}${route}`;
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  return u.href;
};
const wpPostsUrl = (apiRoot, term) => {
  const u = new URL(wpUrl(apiRoot, 'wp/v2/posts', {}));
  u.searchParams.set('search', term);
  u.searchParams.set('per_page', '30');
  u.searchParams.set('_fields', 'link,title,date');
  return u.href;
};
const plain = (html) => cheerio.load(`<p>${html || ''}</p>`)('p').text().replace(/\s+/g, ' ').trim();

/** WordPress sites (many ministries and departments) answer a public post search. */
export async function wordpressNotices(apiRoot) {
  const out = new Map();
  const since = Date.now() - RECENT_DAYS * 86400000;
  for (const term of SEARCH_TERMS) {
    let posts;
    try { posts = JSON.parse((await politeFetch(wpPostsUrl(apiRoot, term), { accept: 'application/json' })).buffer.toString('utf8')); } catch { break; }
    if (!Array.isArray(posts)) break;
    for (const p of posts) {
      const item = { text: plain(p.title?.rendered), url: p.link };
      if (!item.url || !item.text || (p.date && Date.parse(p.date) < since)) continue;
      if (feedRule(item)) out.set(item.url, item);
    }
  }
  return [...out.values()];
}

/** Every recent post in one WordPress category (e.g. a province's "ข่าวสมัครงาน" section). */
export async function wordpressCategory(apiRoot, slug) {
  const cats = JSON.parse((await politeFetch(wpUrl(apiRoot, 'wp/v2/categories', { slug, _fields: 'id' }), { accept: 'application/json' })).buffer.toString('utf8'));
  if (!Array.isArray(cats) || !cats[0]?.id) return [];
  const since = Date.now() - RECENT_DAYS * 86400000;
  const posts = JSON.parse((await politeFetch(wpUrl(apiRoot, 'wp/v2/posts', { categories: String(cats[0].id), per_page: '60', _fields: 'link,title,date' }), { accept: 'application/json' })).buffer.toString('utf8'));
  if (!Array.isArray(posts)) return [];
  // Everything in a jobs category counts; only results/procurement/cancellations are dropped.
  return posts.map((p) => ({ text: plain(p.title?.rendered), url: p.link, date: p.date }))
    .filter((l) => l.url && l.text && !(l.date && Date.parse(l.date) < since) && !DEFAULT_EXCLUDE.test(l.text) && !EXCLUDE_URL.test(l.url));
}

async function rssNotices(feeds) {
  const out = [];
  for (const f of feeds) {
    try {
      const { buffer } = await politeFetch(f, { accept: 'application/rss+xml, application/xml' });
      for (const it of parseRss(buffer.toString('utf8'), { maxItems: 50 })) {
        const item = { text: it.title, url: it.url };
        if (feedRule(item)) out.push(item);
      }
    } catch { /* feed missing or blocked */ }
  }
  return out;
}

/**
 * Crawl an "auto" source:
 *  1. the agency's own feeds: WordPress post search and RSS (clean titles + dates)
 *  2. the page itself + up to 3 recruitment-section pages (MiniMax picks the notices)
 */
export async function crawlAuto(source, { useAi = aiEnabled(), maxItems = 40 } = {}) {
  const start = await politeFetch(source.url, { accept: 'text/html' });
  const html = start.buffer.toString('utf8');
  const notices = new Map();
  const add = (list, via) => { for (const l of list) if (!notices.has(l.url)) notices.set(l.url, { ...l, via }); };

  const hints = feedHints(html, start.finalUrl);
  const category = decodeURIComponent(new URL(start.finalUrl).pathname).match(/\/category\/([^/]+)\/?$/)?.[1];
  if (hints.wpApi && category) add(await wordpressCategory(hints.wpApi, encodeURIComponent(category).toLowerCase()).catch(() => []), 'category');
  if (hints.wpApi) add(await wordpressNotices(hints.wpApi).catch(() => []), 'wordpress');
  if (hints.rss.length) add(await rssNotices(hints.rss), 'rss');

  const first = await pick(harvestLinks(html, start.finalUrl), source.name, useAi);
  add(first.notices, 'page');
  for (const hub of first.hubs) {
    if (hub.url === start.finalUrl || notices.has(hub.url)) continue;
    try {
      const page = await politeFetch(hub.url, { accept: 'text/html' });
      if (!/html/i.test(page.contentType)) continue;
      const second = await pick(harvestLinks(page.buffer.toString('utf8'), page.finalUrl), source.name, useAi);
      add(second.notices, 'section');
    } catch { /* one broken section should not stop the rest */ }
  }
  const items = [...notices.values()].slice(0, maxItems);
  return { items: items.map((l) => ({ title: l.text, url: l.url })), ai: first.ai, via: [...new Set(items.map((l) => l.via))] };
}

export function parseRss(xml, cfg) {
  const $ = cheerio.load(xml, { xmlMode: true });
  const include = new RegExp(cfg.include || DEFAULT_INCLUDE);
  const items = [];
  $('item, entry').each((_, el) => {
    const $el = $(el);
    const title = $el.find('title').first().text().trim();
    const url = $el.find('link').first().text().trim() || $el.find('link').first().attr('href');
    if (title && url && include.test(title)) items.push({ title, url });
  });
  return items.slice(0, cfg.maxItems || 30);
}

/** Discover new notices from one source and queue them. */
export async function scrapeSource(source, opts = {}) {
  const cfg = parseJson(source.config, {});
  let items = [];
  if (source.type === 'html') {
    const listUrl = cfg.listUrl || source.url;
    const { buffer, finalUrl } = await politeFetch(listUrl, { accept: 'text/html' });
    items = parseHtmlList(buffer.toString('utf8'), finalUrl, cfg);
  } else if (source.type === 'rss') {
    const { buffer } = await politeFetch(source.url, { accept: 'application/rss+xml, application/xml' });
    items = parseRss(buffer.toString('utf8'), cfg);
  } else if (source.type === 'auto') {
    items = (await crawlAuto(source, opts)).items;
  } else {
    return { found: 0, created: 0 };
  }
  let created = 0;
  for (const it of items) {
    const r = await enqueuePosting({ sourceId: source.id, url: it.url, title: it.title });
    if (r.created) created++;
  }
  await db('sources').where({ id: source.id }).update({ last_run_at: now(), last_status: `ok: พบ ${items.length} ใหม่ ${created}` });
  return { found: items.length, created };
}
