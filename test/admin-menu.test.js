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

// ---------------- ใบ 03: ตัวเลขงานค้างบนเมนู ----------------
import { menuBadges } from '../public/js/pages/admin-menu.js';

const ZERO = { postings_review: 0, postings_error: 0, line_unread: 0, line_handoff: 0, payments_failed: 0, stories_pending: 0, stories_verify: 0, comments_pending: 0, reports_open: 0, questions_review: 0 };

test('ไม่มีงานค้าง: ไม่มีตัวเลขบนเมนูไหนเลย', () => {
  assert.deepEqual(menuBadges(ZERO, null), {});
  assert.deepEqual(menuBadges(ZERO, { status: 'ok' }), {});
});

test('ตัวเลขและสีของแต่ละเมนูตาม spec (แดงสำคัญกว่าส้ม และนับรวมทั้งสองแบบ)', () => {
  const b = menuBadges({ ...ZERO, postings_review: 3, questions_review: 4, payments_failed: 1, stories_pending: 1, comments_pending: 2 }, { status: 'ok' });
  assert.deepEqual(Object.keys(b).sort(), ['community', 'payments', 'postings', 'questions']);
  assert.deepEqual([b.postings.text, b.postings.tone], ['3', 'warn']);
  assert.deepEqual([b.questions.text, b.questions.tone], ['4', 'warn']);
  assert.deepEqual([b.payments.text, b.payments.tone], ['1', 'warn']);
  assert.deepEqual([b.community.text, b.community.tone], ['3', 'warn']);
  assert.match(b.postings.label, /รอตรวจ 3 รายการ/);

  const r = menuBadges({ ...ZERO, postings_review: 3, postings_error: 2, line_unread: 4, line_handoff: 1, reports_open: 1, stories_verify: 1 }, { status: 'error' });
  assert.deepEqual([r.postings.text, r.postings.tone], ['5', 'danger']);
  assert.match(r.postings.label, /รอตรวจ 3 รายการ/);
  assert.match(r.postings.label, /AI อ่านไม่สำเร็จ 2 รายการ/);
  assert.deepEqual([r.line.text, r.line.tone], ['4', 'danger'], 'แชตที่รอเจ้าหน้าที่ก็นับอยู่ในแชตที่ยังไม่อ่านแล้ว ใช้ค่ามากสุด');
  assert.deepEqual([r.community.text, r.community.tone], ['2', 'danger']);
  assert.deepEqual([r.harvest.text, r.harvest.tone], ['!', 'danger']);
  assert.match(r.harvest.label, /ล้มเหลว/);
});

test('เกิน 99 แสดง 99+ และ ☰ รู้ว่ามีงานค้างสีอะไร', () => {
  const b = menuBadges({ ...ZERO, questions_review: 150 }, null);
  assert.equal(b.questions.text, '99+');
  assert.match(b.questions.label, /150 รายการ/);
  assert.equal(menuBadges.summaryTone(b), 'warn');
  assert.equal(menuBadges.summaryTone(menuBadges({ ...ZERO, reports_open: 1 }, null)), 'danger');
  assert.equal(menuBadges.summaryTone({}), null);
});
