// E2E: คลิกเหมือนผู้ใช้จริงในเบราว์เซอร์ (Playwright + Chromium)
//   npm run test:e2e
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import Database from 'better-sqlite3';
import { startServer } from './_server.js';

let srv; let browser; let page;
const errors = [];
const email = `e2e-${Date.now()}@example.test`;

before(async () => {
  srv = await startServer();
  browser = await chromium.launch();
  page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
  page.on('dialog', (d) => d.accept());
  // ข้อผิดพลาด JavaScript บนหน้าเว็บทำให้การทดสอบตก (ยกเว้น view transition ที่ถูกยกเลิกเพราะเปลี่ยนหน้า ซึ่งไม่กระทบผู้ใช้)
  page.on('pageerror', (e) => { if (!/Transition was aborted/.test(e.message)) errors.push(e.message); });
});
after(async () => { await browser?.close(); srv?.stop(); });

// อ่านฐานข้อมูลของ server ที่เปิดไว้โดยตรง เพื่อนับข้อมูลที่ถูกบันทึกจริง
const sql = (q, ...args) => { const d = new Database(srv.env.DB_FILE, { readonly: true }); try { return d.prepare(q).all(...args); } finally { d.close(); } };

test('สมัครสมาชิกจากหน้าเว็บ แล้วเข้าสู่ระบบอยู่', async () => {
  await page.goto(`${srv.base}/auth.html?mode=register&next=/exam.html`);
  await page.click('[data-mode="register"]');
  await page.fill('[name="display_name"]', 'ผู้ทดสอบ E2E');
  await page.fill('[name="email"]', email);
  await page.fill('[name="password"]', 'test-pass-123');
  await page.check('[name="accept_terms"]');
  await page.click('#auth-submit');
  await page.waitForURL((u) => !u.pathname.startsWith('/auth'), { timeout: 15000 });
  const me = await page.evaluate(async () => (await (await fetch('/api/auth/me', { headers: { 'X-Requested-With': 'fetch' } })).json()).data);
  assert.equal(me.email, email);
});

const attemptsOf = (mode) => sql('SELECT a.id FROM exam_attempts a JOIN users u ON u.id = a.user_id WHERE u.email = ? AND a.mode = ?', email, mode);

test('กดปุ่ม "ฝึกทีละข้อ" สองครั้งติดกัน ได้ชุดฝึกเพียงชุดเดียว (กันบันทึกซ้ำ)', async () => {
  // ใช้โหมดฝึกเพราะไม่มีโควตา (โหมดจับเวลามีโควตาของบัญชีฟรี ซึ่งจะบังผลของการกันบันทึกซ้ำ)
  await page.goto(`${srv.base}/exam.html`);
  const btn = page.locator('#modes [data-mode="practice"]');
  await page.locator('.year-card').first().waitFor(); // หน้าโหลดข้อมูลครบและผูกปุ่มแล้ว
  // กดซ้ำเร็วๆ สองครั้งในเบราว์เซอร์ (เหมือนนิ้วแตะสองที) ก่อนคำขอแรกจะตอบกลับ
  await btn.evaluate((b) => { b.click(); b.click(); });
  await page.waitForURL(/exam-take\.html\?id=\d+/, { timeout: 15000 });
  await page.waitForTimeout(1500); // ให้คำขอที่สอง (ถ้ามี) ไปถึงและบันทึกเสร็จก่อนนับ
  assert.equal(attemptsOf('practice').length, 1);
});

test('เริ่มแนวข้อสอบปี 2570 จากการ์ดในหน้าฝึกสอบ', async () => {
  await page.goto(`${srv.base}/exam.html`);
  await page.locator('.year-card[data-year="2570"]').click();
  await page.waitForURL(/exam-take\.html\?id=\d+/, { timeout: 15000 });
  assert.equal(attemptsOf('year').length, 1);
});

test('ทำข้อสอบ: เลือกคำตอบ ไปข้อถัดไป ส่งคำตอบ แล้วเห็นผลคะแนน', async () => {
  await page.waitForSelector('.qcard__stem');
  assert.match(await page.textContent('.exam-top'), /1\/100/);
  await page.click('.choice >> nth=0');
  await page.click('#next');
  assert.match(await page.textContent('.exam-top'), /2\/100/);
  await page.click('.choice >> nth=1');
  await page.click('#toggle-grid');
  await page.locator('#grid-panel button').last().click(); // ข้อ 100: ต้องกดได้บนจอมือถือ
  await page.click('#finish');
  await page.waitForSelector('.result-hero', { timeout: 15000 });
  assert.match(await page.textContent('.result-hero'), /\/100 ข้อ/);
});

test('ไม่มีข้อผิดพลาด JavaScript บนหน้าเว็บตลอดการทดสอบ', () => assert.deepEqual(errors, []));
