// เมนูหลังบ้าน: ลิงก์ของแต่ละหน้า และลิงก์เดิมที่ต้องใช้ได้ (docs/changes/admin-dashboard-redesign ใบ 01)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MENU, PAGES, parseRoute } from '../public/js/pages/admin-menu.js';

test('เมนู 5 หมวด 13 เมนู ไม่มี id ซ้ำ', () => {
  assert.deepEqual(MENU.map((g) => g.group), ['ภาพรวม', 'ประกาศงาน', 'เนื้อหา', 'ผู้ใช้และบริการ', 'ระบบ']);
  assert.equal(Object.keys(PAGES).length, 13);
  assert.equal(MENU.flatMap((g) => g.items).length, 13);
});

test('ลิงก์มาตรฐานและลิงก์เดิม', () => {
  const cases = {
    '': '#home', '#': '#home', '#home': '#home', '#nonsense': '#home',
    '#settings': '#settings', '#questions': '#questions', '#line': '#line', '#news': '#news', '#legal': '#legal',
    '#payments': '#payments', '#community': '#community', '#sources': '#sources', '#system': '#system', '#harvest': '#harvest', '#add': '#add',
    '#postings': '#postings/needs_review', '#postings/published': '#postings/published', '#postings/bogus': '#postings/needs_review',
    '#needs_review': '#postings/needs_review', '#pending': '#postings/pending', '#error': '#postings/error', '#published': '#postings/published', '#rejected': '#postings/rejected',
  };
  for (const [from, to] of Object.entries(cases)) assert.equal(parseRoute(from).hash, to, from);
  assert.deepEqual(parseRoute('#error'), { id: 'postings', sub: 'error', hash: '#postings/error' });
});
