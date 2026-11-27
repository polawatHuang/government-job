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

const DEFAULT_INCLUDE = 'รับสมัคร|สอบแข่งขัน|คัดเลือก|สรรหา|จ้างเหมา|พนักงานราชการ|ลูกจ้าง';

export function parseHtmlList(html, baseUrl, cfg) {
  const $ = cheerio.load(html);
  const include = new RegExp(cfg.include || DEFAULT_INCLUDE);
  const exclude = cfg.exclude ? new RegExp(cfg.exclude) : /รายชื่อผู้มีสิทธิ|ประกาศผล|ผลการสอบ|ยกเลิก/;
  const items = [];
  $(cfg.itemSelector || 'a').each((_, el) => {
    const $el = $(el);
    const $a = cfg.itemSelector ? $el.find(cfg.linkSelector || 'a').first() : $el;
    const href = $a.attr('href');
    if (!href) return;
    const title = (cfg.titleSelector ? $el.find(cfg.titleSelector).first().text() : $a.text()).replace(/\s+/g, ' ').trim();
    if (!title || !include.test(title) || exclude.test(title)) return;
    try { items.push({ title, url: new URL(href, baseUrl).href }); } catch { /* bad href */ }
  });
  const seen = new Set();
  return items.filter((i) => !seen.has(i.url) && seen.add(i.url)).slice(0, cfg.maxItems || 30);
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
export async function scrapeSource(source) {
  const cfg = parseJson(source.config, {});
  let items = [];
  if (source.type === 'html') {
    const listUrl = cfg.listUrl || source.url;
    const { buffer, finalUrl } = await politeFetch(listUrl, { accept: 'text/html' });
    items = parseHtmlList(buffer.toString('utf8'), finalUrl, cfg);
  } else if (source.type === 'rss') {
    const { buffer } = await politeFetch(source.url, { accept: 'application/rss+xml, application/xml' });
    items = parseRss(buffer.toString('utf8'), cfg);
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
