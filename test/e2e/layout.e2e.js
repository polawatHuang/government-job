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

// ---------------- แถบค้นหากินพื้นที่สูงไม่เกินครึ่งของแบบเดิม (เดิม 139px ทุกขนาดจอ) ----------------
const OLD_HEIGHT = 139;
const headBox = (page) => page.evaluate(() => {
  const r = document.querySelector('.search-head').getBoundingClientRect();
  const header = document.querySelector('.header').getBoundingClientRect();
  return { height: Math.round(r.height), bottom: Math.round(r.bottom), headerBottom: Math.round(header.bottom) };
});

for (const [label, opts] of [['PC 1440', { viewport: { width: 1440, height: 800 } }], ['แท็บเล็ต 820', { viewport: { width: 820, height: 1000 } }]]) {
  test(`${label}: แถบค้นหาเป็นแถวเดียว สูงไม่เกินครึ่งของเดิม และปุ่มสถานะยังกดได้`, async () => {
    const page = await (await browser.newContext(opts)).newPage();
    await page.goto(`${srv.base}/jobs.html`);
    await page.locator('.search-head').waitFor();
    const { height } = await headBox(page);
    assert.ok(height <= OLD_HEIGHT / 2, `สูง ${height}px (ต้องไม่เกิน ${OLD_HEIGHT / 2}px)`);
    const row = await page.locator('.search-row').boundingBox();
    const pills = await page.locator('.filter-pills').boundingBox();
    assert.ok(Math.abs(row.y - pills.y) < row.height, 'ช่องค้นหาและปุ่มสถานะอยู่แถวเดียวกัน');
    await page.locator('.filter-pills [data-status="open"]').click();
    assert.equal(await page.locator('.filter-pills [data-status="open"]').getAttribute('aria-pressed'), 'true');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.context().close();
  });
}

test('มือถือ: แถบเตี้ยลง ซ่อนเมื่อเลื่อนลงอ่าน โผล่เมื่อเลื่อนขึ้น และไม่ซ่อนขณะพิมพ์ค้นหา', async () => {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
  await page.goto(`${srv.base}/jobs.html`);
  await page.locator('.search-head').waitFor();
  const top = await headBox(page);
  assert.ok(top.height <= OLD_HEIGHT * 0.7, `ตอนอยู่บนสุดสูง ${top.height}px`);
  // ให้หน้ายาวพอเลื่อนได้ แม้ข้อมูลตัวอย่างมีน้อย
  await page.evaluate(() => { document.querySelector('main').style.minHeight = '4000px'; });
  await page.mouse.wheel(0, 900);
  await page.waitForTimeout(500);
  let b = await headBox(page);
  assert.ok(b.bottom <= b.headerBottom + 1, `เลื่อนลงแล้วแถบต้องหลบใต้แถบเมนู (ล่างสุด ${b.bottom} / แถบเมนู ${b.headerBottom})`);
  await page.mouse.wheel(0, -300);
  await page.waitForTimeout(500);
  b = await headBox(page);
  assert.ok(b.bottom > b.headerBottom + 30, 'เลื่อนขึ้นแล้วแถบโผล่กลับ');
  await page.locator('#q').focus();
  await page.evaluate(() => window.scrollBy(0, 600));
  await page.waitForTimeout(500);
  b = await headBox(page);
  assert.ok(b.bottom > b.headerBottom + 30, 'กำลังพิมพ์ค้นหาอยู่ แถบต้องไม่ซ่อน');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.context().close();
});
