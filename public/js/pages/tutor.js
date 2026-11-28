// AI tutor chat: conversations + streamed replies (SSE over fetch).
import { $, api, celebrate, esc, getMe, handleQuota, md, toast } from '../lib.js';

const me = await getMe();
if (!me) { location.replace(`/auth.html?next=${encodeURIComponent(location.pathname + location.search)}`); await new Promise(() => {}); }

const params = new URLSearchParams(location.search);
const log = $('#log');
const form = $('#tutor-form');
const input = form.q;
let convId = params.get('c') ? Number(params.get('c')) : null;
let busy = false;
const KEYS = ['ก', 'ข', 'ค', 'ง'];

function bubble(role, html, extraClass = '') {
  const b = document.createElement('div');
  b.className = `bubble bubble--${role === 'user' ? 'me' : 'ai'} ${role === 'user' ? '' : 'md'} ${extraClass}`;
  b.innerHTML = html;
  log.append(b);
  log.scrollTop = log.scrollHeight;
  return b;
}

function greet() {
  log.innerHTML = '';
  bubble('assistant', md(`สวัสดี ${me.display_name}! 👋 ครูติวพร้อมช่วยแล้ว\nถามได้เลย ไม่ว่าจะเป็นโจทย์ที่ทำไม่ได้ เทคนิคทำข้อสอบ หรือวางแผนอ่านหนังสือ`));
}

async function loadList() {
  const list = await api('/tutor/conversations').catch(() => []);
  $('#conv-list').innerHTML = list.length
    ? list.map((c) => `<a class="conv" href="?c=${c.id}" aria-current="${c.id === convId}">${c.question_id ? '📝 ' : '💬 '}${esc(c.title)}</a>`).join('')
    : '<p class="small muted">ยังไม่มีบทสนทนา</p>';
}

async function openConversation(id) {
  const c = await api(`/tutor/conversations/${id}`);
  convId = c.id;
  history.replaceState(null, '', `?c=${c.id}`);
  greet();
  if (c.question) {
    const ctx = $('#tutor-context');
    ctx.classList.remove('hidden');
    ctx.textContent = `📝 ${c.question.stem}\n${c.question.choices.map((x, i) => `${KEYS[i]}) ${x}`).join('   ')}`;
    $('#tutor-sub').textContent = 'กำลังติวข้อสอบข้อนี้';
  }
  for (const m of c.messages) bubble(m.role, m.role === 'user' ? esc(m.content) : md(m.content));
  $('#starter').classList.toggle('hidden', c.messages.length > 0);
  if (c.question && !c.messages.length) {
    $('#starter').innerHTML = ['ใบ้ให้หน่อย ยังไม่ต้องเฉลย', 'อธิบายวิธีคิดข้อนี้ทีละขั้น', 'ทำไมตัวเลือกที่ฉันเลือกถึงผิด', 'ขอโจทย์คล้ายกันอีก 1 ข้อ']
      .map((t) => `<button class="chip chip--btn">${t}</button>`).join('');
  }
}

async function ensureConversation() {
  if (convId) return convId;
  const { id } = await api('/tutor/conversations', { method: 'POST', body: {} });
  convId = id;
  history.replaceState(null, '', `?c=${id}`);
  return id;
}

async function send(text) {
  if (busy || !text.trim()) return;
  busy = true;
  form.classList.add('is-thinking');
  $('#starter').classList.add('hidden');
  bubble('user', esc(text));
  input.value = '';
  input.style.height = '';
  const reply = bubble('assistant', '<span></span><span></span><span></span>', 'bubble--typing');
  let full = '';
  try {
    const id = await ensureConversation();
    const res = await fetch(`/api/tutor/conversations/${id}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
      body: JSON.stringify({ content: text }),
    });
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      throw Object.assign(new Error(j.error?.message || 'ส่งข้อความไม่สำเร็จ'), { code: j.error?.code });
    }
    reply.classList.remove('bubble--typing');
    reply.classList.add('cursor');
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const line = buf.slice(0, i).replace(/^data:\s*/, '');
        buf = buf.slice(i + 2);
        let ev;
        try { ev = JSON.parse(line); } catch { continue; }
        if (ev.delta) { full += ev.delta; reply.innerHTML = md(full); log.scrollTop = log.scrollHeight; }
        if (ev.error) throw new Error(ev.error);
        if (ev.done) celebrate(ev.game);
        if (ev.refs?.length) {
          const refsEl = document.createElement('div');
          refsEl.className = 'chips tutor-refs';
          refsEl.innerHTML = `<span class="small muted">📚 อ้างอิงที่ตรวจแล้ว:</span>${ev.refs.map((x) => (x.url ? `<a class="chip chip--ok" href="${esc(x.url)}" target="_blank" rel="noopener" title="${esc(x.title)}">${esc(x.label)}</a>` : `<span class="chip chip--ok" title="${esc(x.title)}">${esc(x.label)}</span>`)).join('')}`;
          reply.after(refsEl);
        }
      }
    }
    reply.classList.remove('cursor');
    if (!full) reply.innerHTML = md('…');
    loadList();
    refreshQuota();
  } catch (e) {
    reply.classList.remove('bubble--typing', 'cursor');
    reply.innerHTML = `<p>ขออภัย ${esc(e.message)}</p>`;
    handleQuota(e);
  } finally {
    busy = false;
    form.classList.remove('is-thinking');
    input.focus();
  }
}

async function refreshQuota() {
  try {
    const b = await api('/billing/me');
    const limit = b.limits.tutor_message;
    $('#quota-left').textContent = limit == null ? '' : `เหลือ ${Math.max(0, limit - (b.usage.tutor_message || 0))}/${limit} วันนี้`;
  } catch { /* ignore */ }
}

form.addEventListener('submit', (e) => { e.preventDefault(); send(input.value); });
input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(input.value); } });
input.addEventListener('input', () => { input.style.height = 'auto'; input.style.height = `${Math.min(140, input.scrollHeight)}px`; });
$('#starter').addEventListener('click', (e) => { const c = e.target.closest('.chip'); if (c) send(c.textContent); });
const fresh = () => { location.href = '/tutor.html'; };
$('#new-conv').onclick = fresh;
$('#new-conv-m').onclick = fresh;

try {
  if (params.get('question')) {
    const { id } = await api('/tutor/conversations', { method: 'POST', body: { question_id: Number(params.get('question')) } });
    await openConversation(id);
  } else if (convId) {
    await openConversation(convId);
  } else {
    greet();
  }
} catch (e) { toast(e.message, 'error'); greet(); }
loadList();
refreshQuota();
