// เมนูหลังบ้าน: ข้อมูลชุดเดียวสำหรับเมนูซ้าย ลิงก์ของแต่ละหน้า และ (ใบ 04) การค้นหาคำสั่ง
// ไฟล์นี้ไม่แตะ DOM เพื่อให้ทดสอบด้วย node ได้ (test/admin-menu.test.js)

export const MENU = [
  { group: 'ภาพรวม', items: [
    { id: 'home', label: 'งานที่ต้องทำ', icon: '🏠', keywords: 'หน้าแรก dashboard overview todo' },
  ] },
  { group: 'ประกาศงาน', items: [
    { id: 'postings', label: 'ตรวจประกาศ', icon: '📋', keywords: 'ประกาศ รอตรวจ เผยแพร่ ปฏิเสธ postings review' },
    { id: 'harvest', label: 'ดึงประกาศอัตโนมัติ', icon: '🚀', keywords: 'ดึงประกาศ harvest crawl scrape' },
    { id: 'add', label: 'เพิ่มจาก URL/PDF', icon: '➕', keywords: 'เพิ่มประกาศ url pdf add' },
    { id: 'sources', label: 'แหล่งข้อมูล', icon: '🌐', keywords: 'แหล่งข้อมูล เว็บหน่วยงาน sources' },
  ] },
  { group: 'เนื้อหา', items: [
    { id: 'questions', label: 'ข้อสอบ', icon: '📝', keywords: 'ข้อสอบ คลังข้อสอบ questions exam' },
    { id: 'news', label: 'ข่าวสาร', icon: '📰', keywords: 'ข่าว news' },
    { id: 'legal', label: 'คลังกฎหมาย', icon: '📚', keywords: 'กฎหมาย มาตรา legal law' },
  ] },
  { group: 'ผู้ใช้และบริการ', items: [
    { id: 'line', label: 'แชต LINE', icon: '💬', keywords: 'แชท line chat inbox' },
    { id: 'community', label: 'ชุมชนเรื่องเล่า', icon: '🫶', keywords: 'ชุมชน เรื่องเล่า คอมเมนต์ รายงาน community stories' },
    { id: 'payments', label: 'การชำระเงิน', icon: '💳', keywords: 'ชำระเงิน สลิป pro payments slip' },
  ] },
  { group: 'ระบบ', items: [
    { id: 'system', label: 'การใช้ AI และ Cron', icon: '📊', keywords: 'ระบบ ai token cron system' },
    { id: 'settings', label: 'ตั้งค่า API', icon: '🔑', keywords: 'ตั้งค่า api key settings' },
  ] },
];

export const PAGES = Object.fromEntries(MENU.flatMap(({ group, items }) => items.map((it) => [it.id, { ...it, group }])));
export const POSTING_STATUSES = ['needs_review', 'pending', 'error', 'published', 'rejected'];
export const POSTING_STATUS_LABEL = { needs_review: 'รอตรวจ', pending: 'รอ AI', error: 'ผิดพลาด', published: 'เผยแพร่แล้ว', rejected: 'ปฏิเสธ' };

/**
 * แปลง location.hash เป็นหน้าในหลังบ้าน
 * - ลิงก์เดิมของสถานะประกาศ (#needs_review ...) → #postings/<สถานะ>
 * - ไม่มี hash หรือไม่รู้จัก → #home
 * คืน { id, sub, hash } โดย hash คือลิงก์มาตรฐานของหน้านั้น
 */
export function parseRoute(rawHash = '') {
  const [head, sub] = decodeURIComponent(String(rawHash).replace(/^#/, '')).split('/');
  if (POSTING_STATUSES.includes(head)) return { id: 'postings', sub: head, hash: `#postings/${head}` };
  if (head === 'postings') {
    const s = POSTING_STATUSES.includes(sub) ? sub : 'needs_review';
    return { id: 'postings', sub: s, hash: `#postings/${s}` };
  }
  if (PAGES[head]) return { id: head, sub: null, hash: `#${head}` };
  return { id: 'home', sub: null, hash: '#home' };
}

/**
 * ตัวเลขงานค้างข้างเมนู (ใบ 03) จาก todo ของ /api/admin/overview และ harvest_last
 * - ตัวเลข = ผลรวมงานค้างของเมนูนั้น ไม่แสดงเมื่อเป็น 0 เกิน 99 แสดง "99+"
 * - สี: danger (แดง) เมื่อมีคนรอหรือมีข้อผิดพลาด สำคัญกว่า warn (ส้ม) = รอดำเนินการ
 * - label สำหรับโปรแกรมอ่านหน้าจอ บอกรายละเอียดแยกแต่ละแบบ
 * คืน { [menuId]: { text, tone, label } } เฉพาะเมนูที่มีงานค้าง
 */
export function menuBadges(todo = {}, harvest = null) {
  const n = (k) => Number(todo?.[k] || 0);
  const parts = (list) => list.filter(([v]) => v > 0).map(([v, what]) => `${what} ${v} รายการ`).join(', ');
  const out = {};
  const put = (id, total, danger, label) => {
    if (total > 0) out[id] = { text: total > 99 ? '99+' : String(total), tone: danger ? 'danger' : 'warn', label };
  };
  put('postings', n('postings_review') + n('postings_error'), n('postings_error') > 0,
    parts([[n('postings_review'), 'รอตรวจ'], [n('postings_error'), 'AI อ่านไม่สำเร็จ']]));
  // แชตที่รอเจ้าหน้าที่ส่วนใหญ่ก็ยังไม่อ่านด้วย จึงใช้ค่ามากสุด ไม่บวกกัน (ตัวเลขเดียวกับหน้าแชต)
  put('line', Math.max(n('line_unread'), n('line_handoff')), n('line_handoff') > 0,
    parts([[n('line_handoff'), 'รอเจ้าหน้าที่'], [n('line_unread'), 'ยังไม่อ่าน']]));
  put('community', n('stories_pending') + n('stories_verify') + n('comments_pending') + n('reports_open'), n('reports_open') > 0,
    parts([[n('reports_open'), 'รายงาน'], [n('stories_pending'), 'เรื่องเล่ารอตรวจ'], [n('stories_verify'), 'หลักฐานรอตรวจ'], [n('comments_pending'), 'คอมเมนต์รอตรวจ']]));
  put('payments', n('payments_failed'), false, parts([[n('payments_failed'), 'สลิปตรวจไม่ผ่าน']]));
  put('questions', n('questions_review'), false, parts([[n('questions_review'), 'ข้อสอบรอตรวจ']]));
  if (harvest?.status === 'error') out.harvest = { text: '!', tone: 'danger', label: 'รอบดึงประกาศล่าสุดล้มเหลว' };
  return out;
}
/** สีของจุดบนปุ่ม ☰: danger ถ้ามีเมนูไหนแดง, warn ถ้ามีแต่ส้ม, null ถ้าไม่มีงานค้าง */
menuBadges.summaryTone = (badges) => {
  const tones = Object.values(badges).map((b) => b.tone);
  return tones.includes('danger') ? 'danger' : tones.length ? 'warn' : null;
};
