// "น้องติด" — floating AI assistant (bottom-right) on every page.
// Conversation lives in sessionStorage only; the server keeps nothing but token usage.
import { $, askConsent, esc, getMe, md } from './lib.js';

const KEY = 'chatbot:v1';
const read = () => { try { return JSON.parse(sessionStorage.getItem(KEY)) || []; } catch { return []; } };
const write = (m) => { try { sessionStorage.setItem(KEY, JSON.stringify(m.slice(-20))); } catch { /* private mode */ } };
const SUGGEST = {
  '/jobs.html': ['หางานใกล้บ้านยังไง?', 'ไม่มีภาค ก. สมัครอะไรได้บ้าง?'],
  '/exam.html': ['ควรเริ่มฝึกหมวดไหนก่อน?', 'ข้อสอบเสมือนจริงคืออะไร?'],
  default: ['เว็บนี้ทำอะไรได้บ้าง?', 'สอบภาค ก. ต้องเตรียมตัวยังไง?', 'พนักงานราชการกับข้าราชการต่างกันยังไง?'],
};

export async function initChatbot() {
  const me = await getMe();
  document.body.insertAdjacentHTML('beforeend', `
    <div class="bot-dock" id="bot-dock">
      <button class="bot-hide" id="bot-hide" type="button" aria-label="ซ่อนน้องติด" title="ซ่อนน้องติด">✕</button>
      <button class="bot-fab" id="bot-fab" aria-label="คุยกับน้องติด ผู้ช่วย AI" aria-expanded="false" aria-controls="bot-panel">
        <img src="/img/mascot.svg" alt="" width="46" height="46"><span class="bot-fab__ping" aria-hidden="true"></span>
      </button>
    </div>
    <button class="bot-peek" id="bot-peek" type="button" aria-label="แสดงน้องติด ผู้ช่วย AI" title="แสดงน้องติด" hidden>
      <img src="/img/mascot.svg" alt="" width="26" height="26"><span>น้องติด</span>
    </button>
    <section class="bot-panel" id="bot-panel" role="dialog" aria-label="น้องติด ผู้ช่วย AI" hidden>
      <header class="bot-head">
        <img src="/img/mascot.svg" alt="" width="40" height="40" class="bot-head__face">
        <div style="flex:1;min-width:0"><strong>น้องติด</strong><div class="small muted">ผู้ช่วย AI · ตอบไว ใจดี ✨</div></div>
        <button class="btn btn--ghost btn--sm btn--icon" id="bot-clear" title="เริ่มคุยใหม่" aria-label="เริ่มคุยใหม่">↺</button>
        <button class="btn btn--ghost btn--sm btn--icon" id="bot-close" aria-label="ปิด">✕</button>
      </header>
      <div class="bot-log" id="bot-log" aria-live="polite" role="log" tabindex="0" aria-label="บทสนทนากับน้องติด"></div>
      <div class="bot-suggest" id="bot-suggest"></div>
      <form class="bot-form" id="bot-form">
        <input name="q" maxlength="500" placeholder="ถามน้องติดได้เลย…" autocomplete="off" required>
        <button class="btn btn--primary btn--icon" aria-label="ส่ง">➤</button>
      </form>
      <p class="bot-note">ตอบโดย AI (MiniMax) อาจผิดพลาดได้ · อย่าพิมพ์ข้อมูลส่วนตัว</p>
    </section>`);

  const fab = $('#bot-fab');
  const panel = $('#bot-panel');
  const log = $('#bot-log');
  const form = $('#bot-form');
  let messages = read();
  let busy = false;

  const bubble = (role, html) => {
    const b = document.createElement('div');
    b.className = `bubble bubble--${role === 'user' ? 'me' : 'ai'} ${role === 'user' ? '' : 'md'}`;
    b.innerHTML = html;
    log.append(b);
    log.scrollTop = log.scrollHeight;
    return b;
  };
  const paint = () => {
    log.innerHTML = '';
    bubble('assistant', md(`สวัสดี${me ? ` ${me.display_name}` : ''}! 👋 น้องติดเอง\nมีอะไรให้ช่วยเรื่องหางานราชการหรือเตรียมสอบ ถามได้เลยนะ`));
    for (const m of messages) bubble(m.role, m.role === 'user' ? esc(m.content) : md(m.content));
    const chips = SUGGEST[location.pathname] || SUGGEST.default;
    $('#bot-suggest').innerHTML = messages.length ? '' : chips.map((c) => `<button type="button" class="chip chip--btn">${esc(c)}</button>`).join('');
  };

  const open = (v) => {
    panel.hidden = !v;
    fab.setAttribute('aria-expanded', String(v));
    document.body.classList.toggle('bot-open', v);
    if (v) { paint(); form.q.focus(); fab.querySelector('.bot-fab__ping')?.remove(); }
  };
  fab.addEventListener('click', () => open(panel.hidden));

  // Hide/show the floating mascot; remembered on this device.
  const dock = $('#bot-dock');
  const peek = $('#bot-peek');
  const setHidden = (h, focus = false) => {
    dock.hidden = h;
    peek.hidden = !h;
    try { localStorage.setItem('chatbot:hidden', h ? '1' : '0'); } catch { /* private mode */ }
    if (focus) (h ? peek : fab).focus();
  };
  let startHidden = false;
  try { startHidden = localStorage.getItem('chatbot:hidden') === '1'; } catch { /* ignore */ }
  setHidden(startHidden);
  $('#bot-hide').addEventListener('click', () => setHidden(true, true));
  peek.addEventListener('click', () => setHidden(false, true));
  $('#bot-close').addEventListener('click', () => open(false));
  $('#bot-clear').addEventListener('click', () => { messages = []; write(messages); paint(); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panel.hidden) open(false); });
  $('#bot-suggest').addEventListener('click', (e) => { const c = e.target.closest('.chip'); if (c) send(c.textContent); });
  form.addEventListener('submit', (e) => { e.preventDefault(); send(form.q.value); });

  async function send(text) {
    text = text.trim();
    if (!text || busy) return;
    // Guests have no account to store consent on, so ask once per browser.
    if (!me) {
      let okd = false;
      try { okd = localStorage.getItem('chatbot:consent') === '1'; } catch { /* ignore */ }
      if (!okd) {
        if (!confirm('น้องติดใช้ AI (MiniMax) ซึ่งประมวลผลที่ต่างประเทศ ข้อความที่คุณพิมพ์จะถูกส่งไปเพื่อสร้างคำตอบ (ไม่แนบข้อมูลระบุตัวตน) ตกลงไหม?')) return;
        try { localStorage.setItem('chatbot:consent', '1'); } catch { /* ignore */ }
      }
    }
    busy = true; form.classList.add("is-thinking");
    $('#bot-suggest').innerHTML = '';
    messages.push({ role: 'user', content: text });
    bubble('user', esc(text));
    form.q.value = '';
    const reply = bubble('assistant', '<span></span><span></span><span></span>');
    reply.classList.add('bubble--typing');
    let full = '';
    try {
      const res = await fetch('/api/chatbot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
        body: JSON.stringify({ messages: messages.slice(-10), page: location.pathname }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        if (j.error?.code === 'consent_required') askConsent(j.error);
        throw Object.assign(new Error(j.error?.message || 'ตอนนี้ตอบไม่ได้ ลองใหม่อีกครั้งนะ'), { code: j.error?.code });
      }
      reply.classList.remove('bubble--typing');
      reply.classList.add('cursor');
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const line = buf.slice(0, i).replace(/^data:\s*/, '');
          buf = buf.slice(i + 2);
          let ev;
          try { ev = JSON.parse(line); } catch { continue; }
          if (ev.delta) { full += ev.delta; reply.innerHTML = md(full); log.scrollTop = log.scrollHeight; }
          if (ev.error) throw new Error(ev.error);
        }
      }
      reply.classList.remove('cursor');
      messages.push({ role: 'assistant', content: full || '…' });
      write(messages);
    } catch (err) {
      messages.pop(); // let the user retry the same question
      reply.classList.remove('bubble--typing', 'cursor');
      reply.innerHTML = `${esc(err.message)}${err.code === 'quota_exceeded' && !me ? ' <a href="/auth.html">เข้าสู่ระบบ</a>' : err.code === 'quota_exceeded' ? ' <a href="/pricing.html">ดูแพ็กเกจ Pro</a>' : ''}`;
    } finally {
      busy = false; form.classList.remove("is-thinking");
    }
  }
}
