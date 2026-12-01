import { $, $$, api, countUp, esc, getMe, handleQuota, md, reveal, thDate, toast } from '../lib.js';
import { leaderboardBlock, levelBar, missionsList, readinessBlock, streakPill } from '../widgets.js';

const me = await getMe();
const [{ subjects, categories, mock, pass_percent: passPercent }, overview, years, notes] = await Promise.all([
  api('/exam/categories'),
  me ? api('/exam/overview').catch(() => null) : null,
  api('/exam/years').catch(() => ({ sets: [] })),
  api('/exam/notes').catch(() => []),
]);
const noteByCat = new Map(notes.filter((n) => n.category_slug).map((n) => [n.category_slug, n]));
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
          ${noteByCat.has(c.slug) ? `<button class="btn btn--ghost btn--sm" data-note="${esc(noteByCat.get(c.slug).slug)}">📘 สรุป</button>` : ''}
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

// ---- exams by year ----
const SUBJECT_SHORT = { analytic: 'คิดวิเคราะห์', english: 'อังกฤษ', civil: 'ข้าราชการที่ดี' };
$('#years-meta').textContent = years.sets.length ? `${years.sets.length} ชุด · จับเวลาตามจำนวนข้อ (${years.full_paper?.total || 100} ข้อ = ${Math.round((years.full_paper?.minutes || 180) / 60)} ชม.)` : '';
if (years.sets.some((y) => y.original)) $('#years').insertAdjacentHTML('beforeend', '<p class="small muted" style="margin:12px 0 0">ชุดที่มีป้าย "แนวข้อสอบแต่งใหม่" ทีมสอบติด.ไทยแต่งขึ้นใหม่ทั้งหมดตามรูปแบบ หัวข้อ และระดับความยากของข้อสอบ ก.พ. ปีนั้น ไม่ใช่ข้อสอบจริงของสำนักงาน ก.พ. (สำนักงาน ก.พ. ไม่เผยแพร่ข้อสอบจริง)</p>');
$('#years-body').innerHTML = years.sets.length
  ? `<div class="year-grid">${years.sets.map((y) => `<button class="year-card" type="button" data-mode="year" data-year="${y.year}" data-round="${esc(y.round || '')}">
      <span class="year-card__year">ปี ${y.year}</span>
      <span class="year-card__round">${esc(y.round || 'ชุดหลัก')}</span>
      ${y.original ? '<span class="year-card__tag">แนวข้อสอบแต่งใหม่</span>' : ''}
      <span class="small muted">${y.total} ข้อ · ${y.minutes} นาที</span>
      <span class="year-card__subjects">${Object.entries(y.by_subject).map(([k, n]) => `<span class="chip">${SUBJECT_SHORT[k] || esc(k)} ${n}</span>`).join('')}</span>
    </button>`).join('')}</div>`
  : `<p class="muted">ยังไม่มีชุดข้อสอบตามปีในระบบ ระหว่างนี้ลอง <button class="linklike" type="button" data-mode="mock">ข้อสอบเสมือนจริง</button> ที่คละ 3 วิชาตามหลักสูตรภาค ก. ได้เลย</p>
     ${me?.role === 'admin' ? '<p class="small"><a href="/admin.html#questions">นำเข้าข้อสอบตามปี (ต้องระบุแหล่งที่มาและสิทธิ์การใช้งาน) →</a></p>' : ''}`;

// ---- study notes ----
const SUBJECT_ICON = Object.fromEntries(Object.entries(subjects).map(([k, s]) => [k, s.icon]));
$('#notes-body').innerHTML = notes.map((n) => `<button class="note-card reveal" type="button" data-note="${esc(n.slug)}">
  <span class="note-card__icon">${SUBJECT_ICON[n.subject] || '📘'}</span>
  <strong>${esc(n.title)}</strong><small>${esc(n.summary || '')}</small></button>`).join('') || '<p class="muted">กำลังเตรียมสรุปเนื้อหา</p>';

/** Notes use "## heading" sections; md() handles the paragraphs and lists inside each one. */
function renderNote(body) {
  return String(body).split(/^## +/m).map((part, i) => {
    if (!part.trim()) return '';
    if (i === 0 && !/^## /m.test(body.slice(0, 3))) return md(part);
    const [head, ...rest] = part.split('\n');
    return `<section><h3>${esc(head.trim())}</h3>${md(rest.join('\n'))}</section>`;
  }).join('');
}
const noteModal = $('#note-modal');
async function openNote(slug) {
  try {
    const n = await api(`/exam/notes/${encodeURIComponent(slug)}`);
    $('#note-title').textContent = n.title;
    $('#note-body').innerHTML = renderNote(n.body);
    noteModal.showModal();
    noteModal.querySelector('.modal__body').scrollTop = 0;
    history.replaceState(null, '', `#note-${slug}`);
  } catch (e) { toast(e.message, 'error'); }
}
noteModal.addEventListener('click', (e) => { if (e.target === noteModal || e.target.closest('[data-close]')) noteModal.close(); });
noteModal.addEventListener('close', () => { if (location.hash.startsWith('#note-')) history.replaceState(null, '', location.pathname); });
document.addEventListener('click', (e) => { const n = e.target.closest('[data-note]'); if (n) openNote(n.dataset.note); });
if (location.hash.startsWith('#note-')) openNote(decodeURIComponent(location.hash.slice(6)));

async function start(mode, categoryId, extra = {}) {
  if (!me) { location.href = `/auth.html?next=${encodeURIComponent('/exam.html')}`; return; }
  try {
    const count = mode === 'practice' ? 10 : 10;
    const { id } = await api('/exam/attempts', { method: 'POST', body: { mode, category_id: categoryId || null, count, ...extra } });
    location.href = `/exam-take.html?id=${id}`;
  } catch (e) {
    if (!handleQuota(e)) toast(e.message, 'error');
  }
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-mode]');
  if (!b || b.disabled) return;
  if (b.dataset.mode === 'year') {
    const label = `${b.querySelector('.year-card__tag') ? 'แนวข้อสอบ ' : ''}ปี ${b.dataset.year}${b.dataset.round ? ` (${b.dataset.round})` : ''}`;
    if (!confirm(`เริ่มทำข้อสอบ ${label} แบบจับเวลา? ส่งคำตอบได้ตลอดเวลา ระบบส่งให้อัตโนมัติเมื่อหมดเวลา`)) return;
    start('year', null, { year: Number(b.dataset.year), round: b.dataset.round || null });
    return;
  }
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
