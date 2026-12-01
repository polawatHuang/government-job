import { $, api, countUp, esc, getMe, jobCard, reveal, skeletons } from '../lib.js';
import { dailyCheer, levelBar, missionsList, readinessBlock, storyCard, streakPill } from '../widgets.js';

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

api('/stories', { query: { sort: 'cheers' } }).then((d) => {
  if (!d.items.length) return;
  $('#stories-home').classList.remove('hidden');
  $('[data-list="stories"]').innerHTML = d.items.slice(0, 6).map(storyCard).join('');
  reveal();
}).catch(() => {});

if (stats?.kpi) {
  document.querySelectorAll('[data-kpi]').forEach((el) => countUp(el, stats.kpi[el.dataset.kpi]));
}
lists.closing.innerHTML = closing?.items?.length ? closing.items.map((p) => jobCard(p)).join('') : empty('ยังไม่มีประกาศที่ใกล้ปิดรับ');
lists.newest.innerHTML = newest?.items?.length ? newest.items.map((p) => jobCard(p)).join('') : empty('ยังไม่มีประกาศ');

async function commandCenter() {
  const [g, r] = await Promise.all([api('/game/summary'), api('/game/readiness')]);
  const p = me.profile || {};
  const days = p.goal_exam_date ? Math.round((Date.parse(String(p.goal_exam_date).slice(0, 10)) - Date.now()) / 86400000) : null;
  const goal = [p.goal_position, p.goal_agency].filter(Boolean).join(' · ');
  const done = g.missions.filter((m) => m.done).length;
  const el = $('#command');
  el.innerHTML = `
    <div class="command__hero glass reveal">
      <div class="command__top"><h2>สวัสดี ${esc(me.display_name)} 👋</h2>${streakPill(g.streak)}</div>
      <div class="cheer-line"><img src="/img/mascot.svg" alt="" width="44" height="44" class="mascot-bounce"><p>${esc(dailyCheer())}</p></div>
      ${goal ? `<p class="muted" style="margin:0">🎯 ${esc(goal)}${days != null && days >= 0 ? ` · <strong style="color:var(--brand)">อีก ${days} วันสอบ</strong>` : ''}</p>` : '<a class="small" href="/onboarding.html">ตั้งเป้าหมายหน่วยงานในฝัน →</a>'}
      ${levelBar(g.level)}
      ${readinessBlock(r)}
    </div>
    <div class="card reveal">
      <div class="section__head" style="margin-bottom:10px"><h2 style="margin:0">ภารกิจวันนี้</h2><span class="small muted">${done}/${g.missions.length} สำเร็จ · วันนี้ +${g.xp_today} XP</span></div>
      ${missionsList(g.missions)}
      ${g.streak.at_risk && !g.streak.active_today && g.streak.current ? `<p class="small" style="color:var(--warn);margin:10px 0 0">🔥 ทำข้อสอบสักข้อวันนี้เพื่อรักษา streak ${g.streak.current} วัน</p>` : ''}
    </div>`;
  el.classList.remove('hidden');
}

if (me) {
  $('#cta')?.classList.add('hidden');
  if (me.onboarded) await commandCenter().catch((e) => console.error(e));
  document.addEventListener('game:update', () => commandCenter().catch(() => {}));
  if (me.onboarded) {
    const recs = await api('/me/recommendations').catch(() => []);
    if (recs.length) {
      $('#for-you').classList.remove('hidden');
      $('[data-list="for-you"]').innerHTML = recs.slice(0, 6).map((p) => jobCard(p)).join('');
    }
  }
}
reveal();

// Latest exam news (pinned first) under the KPIs.
import('./news.js').then(async ({ newsCard }) => {
  const box = document.querySelector('#news-home');
  const { items } = await api('/news', { query: { limit: 3 } });
  if (!items.length || !box) return;
  box.querySelector('[data-list="news"]').innerHTML = items.map(newsCard).join('');
  box.classList.remove('hidden');
}).catch((e) => console.warn('news', e));
