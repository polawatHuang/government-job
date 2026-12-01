// Exam player: instant-feedback practice, timed exams, and the result/review screen.
import { $, $$, api, celebrate, esc, getMe, handleQuota, md, toast } from '../lib.js';

const me = await getMe();
if (!me) { location.replace(`/auth.html?next=${encodeURIComponent(location.pathname + location.search)}`); await new Promise(() => {}); }

const root = $('#exam-root');
const id = new URLSearchParams(location.search).get('id');
const KEYS = ['ก', 'ข', 'ค', 'ง'];
const SUBJECT_TH = { analytic: 'คิดวิเคราะห์', english: 'ภาษาอังกฤษ', civil: 'ข้าราชการที่ดี' };
let A; // attempt
let idx = 0;
let shownAt = Date.now();
let timerHandle;
let clockOffset = 0;

try {
  A = await api(`/exam/attempts/${id}`);
} catch (e) {
  root.innerHTML = `<div class="empty card" style="margin-top:24px"><div class="empty__art">😕</div><p>${esc(e.message)}</p><a class="btn btn--primary" href="/exam.html">กลับคลังข้อสอบ</a></div>`;
  await new Promise(() => {});
}
clockOffset = Date.parse(A.server_now) - Date.now();
const instant = A.mode === 'practice' || A.mode === 'review';
document.title = `${A.title} | สอบติด.ไทย`;

if (A.submitted_at) renderResult();
else {
  idx = Math.max(0, A.questions.findIndex((q) => q.chosen == null));
  if (idx === -1) idx = 0;
  renderPlayer();
}

// ------------------------------------------------------------------ player
function renderPlayer() {
  root.innerHTML = `
    <div class="exam-top">
      <div class="exam-top__row">
        <a class="btn btn--ghost btn--sm btn--icon" href="/exam.html" aria-label="ออก">✕</a>
        <div class="exam-progress" aria-hidden="true"><i id="prog"></i></div>
        <span class="small muted" id="counter"></span>
        ${A.deadline_at ? '<span class="timer" id="timer" role="timer">--:--</span>' : ''}
        ${instant ? '' : '<button class="btn btn--ghost btn--sm btn--icon" id="toggle-grid" aria-label="รายการข้อ">▦</button>'}
      </div>
      <div class="card hidden" id="grid-panel" style="margin-top:10px"><div class="qgrid" id="qgrid"></div></div>
    </div>
    <section class="qcard glass" id="qcard"></section>
    <div class="exam-nav" id="nav"></div>`;
  if (!instant) {
    $('#toggle-grid').onclick = () => $('#grid-panel').classList.toggle('hidden');
    $('#qgrid').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) go(Number(b.dataset.i)); });
  }
  if (A.deadline_at) startTimer();
  drawQuestion();
}

function drawQuestion() {
  const q = A.questions[idx];
  shownAt = Date.now();
  const answered = A.questions.filter((x) => x.chosen != null).length;
  $('#prog').style.width = `${(answered / A.questions.length) * 100}%`;
  $('#counter').textContent = `${idx + 1}/${A.questions.length}`;
  const revealed = q.correct != null;
  $('#qcard').innerHTML = `
    ${A.mode === 'khor' && idx === 0 ? '<p class="small muted" style="margin:0 0 8px">✦ แนวข้อสอบที่ AI สร้างจากวิชาในประกาศ และให้ AI อีกตัวตรวจคำตอบแล้ว ยังไม่ผ่านผู้เชี่ยวชาญ เจอข้อผิดกด "แจ้งข้อผิด" ได้</p>' : ''}
    <div class="qcard__meta"><span class="chip">${esc(q.category_name)}</span><span class="chip">${'★'.repeat(q.difficulty)}${'☆'.repeat(3 - q.difficulty)}</span>${q.ai_made && A.mode !== 'khor' ? '<span class="chip" title="ข้อนี้ MiniMax แต่ง และ AI อีกรอบแก้โจทย์ได้ตรงเฉลย เจอข้อผิดกดแจ้งได้">✦ AI แต่ง · ตรวจแล้ว</span>' : ''}${q.source ? `<span class="chip" title="ที่มาของข้อสอบ">ที่มา: ${esc(q.source)}</span>` : ''}
      ${instant ? '' : `<button class="chip chip--btn" id="flag" aria-pressed="${q.flagged}">${q.flagged ? '🚩 ทำเครื่องหมายแล้ว' : '🏳 ทำเครื่องหมาย'}</button>`}</div>
    <p class="qcard__stem">${esc(q.stem)}</p>
    <div class="choices" role="radiogroup">${q.choices.map((c, i) => {
      let cls = '';
      if (revealed) cls = i === q.correct ? 'is-correct' : i === q.chosen ? 'is-wrong' : '';
      else if (i === q.chosen) cls = 'is-chosen';
      return `<button class="choice ${cls}" data-i="${i}" role="radio" aria-checked="${i === q.chosen}" ${revealed ? 'disabled' : ''}>
        <span class="choice__key">${KEYS[i]}</span><span>${esc(c)}</span><span>${revealed && i === q.correct ? '✓' : revealed && i === q.chosen ? '✕' : ''}</span></button>`;
    }).join('')}</div>
    <div id="feedback">${revealed && instant ? feedbackHtml(q) : ''}</div>`;
  $$('.choice', $('#qcard')).forEach((b) => b.addEventListener('click', () => choose(Number(b.dataset.i))));
  $('#flag')?.addEventListener('click', toggleFlag);
  bindFeedback(q);
  drawNav();
  if (!instant) drawGrid();
  $('#qcard').scrollIntoView({ block: 'nearest' });
}

const PRAISE = ['🎉 ถูกต้อง!', '🔥 แม่นมาก!', '✨ สุดยอด!', '💯 เป๊ะเลย!', '🚀 เก่งจริง!', '🥳 ใช่เลย!', '🎯 ตรงเป้า!'];
const COMFORT = ['😅 ยังไม่ถูก', '🌱 เกือบแล้ว', '💪 ไม่เป็นไรนะ', '🤔 ข้อนี้หลอกนิดนึง'];
const pick = (arr, seed) => arr[Math.abs(seed) % arr.length];
function feedbackHtml(q) {
  return `<div class="feedback ${q.is_correct ? 'feedback--ok' : 'feedback--bad'}">
    <h3>${q.is_correct ? pick(PRAISE, q.id) : `${pick(COMFORT, q.id)} คำตอบคือ ${KEYS[q.correct]}`}</h3>
    <div class="prose md" id="expl">${q.explanation ? md(q.explanation) : '<p class="muted">ข้อนี้ยังไม่มีเฉลย ลองให้ AI อธิบาย</p>'}</div>
    <div class="feedback__actions">
      <button class="btn btn--ghost btn--sm" data-explain="${q.id}"><span class="ai-badge">✦</span> อธิบายแบบง่ายกว่านี้</button>
      <a class="btn btn--ghost btn--sm" href="/tutor.html?question=${q.id}">🤖 ถามครูติว</a>
      ${A.mode === 'khor' ? `<button class="btn btn--ghost btn--sm" data-report-q="${q.id}">🚩 แจ้งข้อผิด</button>` : ''}
    </div></div>`;
}

function bindFeedback(q) {
  $('[data-report-q]', $('#qcard'))?.addEventListener('click', async (e) => {
    const reason = prompt('ข้อนี้ผิดตรงไหน? (เช่น เฉลยผิด โจทย์กำกวม ข้อมูลไม่ถูกต้อง)');
    if (!reason) return;
    try { await api(`/exam/questions/${q.id}/report`, { method: 'POST', body: { reason } }); toast('ขอบคุณที่ช่วยตรวจ 🙏 ผู้ดูแลจะตรวจข้อนี้'); e.target.remove(); }
    catch (err) { toast(err.message, 'error'); }
  });
  $('[data-explain]', $('#qcard'))?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.innerHTML = '<span class="ai-badge">✦ AI กำลังอธิบาย…</span>';
    try {
      const { explanation } = await api(`/exam/questions/${q.id}/explain`, { method: 'POST', body: { style: 'simple' } });
      $('#expl').innerHTML = md(explanation);
      btn.remove();
    } catch (err) {
      if (!handleQuota(err)) toast(err.message, 'error');
      btn.disabled = false;
      btn.innerHTML = '<span class="ai-badge">✦</span> ลองอีกครั้ง';
    }
  });
}

function drawNav() {
  const q = A.questions[idx];
  const last = idx === A.questions.length - 1;
  const nav = $('#nav');
  if (instant) {
    nav.innerHTML = q.correct != null
      ? `<button class="btn btn--primary btn--glow" id="next">${last ? 'ดูสรุปผล 🏁' : 'ข้อต่อไป →'}</button>`
      : '<button class="btn btn--ghost" id="skip">ข้ามข้อนี้</button>';
    $('#next')?.addEventListener('click', () => (last ? submit() : go(idx + 1)));
    $('#skip')?.addEventListener('click', () => (last ? submit() : go(idx + 1)));
  } else {
    nav.innerHTML = `<button class="btn btn--ghost" id="prev" ${idx === 0 ? 'disabled' : ''}>← ก่อนหน้า</button>
      ${last ? '<button class="btn btn--primary btn--glow" id="finish">ส่งคำตอบ</button>' : '<button class="btn btn--primary" id="next">ถัดไป →</button>'}`;
    $('#prev').onclick = () => go(idx - 1);
    $('#next')?.addEventListener('click', () => go(idx + 1));
    $('#finish')?.addEventListener('click', confirmSubmit);
  }
}

function drawGrid() {
  $('#qgrid').innerHTML = A.questions.map((q, i) => `<button data-i="${i}" class="${q.chosen != null ? 'is-answered' : ''} ${i === idx ? 'is-current' : ''} ${q.flagged ? 'is-flagged' : ''}" aria-label="ข้อ ${i + 1}">${i + 1}</button>`).join('');
}

function go(i) { idx = Math.max(0, Math.min(A.questions.length - 1, i)); drawQuestion(); }

async function choose(i) {
  const q = A.questions[idx];
  if (q.correct != null) return;
  const time_ms = Date.now() - shownAt;
  const prev = q.chosen;
  q.chosen = i;
  if (!instant) { drawQuestion(); }
  try {
    const r = await api(`/exam/attempts/${A.id}/answers/${q.id}`, { method: 'PUT', body: { choice: i, time_ms } });
    if (instant) {
      Object.assign(q, { correct: r.correct, is_correct: r.is_correct, explanation: r.explanation });
      if (navigator.vibrate) navigator.vibrate(r.is_correct ? 30 : [40, 40, 40]);
      drawQuestion();
      if (r.is_correct) burst($$('.choice')[r.correct]);
      celebrate(r.game);
    }
  } catch (e) {
    q.chosen = prev;
    toast(e.message, 'error');
    if (e.code === 'expired') submit();
    else drawQuestion();
  }
}

async function toggleFlag() {
  const q = A.questions[idx];
  q.flagged = !q.flagged;
  drawQuestion();
  api(`/exam/attempts/${A.id}/answers/${q.id}`, { method: 'PUT', body: { flagged: q.flagged } }).catch(() => {});
}

function confirmSubmit() {
  const left = A.questions.filter((q) => q.chosen == null).length;
  if (left && !confirm(`ยังไม่ได้ตอบ ${left} ข้อ ต้องการส่งคำตอบเลยไหม?`)) return;
  submit();
}

async function submit() {
  clearInterval(timerHandle);
  root.innerHTML = '<div class="empty" style="padding:80px 0"><div class="empty__art">🧮</div><p class="ai-badge" style="font-size:1.1rem">กำลังตรวจคำตอบ…</p></div>';
  try { A = await api(`/exam/attempts/${A.id}/submit`, { method: 'POST' }); renderResult(); celebrate(A.game); }
  catch (e) { toast(e.message, 'error'); }
}

function startTimer() {
  const deadline = Date.parse(A.deadline_at);
  const el = $('#timer');
  const tick = () => {
    const left = Math.max(0, deadline - (Date.now() + clockOffset));
    const m = Math.floor(left / 60000);
    const s = Math.floor(left / 1000) % 60;
    el.textContent = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    el.classList.toggle('is-low', left < 60000);
    if (left <= 0) { toast('หมดเวลา! ระบบส่งคำตอบให้อัตโนมัติ'); submit(); }
  };
  tick();
  timerHandle = setInterval(tick, 1000);
}

// Keyboard: 1-4 / ก-ง to answer, → / Enter for next, ← for previous.
document.addEventListener('keydown', (e) => {
  if (!A || A.submitted_at || e.target.closest('input, textarea')) return;
  const n = '1234'.indexOf(e.key) >= 0 ? '1234'.indexOf(e.key) : KEYS.indexOf(e.key);
  if (n >= 0 && $('.choice')) { choose(n); return; }
  if (e.key === 'ArrowRight' || e.key === 'Enter') $('#next')?.click();
  if (e.key === 'ArrowLeft') $('#prev')?.click();
});

// ------------------------------------------------------------------ result
function renderResult() {
  document.body.classList.remove('no-tabbar');
  const pct = A.total ? Math.round((A.score / A.total) * 100) : 0;
  const pass = pct >= A.pass_percent;
  const subjects = Object.entries(A.breakdown?.subjects || {});
  const cats = (A.breakdown?.categories || []).sort((a, b) => a.correct / a.total - b.correct / b.total);
  const totalTime = cats.reduce((n, c) => n + c.time_ms, 0);
  root.innerHTML = `
    <section class="result-hero glass reveal">
      <div class="ring ${pass ? '' : pct >= 40 ? 'ring--warn' : 'ring--muted'}" style="--p:${pct}"><div class="ring__inner"><strong>${pct}%</strong><span>${A.score}/${A.total} ข้อ</span></div></div>
      <h1>${pass ? 'ผ่านเกณฑ์! 🎉' : pct >= 40 ? 'ใกล้แล้ว สู้ต่อ! 💪' : 'เริ่มต้นได้ดี ฝึกต่อนะ 🌱'}</h1>
      ${A.game?.xp ? `<p><span class="xp-chip">+${A.game.xp} XP</span>${A.game.streak ? ` <span class="streak-pill">🔥 ${A.game.streak}</span>` : ''}</p>` : ''}
      <p class="muted">${esc(A.title)} · เกณฑ์ผ่าน ${A.pass_percent}%${totalTime ? ` · เฉลี่ย ${Math.round(totalTime / 1000 / Math.max(1, A.total))} วินาที/ข้อ` : ''}</p>
      <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap">
        <a class="btn btn--primary" href="/exam.html">ทำชุดต่อไป</a>
        <a class="btn btn--ghost" href="/tutor.html">🤖 ปรึกษาครูติว</a>
      </div>
    </section>
    ${subjects.length > 1 ? `<section class="card reveal"><h2>คะแนนรายวิชา</h2><div class="bar-list">${subjects.map(([k, s]) => `<div class="bar-list__row"><span>${SUBJECT_TH[k] || k}</span><strong>${s.correct}/${s.total}</strong><div class="bar-list__track"><i style="width:${(s.correct / s.total) * 100}%"></i></div></div>`).join('')}</div></section>` : ''}
    ${cats.length ? `<section class="card reveal"><h2>จุดที่ควรฝึกเพิ่ม</h2><div class="bar-list">${cats.map((c) => `<div class="bar-list__row"><span>${esc(c.label)}</span><strong>${Math.round((c.correct / c.total) * 100)}%</strong><div class="bar-list__track"><i style="width:${Math.max(3, (c.correct / c.total) * 100)}%"></i></div></div>`).join('')}</div></section>` : ''}
    <section class="section">
      <div class="section__head"><h2>เฉลยทีละข้อ</h2><div class="view-toggle"><button aria-pressed="true" data-filter="all">ทั้งหมด</button><button aria-pressed="false" data-filter="wrong">เฉพาะข้อผิด</button></div></div>
      <div id="review" style="display:grid;gap:12px"></div>
    </section>`;
  const drawReview = (filter) => {
    $('#review').innerHTML = A.questions.map((q, i) => ({ q, i })).filter(({ q }) => filter === 'all' || !q.is_correct).map(({ q, i }) => `
      <article class="card" id="q-${q.id}">
        <div class="qcard__meta"><span class="chip ${q.is_correct ? 'chip--ok' : 'chip--danger'}">ข้อ ${i + 1} ${q.is_correct ? '✓' : q.chosen == null ? '— ไม่ได้ตอบ' : '✕'}</span><span class="chip">${esc(q.category_name)}</span></div>
        <p class="qcard__stem" style="font-size:1rem">${esc(q.stem)}</p>
        <div class="choices">${q.choices.map((c, j) => `<div class="choice ${j === q.correct ? 'is-correct' : j === q.chosen ? 'is-wrong' : ''}" style="animation:none"><span class="choice__key">${KEYS[j]}</span><span>${esc(c)}</span><span></span></div>`).join('')}</div>
        <div class="feedback ${q.is_correct ? 'feedback--ok' : 'feedback--bad'}" style="animation:none"><div class="prose md" id="expl-${q.id}">${q.explanation ? md(q.explanation) : '<p class="muted">ยังไม่มีเฉลย</p>'}</div>
          <div class="feedback__actions"><button class="btn btn--ghost btn--sm" data-explain-r="${q.id}"><span class="ai-badge">✦</span> อธิบายแบบง่าย</button><a class="btn btn--ghost btn--sm" href="/tutor.html?question=${q.id}">🤖 ถามครูติว</a></div></div>
      </article>`).join('') || '<p class="muted">ไม่มีข้อผิดเลย สุดยอด! 🏆</p>';
  };
  drawReview('all');
  $$('[data-filter]').forEach((b) => b.addEventListener('click', () => { $$('[data-filter]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); drawReview(b.dataset.filter); }));
  $('#review').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-explain-r]');
    if (!btn) return;
    const qid = btn.dataset.explainR;
    btn.disabled = true;
    btn.innerHTML = '<span class="ai-badge">✦ AI กำลังอธิบาย…</span>';
    try { const { explanation } = await api(`/exam/questions/${qid}/explain`, { method: 'POST', body: { style: 'simple' } }); $(`#expl-${qid}`).innerHTML = md(explanation); btn.remove(); }
    catch (err) { if (!handleQuota(err)) toast(err.message, 'error'); btn.disabled = false; btn.textContent = 'ลองอีกครั้ง'; }
  });
  if (pass) setTimeout(() => burst($('.ring'), 46), 400);
  import('../lib.js').then((m) => m.reveal());
}

// ------------------------------------------------------------------ confetti
function burst(el, n = 22) {
  if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const r = el.getBoundingClientRect();
  const colors = ['#6366f1', '#a855f7', '#ec4899', '#f59e0b', '#10b981'];
  for (let i = 0; i < n; i++) {
    const s = document.createElement('i');
    const angle = (Math.PI * 2 * i) / n;
    const dist = 60 + Math.random() * 90;
    Object.assign(s.style, { position: 'fixed', left: `${r.left + r.width / 2}px`, top: `${r.top + r.height / 2}px`, width: '9px', height: '9px', borderRadius: i % 2 ? '50%' : '2px', background: colors[i % colors.length], pointerEvents: 'none', zIndex: 300, transition: 'transform .8s cubic-bezier(.2,.8,.2,1), opacity .8s', transform: 'translate(-50%,-50%)' });
    document.body.append(s);
    requestAnimationFrame(() => { s.style.transform = `translate(${Math.cos(angle) * dist}px, ${Math.sin(angle) * dist}px) rotate(${Math.random() * 360}deg)`; s.style.opacity = '0'; });
    setTimeout(() => s.remove(), 850);
  }
}
