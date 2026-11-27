import { $, api, countUp, getMe, jobCard, reveal, skeletons } from '../lib.js';

// Rotating "typing" placeholder in the hero search.
const examples = ['นักวิชาการคอมพิวเตอร์', 'พนักงานราชการ เชียงใหม่', 'พยาบาลวิชาชีพ', 'ธุรการ วุฒิ ปวส.', 'กรมสรรพากร', 'นักวิเคราะห์นโยบายและแผน'];
const input = $('#hero-q');
if (input && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
  let i = 0, j = 0, deleting = false;
  const tick = () => {
    if (document.activeElement === input || input.value) { setTimeout(tick, 1200); return; }
    const word = examples[i];
    j += deleting ? -1 : 1;
    input.placeholder = `ลองค้น "${word.slice(0, j)}${deleting ? '' : '▍'}"`;
    if (!deleting && j === word.length) { deleting = true; setTimeout(tick, 1500); return; }
    if (deleting && j === 0) { deleting = false; i = (i + 1) % examples.length; }
    setTimeout(tick, deleting ? 35 : 80);
  };
  setTimeout(tick, 800);
}

async function loadDashboard() {
  try {
    const res = await fetch('/data/dashboard.json', { cache: 'no-cache' });
    if (res.ok) return await res.json();
  } catch { /* fall back to API */ }
  return api('/dashboard');
}

const lists = {
  closing: $('[data-list="closing"]'),
  newest: $('[data-list="newest"]'),
};
lists.closing.innerHTML = skeletons(3);
lists.newest.innerHTML = skeletons(4);

const empty = (msg) => `<div class="empty glass card"><div class="empty__art">🗂️</div><p class="muted">${msg}</p></div>`;

const [stats, closing, newest, me] = await Promise.all([
  loadDashboard().catch(() => null),
  api('/jobs', { query: { status: 'closing', per_page: 6 } }).catch(() => null),
  api('/jobs', { query: { sort: 'newest', per_page: 6 } }).catch(() => null),
  getMe(),
]);

if (stats?.kpi) {
  document.querySelectorAll('[data-kpi]').forEach((el) => countUp(el, stats.kpi[el.dataset.kpi]));
}
lists.closing.innerHTML = closing?.items?.length ? closing.items.map((p) => jobCard(p)).join('') : empty('ยังไม่มีประกาศที่ใกล้ปิดรับ');
lists.newest.innerHTML = newest?.items?.length ? newest.items.map((p) => jobCard(p)).join('') : empty('ยังไม่มีประกาศ');

if (me) {
  $('#cta')?.classList.add('hidden');
  if (me.onboarded) {
    const recs = await api('/me/recommendations').catch(() => []);
    if (recs.length) {
      $('#for-you').classList.remove('hidden');
      $('[data-list="for-you"]').innerHTML = recs.slice(0, 6).map((p) => jobCard(p)).join('');
    }
  }
}
reveal();
