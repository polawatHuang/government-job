// AI mock interview (ภาค ค.): setup → one question at a time (type or speak) → scored report.
import { $, api, celebrate, esc, getMe, handleQuota, md, reveal, thDate, toast } from '../lib.js';

const me = await getMe();
if (!me) { location.replace(`/auth.html?next=${encodeURIComponent(location.pathname + location.search)}`); await new Promise(() => {}); }

const root = $('#iv-root');
const params = new URLSearchParams(location.search);
const postingId = Number(params.get('posting')) || null;
const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
let S = null; // current session view
let timer = 0;
let rec = null;

const say = (text) => {
  if (!('speechSynthesis' in window)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'th-TH';
  u.rate = 0.95;
  const face = $('.iv-committee');
  u.onstart = () => face?.classList.add('is-speaking');
  u.onend = () => face?.classList.remove('is-speaking');
  speechSynthesis.speak(u);
};

// ---------------------------------------------------------------- setup
async function setup() {
  let posting = null;
  if (postingId) posting = await api(`/jobs/${postingId}`).catch(() => null);
  const past = await api('/interview/sessions').catch(() => []);
  root.innerHTML = `
    <section class="iv-panel glass reveal">
      <div class="iv-committee"><img src="/img/mascot.svg" alt=""><div><h2 style="margin:0">ซ้อมสัมภาษณ์ภาค ค. 🎤</h2>
        <p class="muted" style="margin:4px 0 0">กรรมการ AI ถาม 5 ข้อตามตำแหน่งจริง ตอบด้วยการพิมพ์หรือพูดก็ได้ แล้วรับคะแนน 4 ด้านพร้อมคำแนะนำ</p></div></div>
      <form id="iv-setup" style="margin-top:16px">
        ${posting ? `<div class="status-banner" style="background:var(--surface)">📌 ตำแหน่ง <strong>${esc(posting.position || posting.title)}</strong> · ${esc(posting.agency || '')}</div>`
          : `<label class="field"><span>ตำแหน่งที่จะสอบ</span><input class="input" name="position" required maxlength="191" placeholder="เช่น นักวิชาการคอมพิวเตอร์ปฏิบัติการ"></label>
             <label class="field"><span>หน่วยงาน (ถ้ามี)</span><input class="input" name="agency" maxlength="191" placeholder="เช่น กรมสรรพากร"></label>`}
        <div class="iv-mode">
          <label class="option"><input type="radio" name="mode" value="coach" checked><span><em>🧑‍🏫</em>โหมดโค้ช<small class="muted">คำแนะนำทุกข้อ</small></span></label>
          <label class="option"><input type="radio" name="mode" value="real"><span><em>🏛️</em>โหมดเหมือนจริง<small class="muted">สรุปผลตอนจบ</small></span></label>
        </div>
        <button class="btn btn--primary btn--glow btn--block" id="iv-start">เริ่มสัมภาษณ์</button>
        <p class="small muted" style="margin-top:10px">💡 เคล็ดลับ: ตอบแบบ STAR (สถานการณ์ → หน้าที่ → สิ่งที่ทำ → ผลลัพธ์) และเชื่อมกับงานของหน่วยงานเสมอ</p>
      </form>
    </section>
    ${past.length ? `<section class="card reveal" style="margin-top:16px"><h2>ประวัติการซ้อม</h2><div class="table-wrap"><table><tbody>${past.map((h) => `<tr>
      <td><a href="?session=${h.id}">${esc(h.position)}</a><br><span class="small muted">${esc(h.agency || '')}</span></td>
      <td>${h.status === 'finished' ? `<strong>${h.overall_score}</strong>/100` : '<span class="chip chip--info">ทำต่อ</span>'}</td>
      <td class="small muted">${thDate(String(h.created_at).slice(0, 10))}</td></tr>`).join('')}</tbody></table></div></section>` : ''}`;
  reveal(root);
  $('#iv-setup').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const btn = $('#iv-start');
    btn.disabled = true;
    btn.innerHTML = '<span class="ai-badge" style="color:#fff;-webkit-text-fill-color:#fff">✦ กรรมการกำลังเตรียมคำถาม…</span>';
    try {
      S = await api('/interview/sessions', { method: 'POST', body: { posting_id: postingId, position: f.position?.value, agency: f.agency?.value, mode: f.mode.value } });
      window.history.replaceState(null, '', `?session=${S.id}`);
      stage();
    } catch (err) {
      if (!handleQuota(err)) toast(err.message, 'error');
      btn.disabled = false;
      btn.textContent = 'เริ่มสัมภาษณ์';
    }
  });
}

// ---------------------------------------------------------------- stage
function stage() {
  clearInterval(timer);
  if (S.status === 'finished') { report(); return; }
  const current = S.turns.find((t) => t.idx === S.next_idx);
  const last = [...S.turns].reverse().find((t) => t.answer);
  if (!current) { finish(); return; }
  const showFeedback = S.mode === 'coach' && last?.feedback && last.idx === S.next_idx - 1;
  root.innerHTML = `
    <div class="iv-progress" aria-label="ความคืบหน้า">${Array.from({ length: S.total }, (_, i) => `<i class="${i + 1 < S.next_idx ? 'is-done' : i + 1 === S.next_idx ? 'is-current' : ''}"></i>`).join('')}</div>
    ${showFeedback ? feedbackCard(last) : ''}
    <section class="iv-panel glass">
      <div class="iv-committee"><img src="/img/mascot.svg" alt="กรรมการ"><div style="flex:1">
        <span class="chip">${esc(current.focus || 'คำถาม')} · ข้อ ${current.idx}/${S.total}</span>
        <p class="iv-q" style="margin-top:8px">${esc(current.question)}</p></div></div>
      <div class="iv-tools"><button type="button" class="btn btn--ghost btn--sm" id="iv-say">🔊 ฟังคำถาม</button><span class="iv-timer" id="iv-timer">0:00</span></div>
    </section>
    <form class="iv-answer" id="iv-form" style="margin-top:14px">
      <label class="sr-only" for="iv-text">คำตอบของคุณ</label>
      <textarea id="iv-text" placeholder="พิมพ์คำตอบ หรือกดไมค์แล้วพูด (แนะนำ 1-2 นาที)" maxlength="4000"></textarea>
      <div class="iv-tools">
        ${SpeechRec ? '<button type="button" class="iv-mic" id="iv-mic" aria-label="พูดตอบ" title="พูดตอบ">🎙️</button><span class="small muted" id="iv-mic-hint">กดเพื่อพูด</span>' : '<span class="small muted">เบราว์เซอร์นี้ไม่รองรับการพูด พิมพ์ตอบได้เลย</span>'}
        <button type="button" class="btn btn--ghost btn--sm" id="iv-end" style="margin-left:auto">จบการสัมภาษณ์</button>
        <button class="btn btn--primary" id="iv-send">ส่งคำตอบ</button>
      </div>
    </form>`;
  const t0 = Date.now();
  timer = setInterval(() => { const s = Math.floor((Date.now() - t0) / 1000); const el = $('#iv-timer'); if (el) el.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }, 1000);
  $('#iv-say').addEventListener('click', () => say(current.question));
  if (!showFeedback) setTimeout(() => say(current.question), 400);
  bindMic();
  $('#iv-end').addEventListener('click', () => { if (confirm('จบตอนนี้เลยไหม? ข้อที่ยังไม่ตอบจะได้ 0 คะแนน')) finish(); });
  $('#iv-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const answer = $('#iv-text').value.trim();
    if (answer.length < 5) { toast('ลองตอบให้ยาวขึ้นอีกนิดนะ', 'error'); return; }
    stopMic();
    const btn = $('#iv-send');
    btn.disabled = true;
    btn.innerHTML = S.mode === 'coach' ? '<span class="ai-badge" style="color:#fff;-webkit-text-fill-color:#fff">✦ โค้ชกำลังประเมิน…</span>' : 'กำลังบันทึก…';
    try {
      S = await api(`/interview/sessions/${S.id}/answer`, { method: 'POST', body: { idx: current.idx, answer } });
      if (!S.next_idx) finish(); else stage();
    } catch (err) { if (!handleQuota(err)) toast(err.message, 'error'); btn.disabled = false; btn.textContent = 'ส่งคำตอบ'; }
  });
}

function scoreBars(scores) {
  return `<div class="iv-scores">${Object.entries(S.criteria).map(([k, label]) => `<div class="iv-score"><span>${esc(label)}</span>
    <div class="bar-list__track"><i style="width:${(scores[k] / 5) * 100}%"></i></div><strong>${scores[k]}/5</strong></div>`).join('')}</div>`;
}
function feedbackCard(t) {
  const f = t.feedback;
  return `<section class="card ai-card" style="margin-bottom:14px">
    <header class="ai-card__head"><span class="ai-badge">✦ คำแนะนำข้อ ${t.idx}</span></header>
    ${scoreBars(f.scores)}
    ${f.strengths.length ? `<p class="small"><strong>👍 ดีแล้ว:</strong> ${f.strengths.map(esc).join(' · ')}</p>` : ''}
    ${f.improve.length ? `<p class="small"><strong>🛠 ปรับได้อีก:</strong> ${f.improve.map(esc).join(' · ')}</p>` : ''}
    ${f.better_answer ? `<details><summary class="small">ดูตัวอย่างโครงคำตอบที่ดีขึ้น</summary><div class="md small" style="margin-top:6px">${md(f.better_answer)}</div></details>` : ''}
  </section>`;
}

// ---------------------------------------------------------------- voice input
function bindMic() {
  const btn = $('#iv-mic');
  if (!btn) return;
  btn.addEventListener('click', () => (rec ? stopMic() : startMic()));
}
function startMic() {
  const area = $('#iv-text');
  rec = new SpeechRec();
  rec.lang = 'th-TH';
  rec.continuous = true;
  rec.interimResults = true;
  const base = area.value ? `${area.value.trim()} ` : '';
  rec.onresult = (e) => {
    let text = '';
    for (let i = 0; i < e.results.length; i++) text += e.results[i][0].transcript;
    area.value = base + text;
  };
  rec.onerror = (e) => { toast(e.error === 'not-allowed' ? 'กรุณาอนุญาตให้ใช้ไมโครโฟน' : 'ฟังไม่ชัด ลองอีกครั้งนะ', 'error'); stopMic(); };
  rec.onend = () => { if (rec) stopMic(); };
  rec.start();
  $('#iv-mic').classList.add('is-on');
  $('#iv-mic-hint').textContent = 'กำลังฟัง… กดอีกครั้งเพื่อหยุด';
}
function stopMic() {
  try { rec?.stop(); } catch { /* already stopped */ }
  rec = null;
  $('#iv-mic')?.classList.remove('is-on');
  const hint = $('#iv-mic-hint');
  if (hint) hint.textContent = 'กดเพื่อพูด';
}

// ---------------------------------------------------------------- report
async function finish() {
  clearInterval(timer);
  stopMic();
  root.innerHTML = '<div class="empty" style="padding:70px 0"><div class="empty__art">📋</div><p class="ai-badge" style="font-size:1.1rem">กรรมการกำลังสรุปผล…</p></div>';
  try {
    S = await api(`/interview/sessions/${S.id}/finish`, { method: 'POST' });
    celebrate({ badges: S.badges || [] });
    report();
  } catch (err) { if (!handleQuota(err)) toast(err.message, 'error'); }
}

function report() {
  const r = S.report || {};
  const tone = S.overall_score >= 80 ? '' : S.overall_score >= 60 ? 'ring--warn' : 'ring--muted';
  const weakest = S.turns.find((t) => t.idx === r.weakest_idx);
  root.innerHTML = `
    <section class="result-hero glass reveal">
      <div class="ring ${tone}" style="--p:${S.overall_score || 0}"><div class="ring__inner"><strong>${S.overall_score ?? 0}</strong><span>คะแนนสัมภาษณ์</span></div></div>
      <h1>${S.overall_score >= 80 ? 'พร้อมเจอกรรมการแล้ว! 🌠' : S.overall_score >= 60 ? 'ดีมาก ขัดเกลาอีกนิด 💪' : 'เริ่มต้นได้ดี ซ้อมอีกรอบนะ 🌱'}</h1>
      <p class="muted">${esc(S.position)}${S.agency ? ` · ${esc(S.agency)}` : ''} · ตอบ ${r.answered ?? 0}/${S.total} ข้อ</p>
      ${r.summary ? `<p>${esc(r.summary)}</p>` : ''}
      <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap"><a class="btn btn--primary" href="${postingId ? `?posting=${postingId}` : '?'}">ซ้อมอีกรอบ</a><a class="btn btn--ghost" href="/exam.html">กลับไปฝึกสอบ</a></div>
    </section>
    ${r.per_criterion ? `<section class="card reveal"><h2>คะแนนรายด้าน</h2>${scoreBars(r.per_criterion)}</section>` : ''}
    <div class="dash-grid">
      ${r.top_strengths?.length ? `<section class="card reveal"><h2>👍 จุดแข็ง</h2><ul class="bullets">${r.top_strengths.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></section>` : ''}
      ${r.top_improvements?.length ? `<section class="card reveal"><h2>🛠 สิ่งที่ควรปรับ</h2><ul class="bullets">${r.top_improvements.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>${r.practice_next ? `<p class="small"><strong>ซ้อมต่อ:</strong> ${esc(r.practice_next)}</p>` : ''}</section>` : ''}
    </div>
    ${weakest?.feedback ? `<section class="card reveal" style="margin-top:16px"><h2>ข้อที่ควรซ้อมเพิ่ม: ข้อ ${weakest.idx}</h2><p><strong>${esc(weakest.question)}</strong></p><p class="muted small">คำตอบของคุณ: ${esc(weakest.answer || '-')}</p>
      ${weakest.feedback.better_answer ? `<div class="feedback feedback--ok" style="animation:none"><strong>ลองตอบแบบนี้:</strong><div class="md">${md(weakest.feedback.better_answer)}</div></div>` : ''}</section>` : ''}
    <section class="section"><h2>ทบทวนทุกข้อ</h2><div style="display:grid;gap:10px">${S.turns.map((t) => `<details class="card"><summary><strong>ข้อ ${t.idx}</strong> ${esc(t.question)}</summary>
      <p class="small muted" style="margin-top:8px">คำตอบ: ${esc(t.answer || '(ไม่ได้ตอบ)')}</p>${t.feedback ? scoreBars(t.feedback.scores) : ''}</details>`).join('')}</div></section>`;
  reveal(root);
}

// ---------------------------------------------------------------- boot
const sessionId = Number(params.get('session')) || null;
if (sessionId) {
  try { S = await api(`/interview/sessions/${sessionId}`); stage(); } catch { setup(); }
} else await setup();
