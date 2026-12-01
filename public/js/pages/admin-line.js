// Admin → 💬 แชท LINE: every 1:1 chat with the LINE OA in one inbox. Read, answer as a person, pause น้องติด.
import { $, api, esc, toast } from '../lib.js';

const POLL_MS = 4000;
const FILTERS = [['all', 'ทั้งหมด'], ['unread', 'ยังไม่อ่าน'], ['handoff', '🙋 รอเจ้าหน้าที่'], ['paused', '⏸ AI พักอยู่'], ['open', 'ยังไม่จัดการ']];
const SENDER = { ai: '✦ น้องติด (AI)', admin: '👤', bot: '🤖 ข้อความอัตโนมัติ', notify: '🔔 แจ้งเตือน' };

const state = { filter: 'all', q: '', open: null, lastId: 0, firstId: 0, hasMore: false, contact: null, timer: null, active: () => false, onCounts: () => {} };

const tz = { timeZone: 'Asia/Bangkok' };
function when(iso, { full = false } = {}) {
  if (!iso) return '';
  const d = new Date(iso);
  const sameDay = d.toLocaleDateString('en-CA', tz) === new Date().toLocaleDateString('en-CA', tz);
  const time = d.toLocaleTimeString('th-TH', { ...tz, hour: '2-digit', minute: '2-digit' });
  if (sameDay && !full) return time;
  const date = d.toLocaleDateString('th-TH', { ...tz, day: 'numeric', month: 'short' });
  return full ? `${date} ${time}` : date;
}
const avatar = (c, size = 40) => c.picture_url
  ? `<img class="ib-avatar" src="${esc(c.picture_url)}" alt="" width="${size}" height="${size}" loading="lazy" referrerpolicy="no-referrer">`
  : `<span class="ib-avatar ib-avatar--empty" style="width:${size}px;height:${size}px">${esc((c.display_name || '?').trim().slice(0, 1).toUpperCase())}</span>`;
const nameOf = (c) => c.display_name || `ผู้ใช้ LINE …${c.line_user_id.slice(-4)}`;

export async function renderLineInbox(body, { isActive, onCounts }) {
  state.active = isActive;
  state.onCounts = onCounts;
  body.innerHTML = `<div class="inbox card" data-view="${state.open ? 'thread' : 'list'}">
    <aside class="ib-side">
      <div class="ib-tools">
        <input class="input" type="search" id="ib-q" placeholder="ค้นหาชื่อ อีเมล หรือข้อความ" value="${esc(state.q)}" autocomplete="off">
        <div class="ib-filters" role="tablist">${FILTERS.map(([k, label]) => `<button class="chip chip--btn" data-ibfilter="${k}" aria-pressed="${state.filter === k}">${label}<b data-count="${k}"></b></button>`).join('')}</div>
      </div>
      <div id="ib-notice"></div>
      <ul class="ib-list" id="ib-list"><li class="ib-empty"><span class="spin spin--dark"></span></li></ul>
    </aside>
    <section class="ib-thread" id="ib-thread">${emptyThread()}</section>
  </div>`;
  wire(body);
  await refreshList();
  if (state.open) await openChat(state.open, { keep: true });
  schedule();
}

const emptyThread = () => `<div class="ib-placeholder"><div class="empty__art">💬</div><p class="muted">เลือกแชททางซ้ายเพื่ออ่านและตอบ</p>
  <p class="small muted">น้องติด (AI) ตอบให้อัตโนมัติ เมื่อเจ้าหน้าที่ตอบเอง AI จะพักในแชทนั้นให้ ผู้ใช้พิมพ์ "คุยกับเจ้าหน้าที่" เพื่อเรียกคนได้</p></div>`;

function schedule() {
  clearTimeout(state.timer);
  state.timer = setTimeout(async () => {
    if (!state.active() || !document.getElementById('ib-list')) return; // tab changed: stop polling
    if (!document.hidden) {
      try { await refreshList(); if (state.open) await pullNew(); } catch (e) { console.warn('inbox poll', e); }
    }
    schedule();
  }, POLL_MS);
}

async function refreshList() {
  const data = await api('/admin/line/chats', { query: { filter: state.filter, q: state.q } });
  const list = $('#ib-list');
  if (!list) return;
  state.onCounts(data.counts);
  $('[data-count="unread"]').textContent = data.counts.unread ? ` ${data.counts.unread}` : '';
  $('[data-count="handoff"]').textContent = data.counts.handoff ? ` ${data.counts.handoff}` : '';
  $('#ib-notice').innerHTML = !data.line_enabled
    ? '<p class="ib-warn small">ยังไม่ได้เชื่อม LINE OA: ตั้งค่า Channel Secret และ Access Token ที่แท็บ 🔑 ตั้งค่า API ก่อน</p>'
    : !data.ai_enabled ? '<p class="ib-warn small">AI ตอบแชทปิดอยู่ (หรือยังไม่ตั้ง MiniMax) ทุกข้อความจะรอเจ้าหน้าที่ตอบ</p>' : '';
  if (!data.items.length) {
    list.innerHTML = `<li class="ib-empty muted small">${state.q || state.filter !== 'all' ? 'ไม่พบแชทที่ตรงเงื่อนไข' : 'ยังไม่มีใครทักมาที่ LINE OA'}</li>`;
    return;
  }
  list.innerHTML = data.items.map((c) => `<li><button class="ib-item${c.line_user_id === state.open ? ' is-open' : ''}${c.unread ? ' is-unread' : ''}" data-chat="${esc(c.line_user_id)}">
    ${avatar(c)}
    <span class="ib-item__main">
      <span class="ib-item__top"><strong>${esc(nameOf(c))}</strong><time>${when(c.last_message_at)}</time></span>
      <span class="ib-item__preview">${c.last_sender && c.last_sender !== 'user' ? `<span class="muted">${c.last_sender === 'admin' ? 'คุณ' : c.last_sender === 'ai' ? 'AI' : 'บอท'}: </span>` : ''}${esc(c.last_preview)}</span>
      <span class="ib-item__tags">${c.handoff ? '<span class="chip chip--warn">🙋 รอเจ้าหน้าที่</span>' : ''}${c.ai_paused ? '<span class="chip chip--muted">⏸ AI พัก</span>' : ''}${c.user ? '<span class="chip chip--info">สมาชิก</span>' : ''}${!c.followed ? '<span class="chip chip--danger">บล็อกแล้ว</span>' : ''}${c.done ? '<span class="chip chip--ok">✓</span>' : ''}</span>
    </span>
    ${c.unread ? `<span class="ib-badge">${c.unread > 99 ? '99+' : c.unread}</span>` : ''}
  </button></li>`).join('');
}

function bubble(m) {
  if (m.sender === 'system') return `<div class="ib-sys"><span>${esc(m.content)} · ${when(m.created_at, { full: true })}</span></div>`;
  const mine = m.sender !== 'user';
  const label = m.sender === 'admin' ? `👤 ${esc(m.admin_name || 'เจ้าหน้าที่')}${m.via === 'reply' ? '' : ' · push'}` : SENDER[m.sender] || '';
  let content = esc(m.content).replace(/\n/g, '<br>').replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
  if (m.kind === 'image' && m.media_id) content = `<a href="${mediaUrl(m)}" target="_blank" rel="noopener"><img class="ib-media" src="${mediaUrl(m)}" alt="รูปที่ผู้ใช้ส่ง" loading="lazy"></a>`;
  else if (m.media_id) content += `<br><a class="small" href="${mediaUrl(m)}" target="_blank" rel="noopener">⬇ เปิดไฟล์</a>`;
  const jobs = m.jobs?.length ? `<div class="ib-jobs small">📋 การ์ดงานที่ส่งไป: ${m.jobs.map((j) => (j.url ? `<a href="${esc(j.url)}" target="_blank" rel="noopener">${esc(j.title)}</a>` : esc(j.title))).join(' · ')}</div>` : '';
  return `<div class="ib-msg ib-msg--${mine ? 'out' : 'in'} ib-msg--${esc(m.sender)}" data-id="${m.id}">
    ${label ? `<span class="ib-msg__who">${label}</span>` : ''}
    <div class="ib-msg__bubble">${content}${jobs}</div>
    <time class="ib-msg__time">${when(m.created_at, { full: true })}</time>
  </div>`;
}
const mediaUrl = (m) => `/api/admin/line/chats/${encodeURIComponent(state.open)}/media/${encodeURIComponent(m.media_id)}`;

function header(c) {
  const until = c.ai_paused && c.ai_paused_until ? ` ถึง ${when(c.ai_paused_until, { full: true })}` : '';
  return `<header class="ib-head">
    <button class="btn btn--ghost btn--sm ib-back" data-ibback aria-label="กลับไปรายการแชท">←</button>
    ${avatar(c, 44)}
    <div class="ib-head__who">
      <strong>${esc(nameOf(c))}</strong>
      <span class="small muted">${c.user ? `สมาชิกเว็บ: ${esc(c.user.display_name || '')} ${c.user.email ? `· ${esc(c.user.email)}` : ''}` : 'ยังไม่ได้เชื่อมบัญชีเว็บ'}${!c.followed ? ' · <b style="color:var(--danger)">บล็อก OA แล้ว</b>' : ''}</span>
    </div>
    <div class="ib-head__actions">
      <label class="ib-switch" title="ให้น้องติด (AI) ตอบแชทนี้อัตโนมัติ">
        <input type="checkbox" data-ibai ${c.ai_paused ? '' : 'checked'}><span class="ib-switch__track"></span>
        <span class="small">${c.ai_paused ? `AI พักอยู่${until}` : 'AI ตอบอัตโนมัติ'}</span>
      </label>
      <button class="btn btn--ghost btn--sm" data-ibdone="${c.done ? '0' : '1'}">${c.done ? '↺ เปิดใหม่' : '✓ จัดการแล้ว'}</button>
      <button class="btn btn--ghost btn--sm" data-ibdelete title="ลบประวัติแชทนี้ทั้งหมด (เช่น ผู้ใช้ขอลบข้อมูลตาม PDPA)" aria-label="ลบประวัติแชท">🗑</button>
    </div>
  </header>
  ${c.handoff ? `<div class="ib-handoff">🙋 ผู้ใช้ขอคุยกับเจ้าหน้าที่ ${when(c.handoff_at, { full: true })} น้องติดหยุดตอบแล้ว ตอบได้เลย</div>` : ''}`;
}

function composer(c) {
  const hours = c.ai_paused && !c.ai_paused_until ? '' : ' และพัก AI ในแชทนี้ชั่วคราว';
  return `<form class="ib-compose" id="ib-compose">
    <textarea class="input" name="text" rows="2" maxlength="2000" placeholder="${c.followed ? 'พิมพ์ข้อความตอบกลับ (Enter ส่ง, Shift+Enter ขึ้นบรรทัดใหม่)' : 'ผู้ใช้บล็อก OA แล้ว ส่งข้อความไม่ได้'}" ${c.followed ? '' : 'disabled'}></textarea>
    <button class="btn btn--primary" ${c.followed ? '' : 'disabled'}>ส่ง</button>
    <p class="small muted ib-compose__hint">${c.reply_free ? '✅ ตอบภายใน 1 นาทีหลังผู้ใช้ทัก: ไม่เสียโควตาข้อความ' : 'ส่งแบบ push: นับรวมในโควตาข้อความรายเดือนของ LINE OA'}${hours}</p>
  </form>`;
}

async function openChat(id, { keep = false } = {}) {
  if (!keep || state.open !== id) { state.lastId = 0; state.firstId = 0; }
  state.open = id;
  const box = $('.inbox');
  box.dataset.view = 'thread';
  if (matchMedia('(max-width: 760px)').matches) box.scrollIntoView({ block: 'start' }); // phone: the chat fills the screen
  document.querySelectorAll('.ib-item').forEach((b) => b.classList.toggle('is-open', b.dataset.chat === id));
  const thread = $('#ib-thread');
  thread.innerHTML = '<div class="ib-placeholder"><span class="spin spin--dark"></span></div>';
  const data = await api(`/admin/line/chats/${encodeURIComponent(id)}`);
  state.contact = data.contact;
  state.hasMore = data.has_more;
  state.firstId = data.messages[0]?.id || 0;
  state.lastId = data.messages.at(-1)?.id || 0;
  thread.innerHTML = `${header(data.contact)}
    <div class="ib-msgs" id="ib-msgs">${data.has_more ? '<button class="btn btn--ghost btn--sm ib-more" data-ibmore>โหลดข้อความก่อนหน้า</button>' : ''}${data.messages.map(bubble).join('')}</div>
    ${composer(data.contact)}`;
  scrollBottom();
  refreshList().catch(() => {}); // unread badge cleared
}

function scrollBottom() { const m = $('#ib-msgs'); if (m) m.scrollTop = m.scrollHeight; }

async function pullNew() {
  const id = state.open;
  const data = await api(`/admin/line/chats/${encodeURIComponent(id)}`, { query: { after: state.lastId } });
  if (state.open !== id || !$('#ib-msgs')) return;
  const box = $('#ib-msgs');
  const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 120;
  const fresh = data.messages.filter((m) => m.id > state.lastId && !box.querySelector(`[data-id="${m.id}"]`));
  if (fresh.length) {
    box.insertAdjacentHTML('beforeend', fresh.map(bubble).join(''));
    state.lastId = fresh.at(-1).id;
    if (nearBottom) scrollBottom();
  }
  // Header/composer follow state changes (handoff, AI pause, reply token) without losing the draft.
  const c = data.contact;
  const prev = state.contact;
  state.contact = c;
  if (prev && (prev.ai_paused !== c.ai_paused || prev.handoff !== c.handoff || prev.done !== c.done || prev.followed !== c.followed)) {
    $('.ib-head')?.remove(); $('.ib-handoff')?.remove();
    $('#ib-thread').insertAdjacentHTML('afterbegin', header(c));
  }
  const hint = $('.ib-compose__hint');
  if (hint && prev?.reply_free !== c.reply_free) hint.outerHTML = composerHint(c);
}
const composerHint = (c) => {
  const tmp = document.createElement('div');
  tmp.innerHTML = composer(c);
  return tmp.querySelector('.ib-compose__hint').outerHTML;
};

async function loadOlder(btn) {
  btn.disabled = true;
  const data = await api(`/admin/line/chats/${encodeURIComponent(state.open)}`, { query: { before: state.firstId } });
  const box = $('#ib-msgs');
  const h = box.scrollHeight;
  btn.remove();
  box.insertAdjacentHTML('afterbegin', `${data.has_more ? '<button class="btn btn--ghost btn--sm ib-more" data-ibmore>โหลดข้อความก่อนหน้า</button>' : ''}${data.messages.map(bubble).join('')}`);
  state.firstId = data.messages[0]?.id || state.firstId;
  box.scrollTop = box.scrollHeight - h;
}

async function send(form) {
  const text = form.text.value.trim();
  if (!text) return;
  const btn = form.querySelector('button');
  btn.disabled = true;
  try {
    const r = await api(`/admin/line/chats/${encodeURIComponent(state.open)}/messages`, { method: 'POST', body: { text } });
    form.text.value = '';
    toast(r.via === 'reply' ? 'ส่งแล้ว (ไม่เสียโควตา)' : 'ส่งแล้ว');
    await pullNew();
    scrollBottom();
    refreshList().catch(() => {});
  } catch (e) { toast(e.message, 'error'); } finally { btn.disabled = false; form.text.focus(); }
}

async function update(body) {
  const c = await api(`/admin/line/chats/${encodeURIComponent(state.open)}`, { method: 'PUT', body });
  state.contact = c;
  $('.ib-head')?.remove(); $('.ib-handoff')?.remove();
  $('#ib-thread').insertAdjacentHTML('afterbegin', header(c));
  const hint = $('.ib-compose__hint');
  if (hint) hint.outerHTML = composerHint(c);
  refreshList().catch(() => {});
}

const wired = new WeakSet();
function wire(body) {
  if (wired.has(body)) return; // #tab-body lives across tab switches: attach once
  wired.add(body);
  let qTimer;
  body.addEventListener('input', (e) => {
    if (e.target.id !== 'ib-q') return;
    clearTimeout(qTimer);
    qTimer = setTimeout(() => { state.q = e.target.value; refreshList().catch((ex) => toast(ex.message, 'error')); }, 300);
  });
  body.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-ibfilter],[data-chat],[data-ibback],[data-ibmore],[data-ibdone],[data-ibdelete]');
    if (!t || !t.closest('.inbox')) return;
    try {
      if (t.dataset.ibfilter) {
        state.filter = t.dataset.ibfilter;
        body.querySelectorAll('[data-ibfilter]').forEach((b) => b.setAttribute('aria-pressed', String(b === t)));
        await refreshList();
      } else if (t.dataset.chat) await openChat(t.dataset.chat);
      else if (t.hasAttribute('data-ibback')) { state.open = null; $('.inbox').dataset.view = 'list'; $('#ib-thread').innerHTML = emptyThread(); refreshList(); }
      else if (t.hasAttribute('data-ibmore')) await loadOlder(t);
      else if (t.hasAttribute('data-ibdelete')) {
        if (!confirm(`ลบประวัติแชทกับ ${nameOf(state.contact)} ทั้งหมด? ใช้เมื่อผู้ใช้ขอลบข้อมูล ย้อนกลับไม่ได้ (ถ้าผู้ใช้ทักมาใหม่จะเริ่มแชทใหม่)`)) return;
        await api(`/admin/line/chats/${encodeURIComponent(state.open)}`, { method: 'DELETE' });
        toast('ลบประวัติแชทแล้ว');
        state.open = null; $('.inbox').dataset.view = 'list'; $('#ib-thread').innerHTML = emptyThread();
        await refreshList();
      }
      else if (t.dataset.ibdone) { await update({ done: t.dataset.ibdone === '1' }); toast(t.dataset.ibdone === '1' ? 'ทำเครื่องหมายจัดการแล้ว' : 'เปิดแชทใหม่'); }
    } catch (ex) { toast(ex.message, 'error'); }
  });
  body.addEventListener('change', async (e) => {
    if (!e.target.matches('[data-ibai]')) return;
    try { await update({ ai: e.target.checked }); toast(e.target.checked ? 'น้องติดกลับมาตอบแชทนี้แล้ว' : 'พัก AI ในแชทนี้แล้ว'); }
    catch (ex) { e.target.checked = !e.target.checked; toast(ex.message, 'error'); }
  });
  // LINE keeps media only for a while: swap a broken image for a note.
  body.addEventListener('error', (e) => {
    if (e.target.matches?.('img.ib-media')) e.target.closest('a').outerHTML = '<span class="muted small">[รูปภาพ] LINE ไม่เก็บไฟล์นี้แล้ว</span>';
    else if (e.target.matches?.('img.ib-avatar')) e.target.replaceWith(Object.assign(document.createElement('span'), { className: 'ib-avatar ib-avatar--empty', textContent: '?' }));
  }, true);
  body.addEventListener('submit', (e) => {
    if (e.target.id !== 'ib-compose') return;
    e.preventDefault();
    send(e.target);
  });
  body.addEventListener('keydown', (e) => {
    if (e.target.matches('#ib-compose textarea') && e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      send(e.target.form);
    }
  });
}
