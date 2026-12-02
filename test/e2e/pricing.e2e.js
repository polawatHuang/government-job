// E2E: หน้าแพ็กเกจ (ยังไม่ได้ตั้งค่าระบบชำระเงิน)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startServer } from './_server.js';

let srv; let browser;
const errors = [];
before(async () => {
  srv = await startServer({ ADMIN_EMAILS: 'admin-e2e@example.test' });
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); srv?.stop(); });

async function open(viewport, extra = {}) {
  const ctx = await browser.newContext({ viewport, ...extra });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { if (!/Transition was aborted/.test(e.message)) errors.push(e.message); });
  return page;
}

for (const [label, viewport, extra] of [['PC', { width: 1280, height: 900 }, {}], ['มือถือ', { width: 390, height: 844 }, { isMobile: true, hasTouch: true }]]) {
  test(`${label}: ป้าย "ยอดนิยม" เห็นครบ ไม่โดนขอบการ์ดบัง`, async () => {
    const page = await open(viewport, extra);
    await page.goto(`${srv.base}/pricing.html`);
    const ribbon = page.locator('.plan--pro .ribbon');
    await ribbon.waitFor();
    await ribbon.scrollIntoViewIfNeeded();
    // จุดบนสุดของป้ายต้องเป็นตัวป้ายเอง ถ้าการ์ดตัดส่วนที่ยื่นออกไป จะได้พื้นหลังด้านหลังแทน
    const ok = await ribbon.evaluate((r) => {
      const b = r.getBoundingClientRect();
      return [[b.left + b.width / 2, b.top + 2], [b.left + 4, b.top + b.height / 2], [b.right - 4, b.top + b.height / 2]]
        .every(([x, y]) => r.contains(document.elementFromPoint(x, y)));
    });
    assert.ok(ok, 'ribbon is clipped');
    await page.context().close();
  });
}

test('ยังไม่ตั้งค่าการชำระเงิน: ปุ่มซื้อกดไม่ได้และบอกว่าเปิดเร็วๆ นี้ ผู้ใช้ทั่วไปไม่เห็นรายละเอียดการตั้งค่า', async () => {
  const page = await open({ width: 390, height: 844 });
  await page.goto(`${srv.base}/pricing.html`);
  await page.locator('.plan--pro').waitFor();
  assert.equal(await page.locator('[data-buy]').count(), 0);
  const buttons = page.locator('.plan button[disabled]');
  assert.equal(await buttons.count(), 2);
  assert.match(await buttons.first().textContent(), /เร็วๆ นี้/);
  assert.equal(await page.locator('.billing-setup').count(), 0);
  await page.context().close();
});

test('ผู้ดูแลเห็นว่าขาดค่าอะไร และมีลิงก์ไปหน้าตั้งค่า API', async () => {
  const page = await open({ width: 390, height: 844 });
  await page.goto(`${srv.base}/pricing.html`);
  await page.evaluate(async () => {
    const r = await fetch('/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' }, body: JSON.stringify({ email: 'admin-e2e@example.test', password: 'test-pass-123', display_name: 'admin', accept_terms: true, consents: {} }) });
    if (!r.ok) throw new Error(await r.text());
  });
  await page.goto(`${srv.base}/pricing.html`);
  const note = page.locator('.billing-setup');
  await note.waitFor();
  const text = await note.textContent();
  for (const label of ['Slip2Go API URL', 'Slip2Go Secret Key', 'PromptPay ID']) assert.ok(text.includes(label), label);
  assert.equal(await note.locator('a[href="/admin.html#settings"]').count(), 1);
  await page.context().close();
});

test('ไม่มีข้อผิดพลาด JavaScript บนหน้าเว็บ', () => assert.deepEqual(errors, []));
