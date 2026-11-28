// Polite HTTP fetcher for scraping: identifies itself, obeys robots.txt, rate-limits per host.
import { config } from '../config.js';
import { sleep } from '../lib/util.js';

const lastHit = new Map();
const robotsCache = new Map();
const MAX_BYTES = 15 * 1024 * 1024;

export function parseRobots(txt, agent = '*') {
  const groups = [];
  let cur = null;
  for (const raw of String(txt).split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const val = m[2].trim();
    if (key === 'user-agent') {
      if (!cur || cur.rules.length) groups.push((cur = { agents: [], rules: [] }));
      cur.agents.push(val.toLowerCase());
    } else if ((key === 'disallow' || key === 'allow') && cur) {
      cur.rules.push({ allow: key === 'allow', path: val });
    }
  }
  const a = agent.toLowerCase();
  const group = groups.find((g) => g.agents.some((x) => x !== '*' && a.includes(x))) || groups.find((g) => g.agents.includes('*'));
  return group ? group.rules.filter((r) => r.path) : [];
}

// robots.txt patterns support "*" (any characters) and a trailing "$" (end of URL), per RFC 9309.
const patternCache = new Map();
function robotsPattern(path) {
  if (!patternCache.has(path)) {
    const anchored = path.endsWith('$');
    const body = (anchored ? path.slice(0, -1) : path).split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
    patternCache.set(path, new RegExp(`^${body}${anchored ? '$' : ''}`));
  }
  return patternCache.get(path);
}

/** Longest matching rule wins; on a tie, Allow wins. `target` is the path plus query string. */
export function isAllowed(rules, target) {
  let best = null;
  for (const r of rules) {
    if (!robotsPattern(r.path).test(target)) continue;
    if (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow)) best = r;
  }
  return !best || best.allow;
}

async function robotsAllows(url) {
  const u = new URL(url);
  if (!robotsCache.has(u.origin)) {
    let rules = [];
    try {
      const res = await fetch(`${u.origin}/robots.txt`, { headers: { 'User-Agent': config.scraper.userAgent }, signal: AbortSignal.timeout(10_000) });
      if (res.ok) rules = parseRobots(await res.text(), config.scraper.userAgent.split('/')[0]);
    } catch { /* unreachable robots.txt => no rules */ }
    robotsCache.set(u.origin, rules);
  }
  return isAllowed(robotsCache.get(u.origin), u.pathname + u.search);
}

/** Fetch a URL politely. Returns { buffer, contentType, finalUrl }. */
export async function politeFetch(url, { accept = '*/*' } = {}) {
  const u = new URL(url);
  if (!['http:', 'https:'].includes(u.protocol)) throw new Error('รองรับเฉพาะ http/https');
  if (!(await robotsAllows(url))) throw new Error(`robots.txt ไม่อนุญาต: ${url}`);

  const wait = (lastHit.get(u.host) || 0) + config.scraper.delayMs - Date.now();
  if (wait > 0) await sleep(wait);
  lastHit.set(u.host, Date.now());

  const res = await fetch(url, {
    headers: { 'User-Agent': config.scraper.userAgent, Accept: accept, 'Accept-Language': 'th,en;q=0.8' },
    redirect: 'follow',
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  const len = Number(res.headers.get('content-length') || 0);
  if (len > MAX_BYTES) throw new Error('ไฟล์ใหญ่เกินไป');
  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length > MAX_BYTES) throw new Error('ไฟล์ใหญ่เกินไป');
  return { buffer, contentType: res.headers.get('content-type') || '', finalUrl: res.url || url };
}
