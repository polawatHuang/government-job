// E2E: แถบที่ติดด้านบน/ล่างต้องเป็นกระจกฝ้ากว้างเต็มจอ ไม่ใช่แผ่นสีกว้างเท่ากรอบเนื้อหา (เห็นขอบแข็งทับพื้นหลังสี)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startServer } from './_server.js';

let srv; let browser;
before(async () => { srv = await startServer(); browser = await chromium.launch(); });
after(async () => { await browser?.close(); srv?.stop(); });

// พื้นหลังของแถบ: ตัวแถบต้องโปร่ง และ ::before กว้างเต็มจอแบบเบลอ
const glass = (page, sel) => page.locator(sel).first().evaluate((el) => {
  const own = getComputedStyle(el);
  const pseudo = getComputedStyle(el, '::before');
  return {
    ownBg: own.backgroundImage === 'none' && /rgba\(0, 0, 0, 0\)|transparent/.test(own.backgroundColor),
    width: parseFloat(pseudo.width), viewport: document.documentElement.clientWidth,
    blur: /blur/.test(pseudo.backdropFilter || pseudo.webkitBackdropFilter || ''),
  };
});

for (const [label, opts] of [['PC', { viewport: { width: 1440, height: 800 } }], ['มือถือ', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }]]) {
  test(`${label}: แถบค้นหางานเป็นกระจกฝ้าเต็มจอ และปุ่มตัวกรองไม่ตกขอบจอ`, async () => {
    const page = await (await browser.newContext(opts)).newPage();
    await page.goto(`${srv.base}/jobs.html`);
    await page.locator('.search-head').waitFor();
    const g = await glass(page, '.search-head');
    assert.ok(g.ownBg, 'แถบค้นหาต้องไม่มีพื้นสีของตัวเอง');
    assert.ok(g.width >= g.viewport - 1, `พื้นหลังกว้าง ${g.width}px จากจอ ${g.viewport}px`);
    assert.ok(g.blur, 'พื้นหลังต้องเบลอเนื้อหาที่ลอดใต้แถบ');
    const btn = page.locator('#open-filters');
    if (await btn.isVisible()) {
      const box = await btn.boundingBox();
      assert.ok(box.x + box.width <= g.viewport, `ปุ่มตัวกรองเลยขอบจอ (${box.x + box.width} > ${g.viewport})`);
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'ไม่เลื่อนแนวนอน');
    await page.context().close();
  });
}
