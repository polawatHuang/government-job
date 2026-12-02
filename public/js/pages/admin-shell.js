// โครงหน้าหลังบ้าน: เมนูซ้ายแบ่งหมวด, ลิ้นชักบนมือถือ และ router ของ location.hash
// เนื้อหาของแต่ละหน้า render ใน admin.js (ส่งเข้ามาทาง onNavigate)
import { $ } from '../lib.js';
import { MENU, PAGES, menuBadges, parseRoute } from './admin-menu.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// ---- ตัวเลขงานค้างข้างเมนู (ใบ 03) ----
const menuBtnLabel = () => {
  const btn = $('#admin-menu-btn');
  const open = document.body.classList.contains('admin-drawer-open');
  return `${open ? 'ปิดเมนู' : 'เปิดเมนู'}${btn?.dataset.dot ? ' (มีงานค้าง)' : ''}`;
};

/** วาดตัวเลขงานค้างข้างเมนู และจุดบนปุ่ม ☰ (มือถือ) จาก todo และ harvest_last ของ /api/admin/overview */
export function setBadges(todo, harvest) {
  const badges = menuBadges(todo, harvest);
  document.querySelectorAll('#admin-nav [data-badge]').forEach((el) => {
    const b = badges[el.dataset.badge];
    el.hidden = !b;
    if (!b) { el.removeAttribute('aria-label'); return; }
    el.textContent = b.text;
    el.dataset.tone = b.tone;
    el.setAttribute('aria-label', b.label);
    el.title = b.label;
  });
  const btn = $('#admin-menu-btn');
  const dot = menuBadges.summaryTone(badges);
  if (dot) btn.dataset.dot = dot; else delete btn.dataset.dot;
  btn.setAttribute('aria-label', menuBtnLabel());
}

/**
 * เรียก load() ทุก 60 วินาทีเฉพาะตอนแท็บเปิดอยู่ (ไม่ยิงคำขอตอนผู้ดูแลไม่ได้ดูหน้า)
 * ซ่อนแท็บแล้วหยุด กลับมาแล้วอัปเดตทันที เรียกไม่สำเร็จ (เน็ตหลุด) เก็บตัวเลขเดิมไว้และลองใหม่รอบถัดไป
 */
export function startBadgePolling(load, everyMs = 60000) {
  let timer = 0;
  let round = 0; // สลับแท็บเร็วๆ ระหว่างคำขอยังไม่ตอบ: รอบเก่าต้องไม่ตั้งเวลาซ้อน (ไม่อย่างนั้นยิงถี่เกิน)
  const tick = async () => {
    clearTimeout(timer);
    const mine = ++round;
    if (document.visibilityState === 'hidden') return;
    try { await load(); } catch { /* เก็บตัวเลขเดิม ไม่แจ้ง error ซ้ำๆ */ }
    if (mine === round && document.visibilityState !== 'hidden') timer = setTimeout(tick, everyMs);
  };
  document.addEventListener('visibilitychange', () => {
    clearTimeout(timer);
    if (document.visibilityState !== 'hidden') tick();
  });
  timer = setTimeout(tick, everyMs);
}

/**
 * mountShell({ onNavigate }) วาดเมนูและเริ่ม router
 * onNavigate(route) ถูกเรียกทุกครั้งที่เปลี่ยนหน้า (รวมตอนเปิดหน้าครั้งแรก) และต้องคืน Promise ที่เสร็จเมื่อหน้านั้น render เสร็จ
 */
export function mountShell({ onNavigate }) {
  const nav = $('#admin-nav');
  const btn = $('#admin-menu-btn');
  const backdrop = $('#admin-backdrop');
  const title = $('#admin-title');

  nav.innerHTML = MENU.map(({ group, items }) => `<div class="admin-nav__group">
      <p class="admin-nav__group-title">${esc(group)}</p>
      <ul>${items.map((it) => `<li><a class="admin-nav__link" href="#${it.id}"><span class="admin-nav__icon" aria-hidden="true">${it.icon}</span><span class="admin-nav__label">${esc(it.label)}</span><span class="nav-badge" data-badge="${it.id}"${it.id === 'line' ? ' id="line-badge"' : ''} hidden></span></a></li>`).join('')}</ul>
    </div>`).join('');

  // ---- ลิ้นชักบนมือถือ ----
  const isDrawer = () => matchMedia('(max-width: 899px)').matches;
  const setOpen = (open) => {
    document.body.classList.toggle('admin-drawer-open', open);
    btn.setAttribute('aria-expanded', String(open));
    btn.setAttribute('aria-label', menuBtnLabel());
    backdrop.hidden = !open;
    if (open) nav.querySelector('[aria-current="page"], a')?.focus();
  };
  btn.addEventListener('click', () => setOpen(!document.body.classList.contains('admin-drawer-open')));
  backdrop.addEventListener('click', () => setOpen(false));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && document.body.classList.contains('admin-drawer-open')) { setOpen(false); btn.focus(); }
  });
  nav.addEventListener('click', (e) => { if (e.target.closest('a') && isDrawer()) setOpen(false); });
  matchMedia('(max-width: 899px)').addEventListener('change', () => setOpen(false));

  // ---- router ----
  let seq = 0;
  async function go(fromUser) {
    const route = parseRoute(location.hash);
    // ลิงก์เดิม (#needs_review) หรือไม่มี hash: เปลี่ยนเป็นลิงก์มาตรฐานโดยไม่เพิ่มประวัติการเปิดหน้า
    if (location.hash !== route.hash) history.replaceState(null, '', route.hash);
    const page = PAGES[route.id];
    nav.querySelectorAll('a[aria-current]').forEach((a) => a.removeAttribute('aria-current'));
    nav.querySelector(`a[href="#${route.id}"]`)?.setAttribute('aria-current', 'page');
    title.textContent = page.label;
    document.title = `${page.label} · Admin | สอบติด.ไทย`;
    const mine = ++seq;
    delete document.body.dataset.adminReady;
    try { await onNavigate(route); } finally {
      // เปิดหน้าอื่นไปแล้วระหว่างรอ: ไม่บอกว่าหน้านี้พร้อม
      if (mine === seq) document.body.dataset.adminReady = route.id;
    }
    if (fromUser) { title.focus({ preventScroll: true }); window.scrollTo({ top: 0 }); }
  }
  window.addEventListener('hashchange', () => go(true));
  return go(false);
}
