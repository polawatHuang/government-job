// One-click nationwide harvest: link harvesting, MiniMax link picking, the background run.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { useTestDb } from './_testdb.js';

await useTestDb('harvest', {
  ADMIN_EMAILS: 'admin@example.test', MINIMAX_API_KEY: 'test-key', MINIMAX_BASE_URL: 'https://minimax.test/v1',
  SMTP_HOST: '', SCRAPER_DELAY_MS: '0', GEOCODER_URL: 'https://geo.test/search',
});

const { db } = await import('../server/db.js');
const { createApp } = await import('../server/app.js');
const { harvestLinks, crawlAuto } = await import('../server/services/scraper.js');
const { catalogRows } = await import('../server/services/source-catalog.js');
const CATALOG = [...new Set(catalogRows().map((r) => r.url))];

const realFetch = globalThis.fetch;
let server;
let base;
let cookie = '';
const aiCalls = [];
// The agency home page can be held open so a harvest is provably still running (no timing guesses).
let siteGate = Promise.resolve();

const HOME = `<html><body>
  <nav><a href="/">หน้าแรก</a><a href="/news/jobs">ข่าวรับสมัครงาน</a><a href="https://other.test/x">เว็บอื่น</a></nav>
  <a href="/p/1">ประกาศรับสมัครสอบแข่งขันเพื่อบรรจุเป็นข้าราชการ ตำแหน่งนักวิชาการคอมพิวเตอร์</a>
</body></html>`;
const JOBS = `<html><body>
  <a href="/p/2">ประกาศรับสมัครบุคคลเพื่อเลือกสรรเป็นพนักงานราชการทั่วไป ตำแหน่งเจ้าพนักงานธุรการ</a>
  <a href="/p/3">ประกาศรายชื่อผู้มีสิทธิสอบ ตำแหน่งนิติกร</a>
  <a href="/p/4">ประกวดราคาจ้างเหมาบริการรักษาความปลอดภัย ด้วยวิธีประกวดราคาอิเล็กทรอนิกส์</a>
  <a href="/p/1#top">ประกาศรับสมัครสอบแข่งขันเพื่อบรรจุเป็นข้าราชการ ตำแหน่งนักวิชาการคอมพิวเตอร์</a>
</body></html>`;
const NOTICE = (n) => `<html><head><title>ประกาศ ${n}</title></head><body><p>ประกาศรับสมัคร ตำแหน่งที่ ${n} อัตราว่าง 2 อัตรา เงินเดือน 15,000 บาท รับสมัครตั้งแต่วันที่ 1 ธันวาคม 2569 ถึง 15 ธันวาคม 2569 ${'รายละเอียดคุณสมบัติผู้สมัคร '.repeat(20)}</p></body></html>`;

const html = (body, status = 200) => new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8' } });
const aiReply = (content) => new Response(JSON.stringify({ choices: [{ message: { content } }], usage: { total_tokens: 10 }, base_resp: { status_code: 0 } }), { status: 200, headers: { 'content-type': 'application/json' } });

before(async () => {
  await db.migrate.latest({ directory: path.resolve('db/migrations'), loadExtensions: ['.js'] });
  await db('provinces').insert({ code: '10', name_th: 'กรุงเทพมหานคร', name_en: 'Bangkok', region: 'central', lat: 13.75, lng: 100.5 }).catch(() => {});
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (u.startsWith('http://127.0.0.1')) return realFetch(url, opts);
    if (u.startsWith('https://minimax.test')) {
      const body = JSON.parse(opts.body);
      const prompt = body.messages.map((m) => m.content).join('\n');
      aiCalls.push(prompt.includes('คัดลิงก์') ? 'pick' : 'extract');
      if (prompt.includes('คัดลิงก์')) {
        // Pick by the same judgement a person would: recruitment notices vs. the jobs section.
        const lines = prompt.split('\n').filter((l) => /^\d+ \| /.test(l));
        const notices = lines.filter((l) => /ประกาศรับสมัคร/.test(l)).map((l) => Number(l.split(' | ')[0]));
        const hubs = lines.filter((l) => /ข่าวรับสมัครงาน/.test(l)).map((l) => Number(l.split(' | ')[0]));
        return aiReply(JSON.stringify({ notices, hubs }));
      }
      return aiReply(JSON.stringify({
        is_job_posting: true, confidence: 0.9, title: 'ประกาศรับสมัคร', position: 'เจ้าพนักงานธุรการ', agency: 'กรมทดสอบ',
        job_type: 'government_employee', apply_start: '2026-12-01', apply_end: '2026-12-15', vacancies: 2, summary: 'สรุป',
      }));
    }
    if (u === 'https://agency.test/robots.txt') return html('User-agent: *\nDisallow: /private', 200);
    if (u === 'https://agency.test/') { await siteGate; return html(HOME); }
    if (u === 'https://agency.test/news/jobs') return html(JOBS);
    const m = u.match(/^https:\/\/agency\.test\/p\/(\d)$/);
    if (m) return html(NOTICE(m[1]));
    return new Response('unavailable', { status: 503 }); // every real catalog site is offline in tests
  };
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  const r = await realFetch(`${base}/api/auth/register`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
    body: JSON.stringify({ email: 'admin@example.test', password: 'pass-12345', display_name: 'Admin', accept_terms: true, consents: {} }),
  });
  cookie = r.headers.get('set-cookie').split(';')[0];
});
after(async () => { globalThis.fetch = realFetch; server?.close(); await db.destroy(); });

const call = async (method, url) => {
  const r = await realFetch(base + url, { method, headers: { Cookie: cookie, 'X-Requested-With': 'fetch' } });
  return { status: r.status, json: await r.json() };
};

test('harvestLinks keeps same-site links only, without fragments or duplicates', () => {
  const links = harvestLinks(JOBS + HOME, 'https://agency.test/news/jobs');
  assert.ok(links.every((l) => l.url.startsWith('https://agency.test/')));
  assert.equal(links.filter((l) => l.url === 'https://agency.test/p/1').length, 1);
});

test('keyword fallback follows the jobs section and skips results and procurement', async () => {
  const r = await crawlAuto({ name: 'กรมทดสอบ', url: 'https://agency.test/' }, { useAi: false });
  assert.deepEqual(r.items.map((i) => i.url).sort(), ['https://agency.test/p/1', 'https://agency.test/p/2']);
  assert.equal(r.ai, false);
});

test('one click: crawls every source, MiniMax picks links and reads the new notices', async () => {
  await db('sources').insert({ name: 'กรมทดสอบ', type: 'auto', url: 'https://agency.test/', config: '{}', enabled: true });
  let release;
  siteGate = new Promise((r) => { release = r; });
  const start = await call('POST', '/api/admin/harvest');
  assert.equal(start.status, 202);
  assert.equal(start.json.data.status, 'running');
  const second = await call('POST', '/api/admin/harvest');
  const first = await db('cron_runs').where({ id: start.json.data.id }).first();
  assert.equal(second.json.data.id, start.json.data.id, `a second click joins the running harvest (first run: ${JSON.stringify(first)})`);
  release();

  let run;
  for (let i = 0; i < 200; i++) {
    run = (await call('GET', '/api/admin/harvest')).json.data;
    if (run.status !== 'running') break;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.equal(run.status, 'ok', JSON.stringify(run.log));
  assert.equal(run.sources_total, CATALOG.length + 1, 'starter catalog was added');
  // Samut Prakan: the province's job-news hub and every agency with a website, crawled before the rest.
  const { SAMUT_PRAKAN } = await import('../server/services/catalog-samutprakan.js');
  assert.equal(run.province_total, SAMUT_PRAKAN.length + 1);
  assert.equal(run.province_done, run.province_total);
  const order = (await db('sources').where({ enabled: true }).whereIn('type', ['auto']).orderBy([{ column: 'priority', order: 'desc' }, { column: 'id' }]).select('province_code', 'priority'));
  assert.equal(order[0].priority, 100, 'province job-news hub first');
  assert.ok(order.slice(0, SAMUT_PRAKAN.length + 1).every((r) => r.province_code === '11'), 'all Samut Prakan agencies before national sites');
  assert.equal(run.sources_failed, CATALOG.length, 'offline sites are reported, not fatal');
  assert.equal(run.created, 2);
  assert.equal(run.published, 2);
  assert.ok(aiCalls.includes('pick') && aiCalls.includes('extract'));
  const rows = await db('job_postings').orderBy('id').select('source_url', 'status');
  assert.deepEqual(rows.map((r) => [r.source_url, r.status]), [['https://agency.test/p/1', 'published'], ['https://agency.test/p/2', 'published']]);
  assert.equal(await db('job_locks').where({ name: 'scrape' }).first(), undefined, 'lock released');
});

test('only admins can start a harvest', async () => {
  const r = await realFetch(`${base}/api/admin/harvest`, { method: 'POST', headers: { 'X-Requested-With': 'fetch' } });
  assert.equal(r.status, 401);
});

test('admin can stop a running harvest, and a stalled run is closed automatically', async () => {
  let release;
  siteGate = new Promise((r) => { release = r; });
  const start = await call('POST', '/api/admin/harvest');
  assert.equal(start.json.data.status, 'running');
  const stopped = await call('POST', '/api/admin/harvest/stop');
  assert.equal(stopped.json.data.status, 'error');
  assert.match(stopped.json.data.log.at(-1), /หยุดโดยผู้ดูแลระบบ/);
  release();
  await new Promise((r) => setTimeout(r, 300));
  assert.equal((await call('GET', '/api/admin/harvest')).json.data.status, 'error', 'workers do not resurrect a stopped run');

  // A run whose server process died: no heartbeat for minutes.
  const msg = JSON.stringify({ phase: 'crawl', started_ms: Date.now() - 6 * 60000, heartbeat_ms: Date.now() - 5 * 60000, log: [] });
  await db('cron_runs').insert({ job: 'harvest', status: 'running', message: msg });
  const stale = (await call('GET', '/api/admin/harvest')).json.data;
  assert.equal(stale.status, 'error');
  assert.match(stale.log.at(-1), /หยุดกลางคัน/);
  assert.equal((await call('POST', '/api/admin/harvest')).status, 202, 'can start again right away');
  for (let i = 0; i < 100 && (await call('GET', '/api/admin/harvest')).json.data.status === 'running'; i++) await new Promise((r) => setTimeout(r, 100));
});

test('"read the waiting notices" runs only the AI step, including earlier failures', async () => {
  for (let i = 0; i < 100 && (await call('GET', '/api/admin/harvest')).json.data?.status === 'running'; i++) await new Promise((r) => setTimeout(r, 100));
  await db('job_postings').insert([
    { slug: 'w1', title: 'ประกาศรับสมัคร ค้างอยู่', source_url: 'https://agency.test/p/5', source_hash: 'wait-1', status: 'pending' },
    { slug: 'w2', title: 'ประกาศรับสมัคร เคยพลาด', source_url: 'https://agency.test/p/6', source_hash: 'wait-2', status: 'error' },
  ]);
  assert.equal((await call('GET', '/api/admin/harvest')).json.data.waiting, 2);
  const r = await realFetch(`${base}/api/admin/harvest`, { method: 'POST', headers: { Cookie: cookie, 'X-Requested-With': 'fetch', 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: 'ai' }) });
  assert.equal(r.status, 202);
  let run;
  for (let i = 0; i < 200; i++) {
    run = (await call('GET', '/api/admin/harvest')).json.data;
    if (run.status !== 'running') break;
    await new Promise((res) => setTimeout(res, 100));
  }
  assert.equal(run.mode, 'ai');
  assert.equal(run.sources_done, 0, 'no sites were crawled');
  assert.equal(run.processed, 2);
  assert.equal(run.published, 2);
  assert.equal(run.waiting, 0);
});
