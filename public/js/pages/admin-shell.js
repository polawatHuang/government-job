// โครงหน้าหลังบ้าน: เมนูซ้ายแบ่งหมวด, ลิ้นชักบนมือถือ และ router ของ location.hash
// เนื้อหาของแต่ละหน้า render ใน admin.js (ส่งเข้ามาทาง onNavigate)
import { $ } from '../lib.js';
import { MENU, PAGES, menuBadges, parseRoute, searchCommands } from './admin-menu.js';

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

  nav.innerHTML = `<button class="admin-nav__search" id="admin-search-open" type="button" aria-haspopup="dialog"><span aria-hidden="true">🔍</span><span>ค้นหาเมนู…</span><kbd>${/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'} K</kbd></button>` + MENU.map(({ group, items }) => `<div class="admin-nav__group">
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
    if (mine === seq) runPending();
  }
  window.addEventListener('hashchange', () => go(true));
  mountSearch();
  return go(false);
}

// ---------------- ค้นหาเมนูและคำสั่ง: Ctrl+K / ⌘K, ช่องค้นหาบนเมนู, ปุ่ม 🔍 (ใบ 04) ----------------
// ทำในเบราว์เซอร์ทั้งหมด ไม่เรียก server และไม่ใช้ AI
let pending = null; // คำสั่งที่รอหน้าโหลดเสร็จ { target, action }

function runPending() {
  if (!pending) return;
  const { target, action } = pending;
  pending = null;
  const el = document.querySelector(target);
  if (!el) return;
  if (action === 'click') { el.click(); return; }
  el.scrollIntoView({ block: 'start' });
  if (action === 'focus') el.querySelector('input, select, textarea')?.focus({ preventScroll: true });
}

function mountSearch() {
  const dlg = $('#admin-cmdk');
  const input = $('#admin-cmdk-input');
  const list = $('#admin-cmdk-list');
  const empty = dlg.querySelector('.cmdk__empty');
  let results = [];
  let active = 0;
  let returnFocus = null;
  let navigating = false;

  const paint = () => {
    list.innerHTML = results.map((it, i) => `<li role="option" id="cmdk-opt-${i}" data-i="${i}" aria-selected="${i === active}">
        <span class="cmdk__icon" aria-hidden="true">${it.icon || ''}</span><span class="cmdk__label">${esc(it.label)}</span><span class="cmdk__group small muted">${esc(it.group)}</span></li>`).join('');
    empty.hidden = results.length > 0;
    if (results.length) input.setAttribute('aria-activedescendant', `cmdk-opt-${active}`); else input.removeAttribute('aria-activedescendant');
    list.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  };
  const search = () => { results = searchCommands(input.value); active = 0; paint(); };
  const open = () => {
    if (dlg.open) { input.focus(); return; }
    returnFocus = document.activeElement;
    navigating = false;
    input.value = '';
    search();
    dlg.showModal();
    input.focus();
  };
  const choose = (it) => {
    if (!it) return;
    navigating = true;
    dlg.close();
    if (it.target) pending = { target: it.target, action: it.action };
    const current = parseRoute(location.hash);
    // หน้าเดียวกับที่เปิดอยู่: hashchange จะไม่เกิด จึงทำคำสั่งทันที
    if (parseRoute(it.href).id === current.id && (it.target || it.href === current.hash)) runPending();
    else location.hash = it.href;
  };

  input.addEventListener('input', search);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!results.length) return;
      active = (active + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length;
      paint();
    } else if (e.key === 'Enter') { e.preventDefault(); choose(results[active]); }
    else if (e.key === 'Escape') { e.preventDefault(); dlg.close(); } // ปิดทันทีด้วย Esc ครั้งเดียว
  });
  list.addEventListener('click', (e) => { const li = e.target.closest('[data-i]'); if (li) choose(results[Number(li.dataset.i)]); });
  list.addEventListener('mousemove', (e) => {
    const li = e.target.closest('[data-i]');
    if (li && Number(li.dataset.i) !== active) { active = Number(li.dataset.i); paint(); }
  });
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); }); // กดพื้นหลังปิด
  dlg.addEventListener('close', () => { if (!navigating && returnFocus?.isConnected) returnFocus.focus(); });
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); open(); }
  });
  $('#admin-search-open').addEventListener('click', open);
  $('#admin-search-btn').addEventListener('click', open);
}

