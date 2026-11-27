// Offline practice from a downloaded pack (localStorage). Answers queue up and sync when back online.
import { $, $$, api, celebrate, esc, getMe, md, toast } from '../lib.js';

const PACK = 'offline-pack';
const QUEUE = 'offline-queue';
const KEYS = ['ก', 'ข', 'ค', 'ง'];
const root = $('#offline-root');
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { toast('พื้นที่จัดเก็บในเครื่องเต็ม', 'error'); } };

async function sync() {
  const queue = read(QUEUE, []);
  if (!queue.length || !navigator.onLine) return;
  try {
    const r = await api('/exam/offline-sync', { method: 'POST', body: { answers: queue } });
    write(QUEUE, []);
    if (r.synced) { toast(`☁️ ซิงก์ผลออฟไลน์ ${r.synced} ข้อแล้ว`); celebrate({ xp: r.xp }); }
  } catch { /* stay queued */ }
}

async function download() {
  const btn = $('#dl');
  if (btn) { btn.disabled = true; btn.textContent = 'กำลังดาวน์โหลด…'; }
  try {
    const pack = await api('/exam/offline-pack');
    write(PACK, { ...pack, index: 0, correct: 0 });
    render();
  } catch (e) {
    toast(e.message, 'error');
    if (btn) { btn.disabled = false; btn.textContent = '⬇️ ดาวน์โหลด 30 ข้อ'; }
  }
}

function render() {
  const pack = read(PACK, null);
  const queued = read(QUEUE, []).length;
  if (!pack?.questions?.length) {
    root.innerHTML = `<div class="empty card"><div class="empty__art">📦</div><h1 style="font-size:1.5rem">ฝึกข้อสอบแบบออฟไลน์</h1>
      <p class="muted">ดาวน์โหลดข้อสอบ 30 ข้อเก็บไว้ในเครื่อง (เน้นข้อที่ควรทบทวน) แล้วฝึกได้แม้ไม่มีเน็ต บนรถ บนเครื่องบิน</p>
      ${navigator.onLine ? '<button class="btn btn--primary btn--glow" id="dl">⬇️ ดาวน์โหลด 30 ข้อ</button>' : '<p class="muted">ต้องออนไลน์ก่อนเพื่อดาวน์โหลด</p>'}</div>`;
    $('#dl')?.addEventListener('click', download);
    return;
  }
  if (pack.index >= pack.questions.length) {
    root.innerHTML = `<section class="result-hero glass"><div class="ring" style="--p:${Math.round((pack.correct / pack.questions.length) * 100)}"><div class="ring__inner"><strong>${pack.correct}</strong><span>จาก ${pack.questions.length} ข้อ</span></div></div>
      <h1>ฝึกครบชุดแล้ว! 🎉</h1><p class="muted">${queued ? `รอซิงก์ ${queued} ข้อเมื่อออนไลน์` : 'ซิงก์ผลเรียบร้อยแล้ว'}</p>
      ${navigator.onLine ? '<button class="btn btn--primary" id="dl">⬇️ ดาวน์โหลดชุดใหม่</button>' : ''}</section>`;
    $('#dl')?.addEventListener('click', download);
    return;
  }
  const q = pack.questions[pack.index];
  root.innerHTML = `
    <div class="exam-top"><div class="exam-top__row"><a class="btn btn--ghost btn--sm btn--icon" href="/exam.html" aria-label="ออก">✕</a>
      <div class="exam-progress"><i style="width:${(pack.index / pack.questions.length) * 100}%"></i></div><span class="small muted">${pack.index + 1}/${pack.questions.length}</span>
      <span class="chip">${navigator.onLine ? '🟢 ออนไลน์' : '📴 ออฟไลน์'}</span></div></div>
    <section class="qcard glass"><div class="qcard__meta"><span class="chip">${esc(q.category_name)}</span></div>
      <p class="qcard__stem">${esc(q.stem)}</p>
      <div class="choices">${q.choices.map((c, i) => `<button class="choice" data-i="${i}"><span class="choice__key">${KEYS[i]}</span><span>${esc(c)}</span><span></span></button>`).join('')}</div>
      <div id="fb"></div></section>
    <div class="exam-nav" id="nav"></div>`;
  $$('.choice').forEach((b) => b.addEventListener('click', () => answer(Number(b.dataset.i))));
}

function answer(i) {
  const pack = read(PACK, null);
  const q = pack.questions[pack.index];
  const ok = i === q.answer_index;
  $$('.choice').forEach((b, j) => { b.disabled = true; if (j === q.answer_index) b.classList.add('is-correct'); else if (j === i) b.classList.add('is-wrong'); });
  $('#fb').innerHTML = `<div class="feedback ${ok ? 'feedback--ok' : 'feedback--bad'}"><h3>${ok ? '🎉 ถูกต้อง!' : `😅 คำตอบคือ ${KEYS[q.answer_index]}`}</h3><div class="prose md">${md(q.explanation || '')}</div></div>`;
  write(QUEUE, [...read(QUEUE, []), { qid: q.id, choice: i }]);
  write(PACK, { ...pack, index: pack.index + 1, correct: pack.correct + (ok ? 1 : 0) });
  $('#nav').innerHTML = '<button class="btn btn--primary btn--glow" id="next">ข้อต่อไป →</button>';
  $('#next').addEventListener('click', render);
  sync();
}

const me = await getMe().catch(() => null);
if (!me && navigator.onLine) { location.replace('/auth.html?next=/exam-offline.html'); await new Promise(() => {}); }
addEventListener('online', () => { sync(); render(); });
addEventListener('offline', render);
render();
sync();
