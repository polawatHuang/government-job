// Interactive parts of a (pre-rendered) job page.
import { $, $$, api, celebrate, esc, getMe, handleQuota, toast } from '../lib.js';

const root = $('[data-job-id]');
const job = JSON.parse(root.dataset.job);
const me = await getMe();
const loginUrl = `/auth.html?next=${encodeURIComponent(location.pathname)}`;

// ---------- live countdown in the ring (updates at midnight boundaries) ----------
// The static page was rendered at build time, so recompute days left on load.
const ring = $('.ring');
if (ring && job.apply_end) {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });
  const left = Math.round((Date.parse(job.apply_end) - Date.parse(today)) / 86400000);
  const strong = $('.ring__inner strong', ring);
  const span = $('.ring__inner span', ring);
  if (left < 0) { strong.textContent = 'ปิด'; span.textContent = 'รับสมัครแล้ว'; ring.style.setProperty('--p', 100); ring.className = 'ring ring--muted'; }
  else if (/^\d+$|วันนี้/.test(strong.textContent)) { strong.textContent = left === 0 ? 'วันนี้' : String(left); if (left <= 3) ring.className = 'ring ring--warn'; }
}

// ---------- save to my plan ----------
const saveBtn = $('[data-action="save-job"]');
let saved = false;
const paintSave = () => {
  saveBtn.textContent = saved ? '★ อยู่ในแผนของฉันแล้ว' : '☆ บันทึกเข้าแผนของฉัน';
  saveBtn.classList.toggle('is-saved', saved);
};
let savedChecklist = {};
if (me) {
  const list = await api('/me/saved').catch(() => []);
  const mine = list.find((x) => x.id === job.id);
  if (mine) { saved = true; savedChecklist = mine.checklist || {}; }
  paintSave();
}
saveBtn.addEventListener('click', async () => {
  if (!me) { location.href = loginUrl; return; }
  try {
    if (saved) { await api(`/me/saved/${job.id}`, { method: 'DELETE' }); saved = false; toast('นำออกจากแผนแล้ว'); }
    else {
      const r = await api(`/me/saved/${job.id}`, { method: 'POST' });
      saved = true;
      toast('⭐ บันทึกแล้ว! เราจะเตือนก่อนปิดรับสมัคร');
      burst(saveBtn);
      celebrate(r?.game);
    }
    paintSave();
  } catch (e) { toast(e.message, 'error'); }
});

// Reading a notice counts toward the "read postings" mission (once per posting per day).
if (me) setTimeout(() => api('/game/events', { method: 'POST', body: { type: 'view_job', posting_id: job.id } }).then(celebrate).catch(() => {}), 4000);

// ---------- document checklist (saved per user, or locally for guests) ----------
const LOCAL_KEY = `checklist:${job.id}`;
const boxes = $$('[data-checklist] input');
const progress = $('[data-checklist-progress]');
function readLocal() { try { return JSON.parse(localStorage.getItem(LOCAL_KEY) || '{}'); } catch { return {}; } }
const state = saved ? savedChecklist : readLocal();
boxes.forEach((b) => { b.checked = Boolean(state[b.dataset.idx]); });
const paintProgress = () => {
  if (!boxes.length) return;
  const done = boxes.filter((b) => b.checked).length;
  progress.textContent = `(${done}/${boxes.length})`;
  if (done === boxes.length) progress.textContent += ' 🎉 ครบแล้ว!';
};
paintProgress();
let saveTimer;
boxes.forEach((b) => b.addEventListener('change', () => {
  const value = Object.fromEntries(boxes.filter((x) => x.checked).map((x) => [x.dataset.idx, true]));
  paintProgress();
  if (boxes.every((x) => x.checked)) burst(b);
  try { localStorage.setItem(LOCAL_KEY, JSON.stringify(value)); } catch { /* private mode */ }
  if (saved) {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => api(`/me/saved/${job.id}/checklist`, { method: 'PUT', body: { checklist: value } }).catch(() => {}), 400);
  }
}));

// ---------- eligibility ----------
const elig = $('[data-eligibility]');
const VERDICT = {
  eligible: ['✅', 'สมัครได้!', 'คุณสมบัติตรงตามประกาศ'],
  maybe: ['🤔', 'น่าจะสมัครได้', 'มีบางข้อที่ควรตรวจสอบเพิ่ม'],
  not_eligible: ['⛔', 'คุณสมบัติยังไม่ตรง', 'ลองดูตำแหน่งอื่นที่เหมาะกับคุณ'],
  unknown: ['📝', 'กรอกโปรไฟล์ก่อน', 'เพื่อให้เราเช็คคุณสมบัติให้'],
};
function renderVerdict(v, reasons = [], tips = []) {
  const [icon, title, sub] = VERDICT[v] || VERDICT.unknown;
  return `<div class="elig__verdict elig__verdict--${v}"><span class="elig__icon">${icon}</span><div><strong>${title}</strong><span class="small">${sub}</span></div></div>
    ${reasons.length ? `<ul>${reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>` : ''}
    ${tips.length ? `<p class="small"><strong>แนะนำ:</strong></p><ul>${tips.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>` : ''}`;
}
if (me) {
  if (!me.onboarded) {
    elig.innerHTML = `${renderVerdict('unknown')}<a class="btn btn--primary btn--sm" href="/onboarding.html?next=${encodeURIComponent(location.pathname)}">กรอกโปรไฟล์ 1 นาที</a>`;
  } else {
    try {
      const r = await api(`/jobs/${job.id}/eligibility`);
      elig.innerHTML = renderVerdict(r.rules.verdict, r.rules.reasons)
        + (r.ai_available ? '<button class="btn btn--ghost btn--sm" data-ai-elig><span class="ai-badge">✦</span> ให้ AI วิเคราะห์ละเอียด</button>' : '');
      $('[data-ai-elig]')?.addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        btn.disabled = true;
        btn.innerHTML = '<span class="ai-badge">✦ AI กำลังวิเคราะห์…</span>';
        try {
          const x = await api(`/jobs/${job.id}/eligibility`, { query: { ai: 1 } });
          elig.innerHTML = renderVerdict(x.ai?.verdict || x.rules.verdict, x.ai?.reasons || x.rules.reasons, x.ai?.tips || [])
            + '<p class="disclaimer">วิเคราะห์โดย AI จากข้อมูลโปรไฟล์และประกาศ ผลจริงขึ้นกับการตรวจสอบของหน่วยงาน</p>';
        } catch (err) { if (!handleQuota(err)) toast(err.message, 'error'); btn.disabled = false; btn.textContent = 'ลองอีกครั้ง'; }
      });
    } catch (e) { elig.innerHTML = `<p class="muted">${esc(e.message)}</p>`; }
  }
}

// ---------- ask AI ----------
const log = $('[data-ask-log]');
const askForm = $('[data-ask-form]');
function bubble(text, who) {
  const b = document.createElement('div');
  b.className = `bubble bubble--${who}`;
  b.textContent = text;
  log.append(b);
  log.scrollTop = log.scrollHeight;
  return b;
}
/** Reveal an answer word-by-word for a streaming feel. */
async function typeOut(el, text) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { el.textContent = text; return; }
  const parts = text.split(/(\s+)/);
  el.textContent = '';
  for (let i = 0; i < parts.length; i++) {
    el.textContent += parts[i];
    if (i % 3 === 0) { log.scrollTop = log.scrollHeight; await new Promise((r) => setTimeout(r, 18)); }
  }
}
async function ask(question) {
  if (!me) { location.href = loginUrl; return; }
  bubble(question, 'me');
  const typing = document.createElement('div');
  typing.className = 'bubble bubble--ai bubble--typing';
  typing.innerHTML = '<span></span><span></span><span></span>';
  log.append(typing);
  log.scrollTop = log.scrollHeight;
  askForm.q.disabled = true;
  try {
    const { answer } = await api(`/jobs/${job.id}/ask`, { method: 'POST', body: { question } });
    typing.className = 'bubble bubble--ai';
    await typeOut(typing, answer);
  } catch (e) {
    typing.className = 'bubble bubble--ai';
    typing.textContent = `ขออภัย ${e.message}`;
    handleQuota(e);
  } finally {
    askForm.q.disabled = false;
    askForm.q.focus();
  }
}
askForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const q = askForm.q.value.trim();
  if (!q) return;
  askForm.q.value = '';
  ask(q);
});
$$('[data-ask-suggest] .chip').forEach((c) => c.addEventListener('click', () => ask(c.textContent)));

// ---------- ภาค ข. practice from this posting ----------
const khorBtn = document.querySelector('[data-action="khor"]');
const khorStatusEl = document.querySelector('[data-khor-status]');
let khor = null;
api(`/exam/khor/${job.id}`).then((k) => {
  khor = k;
  if (k.usable >= 5) khorStatusEl.textContent = `มีแนวข้อสอบ ${k.usable} ข้อ ตรวจด้วย AI 2 รอบแล้ว พร้อมฝึก`;
  else if (!k.ai_enabled) { khorStatusEl.textContent = 'ระบบ AI ยังไม่พร้อม'; khorBtn.disabled = true; }
}).catch(() => {});
khorBtn?.addEventListener('click', async () => {
  if (!me) { location.href = loginUrl; return; }
  khorBtn.disabled = true;
  try {
    if (!khor || khor.usable < 5) {
      khorStatusEl.innerHTML = '<span class="ai-badge">✦ AI กำลังอ่านวิชาที่สอบ แต่งข้อสอบ และตรวจคำตอบ… (ประมาณ 1 นาที)</span>';
      khor = await api(`/exam/khor/${job.id}/generate`, { method: 'POST' });
      if (khor.usable < 1) throw new Error('ยังสร้างข้อสอบที่ผ่านการตรวจไม่ได้ ลองใหม่อีกครั้งนะ');
    }
    const { id } = await api('/exam/attempts', { method: 'POST', body: { mode: 'khor', posting_id: job.id, count: 10 } });
    location.href = `/exam-take.html?id=${id}`;
  } catch (e) {
    if (!handleQuota(e)) toast(e.message, 'error');
    khorStatusEl.textContent = 'AI สร้างจากวิชาที่ประกาศนี้สอบ';
    khorBtn.disabled = false;
  }
});

// ---------- in-page PDF viewer ----------
document.querySelector('[data-action="view-pdf"]')?.addEventListener('click', async () => {
  const { openPdf } = await import('../pdfviewer.js');
  openPdf(`/api/jobs/${job.id}/pdf`, { title: job.title, sourceUrl: document.querySelector('.doc-link')?.href });
});

// ---------- share & calendar ----------
$('[data-action="share"]')?.addEventListener('click', async () => {
  const data = { title: document.title, url: location.href };
  try {
    if (navigator.share) await navigator.share(data);
    else { await navigator.clipboard.writeText(location.href); toast('คัดลอกลิงก์แล้ว'); }
  } catch { /* cancelled */ }
});
$('[data-action="add-calendar"]')?.addEventListener('click', () => {
  const ev = [];
  const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const day = (iso) => iso.replace(/-/g, '');
  const next = (iso) => new Date(Date.parse(iso) + 86400000).toISOString().slice(0, 10).replace(/-/g, '');
  const add = (iso, title) => iso && ev.push(`BEGIN:VEVENT\r\nUID:${job.id}-${day(iso)}-${title.length}@sobtid\r\nDTSTAMP:${stamp}\r\nDTSTART;VALUE=DATE:${day(iso)}\r\nDTEND;VALUE=DATE:${next(iso)}\r\nSUMMARY:${title}\r\nURL:${location.href}\r\nBEGIN:VALARM\r\nTRIGGER:-P2D\r\nACTION:DISPLAY\r\nDESCRIPTION:${title}\r\nEND:VALARM\r\nEND:VEVENT`);
  add(job.apply_end, `วันปิดรับสมัคร: ${job.title}`);
  add(job.exam_date, `วันสอบ: ${job.title}`);
  if (!ev.length) { toast('ประกาศนี้ไม่มีวันที่ให้เพิ่มลงปฏิทิน', 'error'); return; }
  const ics = `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//sobtid//TH\r\n${ev.join('\r\n')}\r\nEND:VCALENDAR`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
  a.download = `job-${job.id}.ics`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

// ---------- tiny celebration ----------
function burst(el) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const r = el.getBoundingClientRect();
  const colors = ['#6366f1', '#a855f7', '#ec4899', '#f59e0b', '#10b981'];
  for (let i = 0; i < 22; i++) {
    const s = document.createElement('i');
    const angle = (Math.PI * 2 * i) / 22;
    const dist = 50 + Math.random() * 60;
    Object.assign(s.style, {
      position: 'fixed', left: `${r.left + r.width / 2}px`, top: `${r.top + r.height / 2}px`, width: '8px', height: '8px',
      borderRadius: i % 2 ? '50%' : '2px', background: colors[i % colors.length], pointerEvents: 'none', zIndex: 300,
      transition: 'transform .7s cubic-bezier(.2,.8,.2,1), opacity .7s', transform: 'translate(-50%,-50%)',
    });
    document.body.append(s);
    requestAnimationFrame(() => {
      s.style.transform = `translate(${Math.cos(angle) * dist}px, ${Math.sin(angle) * dist}px) rotate(${Math.random() * 360}deg)`;
      s.style.opacity = '0';
    });
    setTimeout(() => s.remove(), 750);
  }
}
