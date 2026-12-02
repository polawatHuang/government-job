// E2E: หน้า admin — เมนูซ้ายแบ่งหมวด, ลิ้นชักบนมือถือ, ลิงก์ของแต่ละเมนู (docs/changes/admin-dashboard-redesign)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startServer } from './_server.js';

const ADMIN = 'admin-e2e@example.test';
// หมวดและเมนูตามตาราง "โครงเมนู" ใน spec
const MENU = [
  ['ภาพรวม', [['home', 'งานที่ต้องทำ']]],
  ['ประกาศงาน', [['postings', 'ตรวจประกาศ'], ['harvest', 'ดึงประกาศอัตโนมัติ'], ['add', 'เพิ่มจาก URL/PDF'], ['sources', 'แหล่งข้อมูล']]],
  ['เนื้อหา', [['questions', 'ข้อสอบ'], ['news', 'ข่าวสาร'], ['legal', 'คลังกฎหมาย']]],
  ['ผู้ใช้และบริการ', [['line', 'แชต LINE'], ['community', 'ชุมชนเรื่องเล่า'], ['payments', 'การชำระเงิน']]],
  ['ระบบ', [['system', 'การใช้ AI และ Cron'], ['settings', 'ตั้งค่า API']]],
];

let srv; let browser; let cookie;
const errors = [];
before(async () => {
  srv = await startServer({ ADMIN_EMAILS: ADMIN });
  const r = await fetch(`${srv.base}/api/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' }, body: JSON.stringify({ email: ADMIN, password: 'test-pass-123', display_name: 'admin', accept_terms: true, consents: {} }) });
  cookie = r.headers.get('set-cookie').split(';')[0];
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); srv?.stop(); });

async function open(phone = false) {
  const ctx = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 900 } });
  const [name, value] = [cookie.split('=')[0], cookie.split('=').slice(1).join('=')];
  await ctx.addCookies([{ name, value, url: srv.base }]);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { if (!/Transition was aborted/.test(e.message)) errors.push(e.message); });
  page.on('dialog', (d) => d.dismiss());
  return page;
}
// รอให้หน้าของเมนูนั้นโหลดเสร็จ (shell บอกด้วย data-admin-ready)
const ready = (page, id) => page.waitForFunction((x) => document.body.dataset.adminReady === x, id, { timeout: 15000 });
const hash = (page) => page.evaluate(() => location.hash);
const noHScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

test('PC: เมนูซ้ายมี 5 หมวด 13 เมนู เปิดได้ทุกเมนู และเมนูที่เปิดอยู่มี aria-current', async () => {
  const page = await open();
  await page.goto(`${srv.base}/admin.html`);
  await ready(page, 'home');
  assert.equal(await hash(page), '#home');
  const nav = page.locator('nav#admin-nav');
  assert.ok(await nav.isVisible());
  assert.deepEqual(await nav.locator('.admin-nav__group-title').allTextContents(), MENU.map(([g]) => g));
  assert.equal(await page.locator('.admin-tabs').count(), 0, 'แถวปุ่ม 14 ปุ่มเดิมต้องหายไป');
  for (const [, items] of MENU) {
    for (const [id, label] of items) {
      await nav.locator(`a[href="#${id}"]`).click();
      await ready(page, id);
      assert.match(await hash(page), new RegExp(`^#${id}(/|$)`));
      assert.equal(await nav.locator('[aria-current="page"]').getAttribute('href'), `#${id}`);
      assert.equal((await page.locator('#admin-title').textContent()).trim(), label);
      assert.equal(await page.locator('#harvest').isVisible(), id === 'harvest', `การ์ดดึงประกาศ (${id})`);
      assert.equal(await page.locator('#add-form').isVisible(), id === 'add', `ฟอร์มเพิ่มประกาศ (${id})`);
    }
  }
  assert.equal(await nav.locator('a[href="#line"] #line-badge').count(), 1, 'ตัวเลขแชต LINE อยู่ข้างเมนู');
  await page.context().close();
});

test('ตรวจประกาศ: ปุ่มสถานะ 5 แบบอยู่ในหน้า ค่าเริ่มต้นคือรอตรวจ และมีลิงก์ของตัวเอง', async () => {
  const page = await open();
  await page.goto(`${srv.base}/admin.html#postings`);
  await ready(page, 'postings');
  const chips = page.locator('[data-posting-status]');
  assert.deepEqual(await chips.evaluateAll((els) => els.map((e) => e.dataset.postingStatus)), ['needs_review', 'pending', 'error', 'published', 'rejected']);
  assert.equal(await page.locator('[data-posting-status][aria-pressed="true"]').getAttribute('data-posting-status'), 'needs_review');
  await page.click('[data-posting-status="published"]');
  await page.waitForFunction(() => location.hash === '#postings/published');
  // ยังอยู่หน้า postings เหมือนเดิม จึงรอให้ปุ่มที่เลือกเปลี่ยนจริง (data-admin-ready ของรอบก่อนยังเป็น postings)
  await page.waitForSelector('[data-posting-status="published"][aria-pressed="true"]');
  assert.equal(await page.locator('[data-posting-status][aria-pressed="true"]').getAttribute('data-posting-status'), 'published');
  await page.context().close();
});

test('ลิงก์เดิมยังพาไปหน้าเดิม และไม่มี hash ไปหน้าแรก', async () => {
  const page = await open();
  const cases = [['', '#home', 'home'], ['#settings', '#settings', 'settings'], ['#questions', '#questions', 'questions'], ['#line', '#line', 'line'],
    ['#news', '#news', 'news'], ['#legal', '#legal', 'legal'], ['#payments', '#payments', 'payments'], ['#community', '#community', 'community'],
    ['#sources', '#sources', 'sources'], ['#system', '#system', 'system'],
    ['#needs_review', '#postings/needs_review', 'postings'], ['#pending', '#postings/pending', 'postings'], ['#error', '#postings/error', 'postings'],
    ['#published', '#postings/published', 'postings'], ['#rejected', '#postings/rejected', 'postings'], ['#nonsense', '#home', 'home']];
  for (const [from, to, id] of cases) {
    await page.goto(`${srv.base}/about:blank`.replace('/about:blank', '/404.html'));
    await page.goto(`${srv.base}/admin.html${from}`);
    await ready(page, id);
    assert.equal(await hash(page), to, from || '(ไม่มี hash)');
  }
  await page.context().close();
});

test('ปุ่มย้อนกลับและเดินหน้าของเบราว์เซอร์สลับเมนูได้ถูก', async () => {
  const page = await open();
  await page.goto(`${srv.base}/admin.html`);
  await ready(page, 'home');
  await page.click('nav#admin-nav a[href="#questions"]'); await ready(page, 'questions');
  await page.click('nav#admin-nav a[href="#news"]'); await ready(page, 'news');
  await page.goBack(); await ready(page, 'questions');
  assert.equal(await hash(page), '#questions');
  assert.equal(await page.locator('nav#admin-nav [aria-current="page"]').getAttribute('href'), '#questions');
  await page.goBack(); await ready(page, 'home');
  await page.goForward(); await ready(page, 'questions');
  assert.equal((await page.locator('#admin-title').textContent()).trim(), 'ข้อสอบ');
  await page.context().close();
});

test('มือถือ: ☰ เปิดลิ้นชัก ปิดได้ด้วยการกดเมนู Esc และพื้นหลัง และไม่เลื่อนแนวนอนที่ 390px', async () => {
  const page = await open(true);
  await page.goto(`${srv.base}/admin.html`);
  await ready(page, 'home');
  const nav = page.locator('nav#admin-nav');
  const toggle = page.locator('#admin-menu-btn');
  assert.equal(await nav.isVisible(), false, 'ลิ้นชักปิดอยู่ตอนเปิดหน้า');
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
  await toggle.click();
  await nav.waitFor({ state: 'visible' });
  assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
  await nav.locator('a[href="#settings"]').click();
  await ready(page, 'settings');
  await nav.waitFor({ state: 'hidden' });
  await toggle.click(); await nav.waitFor({ state: 'visible' });
  await page.keyboard.press('Escape');
  await nav.waitFor({ state: 'hidden' });
  await toggle.click(); await nav.waitFor({ state: 'visible' });
  await page.locator('#admin-backdrop').click({ position: { x: 370, y: 400 } });
  await nav.waitFor({ state: 'hidden' });
  for (const id of ['home', 'postings', 'harvest', 'add', 'questions', 'line', 'payments', 'settings']) {
    await page.goto(`${srv.base}/admin.html#${id}`);
    await ready(page, id);
    assert.ok(await noHScroll(page), `เลื่อนแนวนอนที่ #${id}`);
  }
  await page.context().close();
});


// ---------------- ใบ 02: หน้าแรก "งานที่ต้องทำ" ----------------
import Database from 'better-sqlite3';

const sql = (q, ...args) => { const d = new Database(srv.env.DB_FILE); try { return d.prepare(q).run(...args); } finally { d.close(); } };
const overview = (page) => page.evaluate(async () => (await (await fetch('/api/admin/overview', { headers: { 'X-Requested-With': 'fetch' } })).json()).data);

test('หน้าแรก: ไม่มีงานค้างแสดง "วันนี้ไม่มีงานค้าง" และไม่มีตัวเลข 4 ช่องแบบเดิม', async () => {
  const page = await open();
  await page.goto(`${srv.base}/admin.html#home`);
  await ready(page, 'home');
  const todo = (await overview(page)).todo;
  assert.equal(Object.values(todo).reduce((a, b) => a + b, 0), 0, `ฐานข้อมูลตั้งต้นต้องไม่มีงานค้าง: ${JSON.stringify(todo)}`);
  assert.match(await page.locator('#tab-body').textContent(), /วันนี้ไม่มีงานค้าง/);
  assert.equal(await page.locator('#admin-kpis').count(), 0);
  assert.equal(await page.locator('.todo-card').count(), 10);
  assert.equal(await page.locator('.todo-card.is-zero').count(), 10);
  await page.context().close();
});

test('หน้าแรก: การ์ดงานค้างแสดงตัวเลขตรงกับข้อมูล และกดแล้วไปหน้าที่ถูก', async () => {
  const ts = new Date().toISOString().slice(0, 19).replace('T', ' ');
  for (let i = 1; i <= 2; i++) sql("INSERT INTO job_postings (slug, source_url, source_hash, title, status) VALUES (?, ?, ?, ?, 'needs_review')", `e2e-${i}`, `https://e2e.test/${i}`, `e2e-h${i}`, `ประกาศทดสอบ ${i}`);
  sql("INSERT INTO line_contacts (line_user_id, unread, handoff_at, last_message_at) VALUES ('Ue2e', 1, ?, ?)", ts, ts);
  const page = await open();
  await page.goto(`${srv.base}/admin.html#home`);
  await ready(page, 'home');
  const todo = (await overview(page)).todo;
  const card = (key) => page.locator(`.todo-card[data-todo="${key}"]`);
  for (const [key, n] of Object.entries(todo)) {
    assert.equal((await card(key).locator('.todo-card__count').textContent()).trim(), String(n), key);
    assert.equal(await card(key).evaluate((el) => el.classList.contains('is-zero')), n === 0, key);
  }
  assert.equal(todo.postings_review, 2);
  assert.equal(todo.line_handoff, 1);
  assert.doesNotMatch(await page.locator('#tab-body').textContent(), /วันนี้ไม่มีงานค้าง/);
  assert.match(await card('questions_review').textContent(), /ไม่มีงานค้าง/);
  const go = { postings_review: '#postings/needs_review', postings_error: '#postings/error', line_handoff: '#line', line_unread: '#line', payments_failed: '#payments',
    stories_pending: '#community', stories_verify: '#community', comments_pending: '#community', reports_open: '#community', questions_review: '#questions' };
  for (const [key, href] of Object.entries(go)) assert.equal(await card(key).getAttribute('href'), href, key);
  await card('postings_review').click();
  await ready(page, 'postings');
  assert.equal(await hash(page), '#postings/needs_review');
  assert.equal(await page.locator('table tbody tr').count(), 2);
  await page.context().close();
});

test('หน้าแรก: สถานะระบบ (AI, token วันนี้, ดึงประกาศล่าสุด, ระบบชำระเงิน) พร้อมลิงก์', async () => {
  const page = await open();
  await page.goto(`${srv.base}/admin.html#home`);
  await ready(page, 'home');
  const status = page.locator('.sys-status');
  const text = await status.textContent();
  assert.match(text, /AI[\s\S]*ยังไม่ตั้งค่า/);
  assert.match(text, /token วันนี้/);
  assert.match(text, /ดึงประกาศล่าสุด[\s\S]*ยังไม่เคยดึง/);
  assert.match(text, /ระบบชำระเงิน[\s\S]*ยังไม่ตั้งค่า/);
  for (const href of ['#settings', '#system', '#harvest']) assert.ok(await status.locator(`a[href="${href}"]`).count() >= 1, href);
  sql("INSERT INTO cron_runs (job, status, started_at, finished_at, message) VALUES ('harvest', 'error', ?, ?, ?)", '2026-12-01 09:00:00', '2026-12-01 09:05:00', JSON.stringify({ status: 'error', phase: 'done', started_at: '2026-12-01 09:00:00', log: ['เริ่ม', 'เข้าเว็บไม่ได้'] }));
  await page.reload();
  await ready(page, 'home');
  assert.match(await status.textContent(), /ล้มเหลว[\s\S]*เข้าเว็บไม่ได้/);
  await page.context().close();
});

test('ไม่มีข้อผิดพลาด JavaScript บนหน้า admin', () => assert.deepEqual(errors, []));
