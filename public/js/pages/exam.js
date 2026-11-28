import { $, $$, api, countUp, esc, getMe, handleQuota, reveal, thDate, toast } from '../lib.js';
import { leaderboardBlock, levelBar, missionsList, readinessBlock, streakPill } from '../widgets.js';

const me = await getMe();
const [{ subjects, categories, mock, pass_percent: passPercent }, overview] = await Promise.all([
  api('/exam/categories'),
  me ? api('/exam/overview').catch(() => null) : null,
]);
const statsByCat = new Map((overview?.stats || []).map((s) => [s.category_id, s]));

$('#mock-desc').textContent = `คละ 3 วิชา ${mock.total} ข้อ ${mock.minutes} นาที`;

if (overview) {
  $('#my-stats').classList.remove('hidden');
  countUp($('[data-stat="answered"]'), overview.answered);
  $('[data-stat="accuracy"]').textContent = overview.answered ? `${Math.round((overview.correct / overview.answered) * 100)}%` : '-';
  countUp($('[data-stat="review"]'), overview.review_due);
  if (overview.review_due) { const b = $('#review-badge'); b.textContent = overview.review_due; b.classList.remove('hidden'); }
}

// Subjects → categories with accuracy rings.
// An empty bank should say so instead of showing buttons that do nothing.
const bankTotal = categories.reduce((n, c) => n + c.question_count, 0);
if (!bankTotal) {
  $('#subjects').insertAdjacentHTML('beforebegin', `<div class="empty card reveal" style="margin-bottom:16px">
    <div class="empty__art">🛠️</div><h2 style="text-align:center">กำลังเตรียมคลังข้อสอบ</h2>
    <p class="muted" style="text-align:center">ตอนนี้ยังไม่มีข้อสอบให้ฝึก ทีมงานกำลังเพิ่มข้อสอบ กลับมาใหม่เร็วๆ นี้นะ</p>
    ${me?.role === 'admin' ? '<p style="text-align:center"><a class="btn btn--primary" href="/admin.html#questions">✦ สร้างคลังข้อสอบด้วย AI (หน้า admin)</a></p>' : ''}</div>`);
}
$('#subjects').innerHTML = Object.entries(subjects).map(([key, s]) => {
  const cats = categories.filter((c) => c.subject === key);
  const total = cats.reduce((n, c) => n + c.question_count, 0);
  return `<section class="subject">
    <div class="subject__head reveal"><h2>${s.icon} ${esc(s.name_th)}</h2><span class="small muted">${total} ข้อ</span></div>
    <div class="cat-grid">${cats.map((c) => {
      const st = statsByCat.get(c.id);
      const acc = st?.accuracy;
      const color = acc == null ? 'var(--border-strong)' : acc >= passPercent ? 'var(--ok)' : acc >= 40 ? 'var(--warn)' : 'var(--danger)';
      return `<div class="cat reveal">
        <span class="cat__icon">${c.icon || '📝'}</span>
        <div><div class="cat__name">${esc(c.name_th)}</div><div class="cat__meta">${c.question_count ? `${c.question_count} ข้อ` : 'กำลังเพิ่มข้อสอบ'}${st ? ` · ทำแล้ว ${st.seen}` : ''}</div></div>
        <span class="cat__acc" style="--p:${acc ?? 0};--c:${color}" title="ความแม่นยำ"><span>${acc == null ? '–' : `${acc}%`}</span></span>
        <div class="cat__actions">
          <button class="btn btn--ghost btn--sm" data-mode="practice" data-cat="${c.id}" ${c.question_count ? '' : 'disabled title="หมวดนี้ยังไม่มีข้อสอบ"'}>ฝึก</button>
          <button class="btn btn--ghost btn--sm" data-mode="category" data-cat="${c.id}" ${c.question_count >= 5 ? '' : 'disabled'}>⏱ จับเวลา</button>
        </div>
      </div>`;
    }).join('')}</div></section>`;
}).join('');

if (overview?.recent?.length) {
  $('#recent').innerHTML = `<table><thead><tr><th>ชุดข้อสอบ</th><th>คะแนน</th><th>วันที่</th></tr></thead><tbody>${overview.recent.map((a) => `<tr>
    <td><a href="/exam-take.html?id=${a.id}">${esc(a.title)}</a></td>
    <td>${a.submitted_at ? `<strong>${a.score}/${a.total}</strong>` : '<span class="chip chip--info">ทำต่อ</span>'}</td>
    <td class="small muted">${thDate(String(a.started_at).slice(0, 10))}</td></tr>`).join('')}</tbody></table>`;
} else if (me) {
  $('#recent').innerHTML = '<p class="muted" style="padding:14px">ยังไม่มีประวัติ เริ่มฝึกข้อแรกกันเลย!</p>';
}

async function start(mode, categoryId) {
  if (!me) { location.href = `/auth.html?next=${encodeURIComponent('/exam.html')}`; return; }
  try {
    const count = mode === 'practice' ? 10 : 10;
    const { id } = await api('/exam/attempts', { method: 'POST', body: { mode, category_id: categoryId || null, count } });
    location.href = `/exam-take.html?id=${id}`;
  } catch (e) {
    if (!handleQuota(e)) toast(e.message, 'error');
  }
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-mode]');
  if (!b || b.disabled) return;
  start(b.dataset.mode, b.dataset.cat ? Number(b.dataset.cat) : null);
});
$$('#modes [data-mode]').forEach((b) => b.setAttribute('type', 'button'));

if (me) {
  const [g, r] = await Promise.all([api('/game/summary').catch(() => null), api('/game/readiness').catch(() => null)]);
  if (g && r) {
    const box = $('#game-box');
    box.innerHTML = `<div class="command__hero glass reveal"><div class="command__top"><h2>ความพร้อมสอบภาค ก.</h2>${streakPill(g.streak)}</div>${levelBar(g.level)}${readinessBlock(r)}
        <a class="btn btn--ghost btn--sm" href="/me.html#plan"><span class="ai-badge">✦</span> ให้ AI จัดแผนอ่านหนังสือ</a></div>
      <div class="card reveal"><h2>ภารกิจวันนี้</h2>${missionsList(g.missions)}</div>`;
    box.classList.remove('hidden');
  }
  const lb = $('#leaderboard');
  lb.classList.remove('hidden');
  leaderboardBlock(lb).catch(() => lb.classList.add('hidden'));
}

// Deep links from missions: #start-practice, #start-review, #start-mock, #start-practice-<categoryId>
function startFromHash() {
  const deep = location.hash.match(/^#start-(practice|review|mock)(?:-(\d+))?$/);
  if (deep && me) { history.replaceState(null, '', location.pathname); start(deep[1], deep[2] ? Number(deep[2]) : null); }
}
startFromHash();
addEventListener('hashchange', startFromHash); // mission links clicked on this same page
reveal();
