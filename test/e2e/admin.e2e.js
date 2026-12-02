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

// ---------------- ใบ 03: ตัวเลขงานค้างบนเมนู ----------------
const badge = (page, id) => page.locator(`nav#admin-nav a[href="#${id}"] .nav-badge`);
const badgeState = (page, id) => badge(page, id).evaluate((el) => (el.hidden ? null : { text: el.textContent.trim(), tone: el.dataset.tone, label: el.getAttribute('aria-label') }));
// นับคำขอ /api/admin/overview ที่หน้าเว็บส่ง
const countOverview = (page) => { const c = { n: 0 }; page.on('request', (r) => { if (r.url().endsWith('/api/admin/overview')) c.n++; }); return c; };

test('ตัวเลขงานค้างขึ้นข้างเมนูที่ถูก ด้วยสีที่ถูก และมี aria-label', async () => {
  // จากเทสต์ก่อนหน้า: ประกาศรอตรวจ 2, แชตรอเจ้าหน้าที่ 1 (ยังไม่อ่าน 1), รอบดึงประกาศล่าสุดล้มเหลว
  const page = await open();
  await page.goto(`${srv.base}/admin.html#home`);
  await ready(page, 'home');
  const postings = await badgeState(page, 'postings');
  assert.deepEqual([postings.text, postings.tone], ['2', 'warn']);
  assert.match(postings.label, /รอตรวจ 2 รายการ/);
  const line = await badgeState(page, 'line');
  assert.deepEqual([line.text, line.tone], ['1', 'danger']);
  assert.match(line.label, /รอเจ้าหน้าที่ 1 รายการ/);
  assert.deepEqual(await badgeState(page, 'harvest'), { text: '!', tone: 'danger', label: 'รอบดึงประกาศล่าสุดล้มเหลว' });
  for (const id of ['home', 'add', 'sources', 'questions', 'news', 'legal', 'community', 'payments', 'system', 'settings']) assert.equal(await badgeState(page, id), null, id);
  await page.context().close();
});

test('อัปเดตเองทุก 60 วินาทีขณะเปิดแท็บ หยุดเมื่อซ่อนแท็บ และอัปเดตทันทีเมื่อกลับมา', async () => {
  const page = await open();
  await page.clock.install();
  const req = countOverview(page);
  await page.goto(`${srv.base}/admin.html#news`);
  await ready(page, 'news');
  assert.equal(await badgeState(page, 'questions'), null);
  const cat = new Database(srv.env.DB_FILE).prepare('SELECT id FROM exam_categories LIMIT 1').get().id;
  sql("INSERT INTO questions (category_id, stem, choices, answer_index, source_type, content_hash, status) VALUES (?, 'โจทย์ E2E', '[\"1\",\"2\",\"3\",\"4\"]', 0, 'ai_generated', 'e2e-badge-q1', 'needs_review')", cat);
  const before = req.n;
  await page.clock.runFor(59000);
  assert.equal(req.n, before, 'ยังไม่ครบ 60 วินาที');
  await page.clock.runFor(2000);
  await page.waitForFunction(() => !document.querySelector('nav#admin-nav a[href="#questions"] .nav-badge').hidden);
  assert.deepEqual((await badgeState(page, 'questions')).text, '1');

  // ซ่อนแท็บ: ไม่ยิงคำขอเลย
  const setVisible = (v) => page.evaluate((visible) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (visible ? 'visible' : 'hidden') });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => !visible });
    document.dispatchEvent(new Event('visibilitychange'));
  }, v);
  await setVisible(false);
  const hiddenAt = req.n;
  await page.clock.runFor(5 * 60000);
  assert.equal(req.n, hiddenAt, 'ไม่ยิงคำขอขณะแท็บถูกซ่อน');
  await setVisible(true);
  await page.waitForTimeout(300);
  assert.equal(req.n, hiddenAt + 1, 'กลับมาแล้วอัปเดตทันที');
  await page.context().close();
});

test('เน็ตหลุด: เก็บตัวเลขเดิมไว้ ไม่ขึ้น error และลองใหม่รอบถัดไป', async () => {
  const page = await open();
  await page.clock.install();
  await page.goto(`${srv.base}/admin.html#news`);
  await ready(page, 'news');
  const before = await badgeState(page, 'postings');
  assert.ok(before);
  await page.route('**/api/admin/overview', (r) => r.abort('internetdisconnected'));
  await page.clock.runFor(61000);
  await page.waitForTimeout(300);
  assert.deepEqual(await badgeState(page, 'postings'), before);
  assert.equal(await page.locator('.toast').count(), 0, 'ไม่ขึ้นข้อความ error');
  await page.unroute('**/api/admin/overview');
  sql("UPDATE job_postings SET status = 'published' WHERE slug = 'e2e-1'");
  await page.clock.runFor(61000);
  await page.waitForFunction(() => document.querySelector('nav#admin-nav a[href="#postings"] .nav-badge').textContent.trim() === '1');
  await page.context().close();
});

test('หน้าแชต LINE กับตัวเลขบนเมนูตรงกัน', async () => {
  const page = await open();
  await page.goto(`${srv.base}/admin.html#line`);
  await ready(page, 'line');
  const o = await overview(page);
  const st = await badgeState(page, 'line');
  assert.equal(st.text, String(Math.max(o.todo.line_unread, o.todo.line_handoff)));
  assert.equal(st.tone, o.todo.line_handoff ? 'danger' : 'warn');
  await page.context().close();
});

test('มือถือ: ปุ่ม ☰ มีจุดบอกว่าในเมนูมีงานค้าง (สีแดงเมื่อมีคนรอ)', async () => {
  const page = await open(true);
  await page.goto(`${srv.base}/admin.html#home`);
  await ready(page, 'home');
  const btn = page.locator('#admin-menu-btn');
  assert.equal(await btn.getAttribute('data-dot'), 'danger');
  assert.match(await btn.getAttribute('aria-label'), /มีงานค้าง/);
  await page.context().close();
});

// ---------------- ใบ 04: ค้นหาเมนูและคำสั่งด้วย Ctrl+K ----------------
const palette = (page) => page.locator('#admin-cmdk');
const isOpen = (page) => palette(page).evaluate((d) => d.open);
const options = (page) => page.locator('#admin-cmdk [role="option"]');
const inView = (page, sel) => page.locator(sel).first().evaluate((el) => { const r = el.getBoundingClientRect(); return r.top < innerHeight && r.bottom > 0; });

test('Ctrl+K เปิดกล่องค้นหา พิมพ์ "ข่าว" แล้ว Enter ไปหน้าข่าวสาร โดยไม่เรียก server', async () => {
  const page = await open();
  await page.goto(`${srv.base}/admin.html#home`);
  await ready(page, 'home');
  await page.keyboard.press('Control+k');
  assert.equal(await isOpen(page), true);
  assert.equal(await palette(page).getAttribute('aria-label'), 'ค้นหาเมนูและคำสั่ง');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'admin-cmdk-input', 'เคอร์เซอร์อยู่ที่ช่องพิมพ์');
  const calls = []; page.on('request', (r) => { if (r.url().includes('/api/')) calls.push(r.url()); });
  await page.keyboard.type('ข่าว');
  assert.equal((await options(page).first().textContent()).includes('ข่าวสาร'), true);
  assert.deepEqual(calls, [], 'พิมพ์ค้นหาไม่เรียก server');
  await page.keyboard.press('Enter');
  await ready(page, 'news');
  assert.equal(await hash(page), '#news');
  assert.equal(await isOpen(page), false);
  await page.context().close();
});

test('ลูกศรขึ้นลงเลือกรายการ และพิมพ์ "slip" แล้วไปถึงกลุ่มตั้งค่าชำระเงิน', async () => {
  const page = await open();
  await page.goto(`${srv.base}/admin.html#home`);
  await ready(page, 'home');
  await page.keyboard.press('Control+k');
  await page.keyboard.type('slip');
  const labels = await options(page).allTextContents();
  assert.ok(labels.some((t) => t.includes('Slip2Go')), labels.join(' | '));
  assert.ok(labels.some((t) => t.includes('การชำระเงิน')), labels.join(' | '));
  assert.equal(await options(page).first().getAttribute('aria-selected'), 'true');
  const idx = labels.findIndex((t) => t.includes('Slip2Go'));
  for (let i = 0; i < idx; i++) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowUp');
  assert.equal(await options(page).nth(idx).getAttribute('aria-selected'), 'true');
  await page.keyboard.press('Enter');
  await ready(page, 'settings');
  await page.waitForFunction(() => { const r = document.querySelector('[data-group="slip2go"]')?.getBoundingClientRect(); return r && r.top >= 0 && r.top < innerHeight; });
  await page.context().close();
});

test('คำสั่งพาไปถึงส่วนที่ต้องการ: เขียนข่าวใหม่ เปิด Pro เพิ่มประกาศ สร้างข้อสอบด้วย AI', async () => {
  const page = await open();
  await page.goto(`${srv.base}/admin.html#home`);
  await ready(page, 'home');
  const run = async (q) => { await page.keyboard.press('Control+k'); await page.keyboard.type(q); await page.keyboard.press('Enter'); };
  await run('เขียนข่าว');
  await ready(page, 'news');
  await page.locator('#news-editor').waitFor({ state: 'visible' });
  await run('เปิด Pro');
  await ready(page, 'payments');
  await page.waitForFunction(() => document.activeElement?.closest('#grant-form'));
  await run('เพิ่มประกาศจาก URL');
  await ready(page, 'add');
  await page.waitForFunction(() => document.activeElement?.name === 'url');
  await run('สร้างข้อสอบด้วย AI');
  await ready(page, 'questions');
  await page.waitForFunction(() => { const r = document.querySelector('#qbank')?.getBoundingClientRect(); return r && r.top >= 0 && r.top < innerHeight; });
  await run('เพิ่มข้อสอบ');
  await page.waitForFunction(() => { const r = document.querySelector('#q-add')?.getBoundingClientRect(); return r && r.top >= 0 && r.top < innerHeight; });
  await page.context().close();
});

test('ไม่พบ: บอกว่าไม่พบ และ Esc ปิดแล้วเคอร์เซอร์กลับที่เดิม', async () => {
  const page = await open();
  await page.goto(`${srv.base}/admin.html#home`);
  await ready(page, 'home');
  await page.locator('nav#admin-nav a[href="#news"]').focus();
  await page.keyboard.press('Control+k');
  await page.keyboard.type('zzzzzz');
  assert.equal(await options(page).count(), 0);
  assert.match(await palette(page).textContent(), /ไม่พบเมนูหรือคำสั่ง/);
  await page.keyboard.press('Escape');
  assert.equal(await isOpen(page), false);
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('href')), '#news');
  assert.equal(await hash(page), '#home');
  await page.context().close();
});

test('เปิดค้นหาได้จากช่องค้นหาบนเมนูซ้าย (PC) และปุ่ม 🔍 (มือถือ) และกดรายการด้วยเมาส์ได้', async () => {
  const pc = await open();
  await pc.goto(`${srv.base}/admin.html#home`);
  await ready(pc, 'home');
  await pc.locator('#admin-search-open').click();
  assert.equal(await isOpen(pc), true);
  await pc.keyboard.type('คลังกฎหมาย');
  await options(pc).first().click();
  await ready(pc, 'legal');
  await pc.context().close();

  const phone = await open(true);
  await phone.goto(`${srv.base}/admin.html#home`);
  await ready(phone, 'home');
  const btn = phone.locator('#admin-search-btn');
  assert.ok(await btn.isVisible());
  await btn.click();
  assert.equal(await isOpen(phone), true);
  await phone.keyboard.type('แชต');
  await phone.keyboard.press('Enter');
  await ready(phone, 'line');
  assert.ok(await noHScroll(phone));
  await phone.context().close();
});

// ---------------- กดเปลี่ยนเมนูเร็วๆ ระหว่างหน้ายังโหลด: หน้าเก่าต้องไม่เขียนทับหน้าใหม่ ----------------
// แต่ละเมนูกับ API ที่หน้านั้นรอก่อนวาด (หน่วงคำตอบไว้ให้ผู้ดูแลกดเมนูอื่นทันก่อน)
const SLOW = {
  home: '**/api/admin/overview', postings: '**/api/admin/postings?*', sources: '**/api/admin/sources', questions: '**/api/admin/questions?*',
  legal: '**/api/admin/legal', settings: '**/api/admin/settings', community: '**/api/admin/stories?*', payments: '**/api/admin/payments',
  news: '**/api/admin/news', line: '**/api/admin/line/chats*', system: '**/api/admin/overview',
};
for (const [id, pattern] of Object.entries(SLOW)) {
  test(`กดเมนู "${id}" แล้วเปลี่ยนไปเมนูอื่นทันที: หน้าเก่าที่โหลดเสร็จทีหลังไม่เขียนทับ`, async () => {
    const page = await open();
    await page.goto(`${srv.base}/admin.html#add`);
    await ready(page, 'add');
    await page.waitForTimeout(300); // ให้คำขอตอนเปิดหน้าเสร็จก่อน
    await page.route(pattern, async (r) => { await new Promise((res) => setTimeout(res, 1200)); await r.continue().catch(() => {}); });
    await page.locator(`nav#admin-nav a[href="#${id}"]`).click();
    await page.locator('nav#admin-nav a[href="#add"]').click();
    await ready(page, 'add');
    await page.waitForTimeout(2000); // คำตอบที่หน่วงไว้กลับมาแล้ว
    assert.equal((await page.locator('#admin-title').textContent()).trim(), 'เพิ่มจาก URL/PDF');
    assert.equal((await page.locator('#tab-body').innerHTML()).trim(), '', `หน้า ${id} เขียนทับหน้า "เพิ่มจาก URL/PDF"`);
    assert.ok(await page.locator('#add-form').isVisible());
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await page.context().close();
  });
}

test('ไม่มีข้อผิดพลาด JavaScript บนหน้า admin', () => assert.deepEqual(errors, []));
