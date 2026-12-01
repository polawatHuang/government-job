// ข่าวสาร: seeded posts, public list/page (SEO), admin CRUD, safe Markdown, key-date countdown.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { useTestDb } from './_testdb.js';

await useTestDb('news', { ADMIN_EMAILS: 'admin@example.test', SMTP_HOST: '', APP_URL: 'https://site.test' });

const { db } = await import('../server/db.js');
const { createApp } = await import('../server/app.js');
const { eventState } = await import('../server/services/news.js');
const { renderMarkdown } = await import('../server/lib/markdown.js');

let server; let base; const jars = {};
before(async () => {
  await db.migrate.latest({ directory: path.resolve('db/migrations'), loadExtensions: ['.js'] });
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  for (const [who, email] of [['admin', 'admin@example.test'], ['member', 'member@example.test']]) {
    await call(who, 'POST', '/api/auth/register', { email, password: 'test-pass-123', display_name: who, accept_terms: true, consents: {} });
  }
});
after(async () => { server?.close(); await db.destroy(); });

async function call(who, method, url, body) {
  const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch', ...(jars[who] ? { Cookie: jars[who] } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get('set-cookie');
  if (set) jars[who] = set.split(';')[0];
  const ct = res.headers.get('content-type') || '';
  return { status: res.status, json: ct.includes('json') ? await res.json() : null, text: ct.includes('json') ? null : await res.text() };
}

test('key-date countdown: upcoming, open (days left), last day, ended', () => {
  const p = { event_start: '2026-12-01', event_end: '2027-01-03' };
  assert.deepEqual(eventState(p, '2026-11-28'), { state: 'upcoming', days: 3 });
  assert.deepEqual(eventState(p, '2026-12-01'), { state: 'open', days: 33 });
  assert.deepEqual(eventState(p, '2027-01-03'), { state: 'open', days: 0 });
  assert.deepEqual(eventState(p, '2027-01-04'), { state: 'ended', days: 0 });
  assert.equal(eventState({}, '2026-12-01'), null);
});

test('Markdown is escaped and only safe links are kept', () => {
  const html = renderMarkdown('## หัวข้อ\n- **ตัวหนา** <script>alert(1)</script>\n[ok](https://job3.ocsc.go.th) [bad](javascript:alert(1)) [site](/exam.html)\n> หมายเหตุ');
  assert.match(html, /<h2>หัวข้อ<\/h2>/);
  assert.match(html, /<strong>ตัวหนา<\/strong> &lt;script&gt;/);
  assert.match(html, /<a href="https:\/\/job3\.ocsc\.go\.th" target="_blank" rel="noopener">ok<\/a>/);
  assert.match(html, /<a href="\/exam\.html">site<\/a>/);
  assert.doesNotMatch(html, /href="javascript/);
  assert.match(html, /class="news-note"/);
});

test('the two seeded posts are public; the registration post is pinned first with its dates', async () => {
  const r = await call(null, 'GET', '/api/news');
  assert.equal(r.status, 200);
  const items = r.json.data.items;
  assert.deepEqual(items.map((n) => n.slug), ['ocsc-2570-advance-registration', 'ocsc-2570-exam-structure-estimate']);
  assert.equal(items[0].pinned, true);
  assert.equal(items[0].event_start, '2026-12-01');
  assert.equal(items[0].event_end, '2027-01-03');
  assert.equal(items[0].source_url, 'https://job3.ocsc.go.th');
  assert.equal(items[0].body, undefined, 'list has no bodies');
  assert.deepEqual((await call(null, 'GET', '/api/news?category=tips')).json.data.items.map((n) => n.slug), ['ocsc-2570-exam-structure-estimate']);
  const one = await call(null, 'GET', '/api/news/ocsc-2570-advance-registration');
  assert.match(one.json.data.body_html, /ไม่ใช่การสมัครสอบจริง/);
});

test('post pages are server-rendered for search engines, with NewsArticle data', async () => {
  const r = await call(null, 'GET', '/news/ocsc-2570-advance-registration');
  assert.equal(r.status, 200);
  assert.match(r.text, /<title>ลงทะเบียนล่วงหน้าสอบภาค ก\./);
  assert.match(r.text, /"@type":"NewsArticle"/);
  assert.match(r.text, /<link rel="canonical" href="https:\/\/site\.test\/news\/ocsc-2570-advance-registration">/);
  assert.match(r.text, /ไปที่เว็บไซต์ทางการ/);
  assert.match(r.text, /data-page="news-post"/);
  assert.equal((await call(null, 'GET', '/news/does-not-exist')).status, 404);
  const est = await call(null, 'GET', '/news/ocsc-2570-exam-structure-estimate');
  assert.match(est.text, /ประมาณการ/);
  assert.match(est.text, /เกณฑ์ผ่านแต่ละวิชา/);
  const map = await call(null, 'GET', '/sitemap.xml');
  assert.match(map.text, /https:\/\/site\.test\/news\/ocsc-2570-advance-registration/);
  assert.match(map.text, /https:\/\/site\.test\/news\.html/);
});

test('admins write drafts, publish, edit and delete; members cannot', async () => {
  const draft = { title: 'ประกาศรับสมัครสอบภาค ก. ปี 2570', category: 'exam', body: '## รายละเอียด\n- รอประกาศจากสำนักงาน ก.พ.', status: 'draft', pinned: false };
  assert.equal((await call('member', 'POST', '/api/admin/news', draft)).status, 403);
  assert.equal((await call('admin', 'POST', '/api/admin/news', { ...draft, source_url: 'http://insecure.example' })).status, 400);
  assert.equal((await call('admin', 'POST', '/api/admin/news', { ...draft, event_start: '2027-02-01', event_end: '2027-01-01' })).status, 400);
  const c = await call('admin', 'POST', '/api/admin/news', { ...draft, slug: 'ocsc-2570-apply' });
  assert.equal(c.status, 201);
  assert.equal((await call(null, 'GET', '/api/news/ocsc-2570-apply')).status, 404, 'drafts are hidden');
  assert.equal((await call(null, 'GET', '/news/ocsc-2570-apply')).status, 404);
  const list = (await call('admin', 'GET', '/api/admin/news')).json.data;
  const row = list.find((p) => p.slug === 'ocsc-2570-apply');
  assert.equal(row.body, draft.body, 'admins get the full text of drafts');
  const u = await call('admin', 'PUT', `/api/admin/news/${row.id}`, { ...draft, status: 'published', pinned: true, event_label: 'รับสมัครสอบ', event_start: '2027-01-10', event_end: '2027-01-31' });
  assert.equal(u.status, 200);
  assert.equal(u.json.data.status, 'published');
  assert.equal((await call(null, 'GET', '/news/ocsc-2570-apply')).status, 200);
  const pub = (await call(null, 'GET', '/api/news')).json.data.items;
  assert.ok(pub.slice(0, 2).every((p) => p.pinned), 'pinned posts first');
  // Two posts with the same title get distinct slugs.
  const d2 = await call('admin', 'POST', '/api/admin/news', { ...draft, slug: 'ocsc-2570-apply' });
  assert.equal(d2.json.data.slug, 'ocsc-2570-apply-2');
  assert.equal((await call('admin', 'DELETE', `/api/admin/news/${row.id}`)).status, 200);
  assert.equal((await call(null, 'GET', '/news/ocsc-2570-apply')).status, 404);
  assert.ok(await db('audit_log').where({ action: 'news_delete' }).first());
});
