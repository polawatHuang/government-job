// ค้นหาเมนูและคำสั่งหลังบ้าน (docs/changes/admin-dashboard-redesign ใบ 04): ทำในเบราว์เซอร์ทั้งหมด ไม่เรียก server
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COMMANDS, MENU, normalizeSearch, searchCommands } from '../public/js/pages/admin-menu.js';

const ids = (q) => searchCommands(q).map((r) => r.id);

test('ตัดวรรณยุกต์ไทยและไม่สนตัวพิมพ์เล็กใหญ่', () => {
  assert.equal(normalizeSearch('ข่าวสาร'), normalizeSearch('ขาวสาร'));
  assert.equal(normalizeSearch('ตั้งค่า'), normalizeSearch('ตังคา'), 'ตัดไม้โท ไม้เอก แต่คงสระไว้');
  assert.equal(normalizeSearch('Slip2Go'), 'slip2go');
  assert.equal(normalizeSearch('  LINE  OA '), 'line oa');
});

test('หาเมนูได้ครบทั้ง 13 เมนูจากชื่อ', () => {
  for (const it of MENU.flatMap((g) => g.items)) assert.equal(ids(it.label)[0], it.id, it.label);
});

test('คำสั่งที่ต้องมี และหาเจอด้วยคำที่ผู้ดูแลน่าจะพิมพ์', () => {
  const need = {
    'เขียนข่าว': 'cmd-news-new', 'ตั้งค่า LINE': 'cmd-settings-line', 'Slip2Go': 'cmd-settings-billing', 'ตั้งค่าชำระเงิน': 'cmd-settings-billing',
    'เปิด Pro ให้ผู้ใช้': 'cmd-grant-pro', 'ดึงประกาศ': 'harvest', 'เพิ่มประกาศจาก URL': 'cmd-add-posting',
    'เพิ่มข้อสอบ': 'cmd-question-add', 'สร้างข้อสอบด้วย AI': 'cmd-qbank',
  };
  for (const [q, id] of Object.entries(need)) assert.equal(ids(q)[0], id, q);
  for (const c of COMMANDS) assert.ok(c.href.startsWith('#'), c.id);
});

test('ใช้คำภาษาอังกฤษ พิมพ์ไม่มีวรรณยุกต์ และพิมพ์หลายคำได้', () => {
  assert.ok(ids('news').includes('news'));
  assert.ok(ids('slip').includes('cmd-settings-billing'));
  assert.ok(ids('slip').includes('payments'));
  assert.ok(ids('api').includes('settings'));
  assert.equal(ids('ขาว')[0], 'news', 'ไม่มีไม้เอก');
  assert.equal(ids('ข่าว')[0], 'news', 'ชื่อเมนูที่ขึ้นต้นด้วยคำค้นมาก่อน');
  assert.equal(ids('ตั้งค่า line')[0], 'cmd-settings-line');
});

test('ไม่พบ และช่องว่าง', () => {
  assert.deepEqual(searchCommands('zzzzzz'), []);
  const all = ids('');
  assert.deepEqual(all.slice(0, 13), MENU.flatMap((g) => g.items).map((it) => it.id), 'ยังไม่พิมพ์: แสดงเมนูทั้งหมดตามลำดับ');
});
