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

// ---------------- ค้นหาเมนูและคำสั่ง (ใบ 04) ----------------
// คำสั่ง = ทางลัดไปส่วนหนึ่งในหน้า: href ของหน้า + target (selector ที่จะเลื่อนไปถึง) + action
//   scroll = เลื่อนไปถึง, focus = เลื่อนแล้วเอาเคอร์เซอร์ไปที่ช่องแรก, click = กดปุ่มนั้น
export const COMMANDS = [
  { id: 'cmd-news-new', label: 'เขียนข่าวใหม่', icon: '✍️', href: '#news', target: '[data-news-new]', action: 'click', keywords: 'ข่าว เพิ่มข่าว โพสต์ write news post' },
  { id: 'cmd-settings-line', label: 'ตั้งค่า LINE OA', icon: '💚', href: '#settings', target: '[data-group="line_oa"]', action: 'scroll', keywords: 'line แชท chat token secret webhook messaging' },
  { id: 'cmd-settings-line-login', label: 'ตั้งค่า LINE Login', icon: '🔐', href: '#settings', target: '[data-group="line_login"]', action: 'scroll', keywords: 'line login เข้าสู่ระบบ' },
  { id: 'cmd-settings-billing', label: 'ตั้งค่าชำระเงิน / Slip2Go', icon: '🧾', href: '#settings', target: '[data-group="slip2go"]', action: 'scroll', keywords: 'ชำระเงิน พร้อมเพย์ promptpay slip สลิป billing payment' },
  { id: 'cmd-settings-ai', label: 'ตั้งค่า AI (MiniMax)', icon: '✦', href: '#settings', target: '[data-group="minimax"]', action: 'scroll', keywords: 'minimax ai key token งบ' },
  { id: 'cmd-settings-email', label: 'ตั้งค่าอีเมล (SMTP)', icon: '📧', href: '#settings', target: '[data-group="email"]', action: 'scroll', keywords: 'อีเมล email smtp mail' },
  { id: 'cmd-grant-pro', label: 'เปิด Pro ให้ผู้ใช้', icon: '⭐', href: '#payments', target: '#grant-form', action: 'focus', keywords: 'pro สมาชิก แพ็กเกจ grant subscription' },
  { id: 'cmd-add-posting', label: 'เพิ่มประกาศจาก URL/PDF', icon: '➕', href: '#add', target: '#add-form', action: 'focus', keywords: 'เพิ่ม ประกาศ ลิงก์ url pdf add' },
  { id: 'cmd-question-add', label: 'เพิ่มข้อสอบเอง / นำเข้า', icon: '➕', href: '#questions', target: '#q-add', action: 'scroll', keywords: 'ข้อสอบ นำเข้า import add question' },
  { id: 'cmd-qbank', label: 'สร้างข้อสอบด้วย AI', icon: '🧠', href: '#questions', target: '#qbank', action: 'scroll', keywords: 'ข้อสอบ คลัง ai generate qbank' },
];

/** ตัวพิมพ์เล็ก ตัดวรรณยุกต์และเครื่องหมายกำกับเสียงไทย (่ ้ ๊ ๋ ็ ์ ๎) ยุบช่องว่าง: พิมพ์ไม่ใส่วรรณยุกต์ก็หาเจอ */
export const normalizeSearch = (s) => String(s || '').toLowerCase().replace(/[็-์๎]/g, '').replace(/\s+/g, ' ').trim();

const SEARCH_ITEMS = [
  ...MENU.flatMap(({ group, items }) => items.map((it) => ({ ...it, group, href: `#${it.id}`, kind: 'menu' }))),
  ...COMMANDS.map((c) => ({ ...c, group: 'คำสั่ง', kind: 'command' })),
];

/**
 * ค้นหาเมนูและคำสั่ง: ทุกคำที่พิมพ์ (คั่นด้วยช่องว่าง) ต้องอยู่ในชื่อ คำค้น หรือชื่อหมวด
 * เรียงจาก ชื่อขึ้นต้นด้วยคำค้น > ชื่อมีคำค้น > ทุกคำอยู่ในชื่อ > เจอในคำค้นอื่น แล้วตามลำดับเมนูเดิม
 * ไม่พิมพ์อะไร = เมนูทั้งหมดตามลำดับ ตามด้วยคำสั่ง
 */
export function searchCommands(query) {
  const q = normalizeSearch(query);
  if (!q) return SEARCH_ITEMS;
  const tokens = q.split(' ');
  return SEARCH_ITEMS.map((it, order) => {
    const label = normalizeSearch(it.label);
    const hay = `${label} ${normalizeSearch(it.keywords)} ${normalizeSearch(it.group)}`;
    if (!tokens.every((t) => hay.includes(t))) return null;
    const score = label.startsWith(q) ? 0 : label.includes(q) ? 1 : tokens.every((t) => label.includes(t)) ? 2 : 3;
    return { it, score, order };
  }).filter(Boolean).sort((a, b) => a.score - b.score || a.order - b.order).map((x) => x.it);
}
