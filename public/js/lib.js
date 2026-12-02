// Shared front-end helpers.
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export class ApiError extends Error {
  constructor(status, error) {
    // No JSON body: the web server answered instead of the app (proxy timeout, restart, offline).
    const fallback = [502, 503, 504].includes(status) ? 'เซิร์ฟเวอร์ตอบช้าเกินไป ลองใหม่อีกครั้งในอีกสักครู่' : status === 0 ? 'เชื่อมต่อไม่ได้ ตรวจสอบอินเทอร์เน็ต' : 'เกิดข้อผิดพลาด';
    super(error?.message || fallback); this.status = status; this.code = error?.code; this.issues = error?.issues;
    // Consent errors say which permission to ask for; keep it (dropping it made "อนุญาต" send nothing valid).
    this.purpose = error?.purpose; this.purpose_label = error?.purpose_label; this.purpose_desc = error?.purpose_desc;
  }
}

// กันบันทึกซ้ำ: คำขอที่เปลี่ยนข้อมูลแนบ Idempotency-Key ให้เซิร์ฟเวอร์ทำจริงครั้งเดียว
// - กดซ้ำระหว่างคำขอเดิมยังไม่เสร็จ (method + path + body เดียวกัน) ได้ผลของคำขอเดิม ไม่ส่งใหม่
// - เน็ตหลุดหรือเซิร์ฟเวอร์ตอบ 502/503/504 ลองซ้ำ 1 ครั้งด้วย key เดิม เซิร์ฟเวอร์จะตอบผลเดิมถ้าทำไปแล้ว
const inflight = new Map();
const newKey = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function api(path, { method = 'GET', body, query, idempotent = true } = {}) {
  let url = `/api${path}`;
  if (query) {
    const qs = new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== null && v !== ''));
    if ([...qs].length) url += `?${qs}`;
  }
  const payload = body ? JSON.stringify(body) : undefined;
  const writes = idempotent && method !== 'GET' && method !== 'HEAD';
  const sig = writes ? `${method} ${url} ${payload || ''}` : null;
  if (sig && inflight.has(sig)) return inflight.get(sig);
  const key = writes ? newKey() : null;
  const send = async (attempt) => {
    let res;
    try {
      res = await fetch(url, {
        method,
        headers: { 'X-Requested-With': 'fetch', ...(body ? { 'Content-Type': 'application/json' } : {}), ...(key ? { 'Idempotency-Key': key } : {}) },
        body: payload,
        credentials: 'same-origin',
      });
    } catch {
      if (key && attempt === 0) { await sleep(800); return send(1); }
      throw new ApiError(0);
    }
    if (key && attempt === 0 && [502, 503, 504].includes(res.status)) { await sleep(800); return send(1); }
    let json = null;
    try { json = await res.json(); } catch { /* non-JSON */ }
    if (!res.ok || !json?.ok) throw new ApiError(res.status, json?.error);
    return json.data;
  };
  if (!sig) return send(0);
  const p = send(0).finally(() => inflight.delete(sig));
  inflight.set(sig, p);
  return p;
}

let mePromise;
export const getMe = (refresh = false) => {
  if (refresh || !mePromise) mePromise = api('/auth/me').catch(() => null);
  return mePromise;
};

let metaPromise;
export const getMeta = () => (metaPromise ||= api('/meta'));

export function toast(message, type = '') {
  let box = $('.toasts');
  if (!box) { box = document.createElement('div'); box.className = 'toasts'; box.setAttribute('role', 'status'); document.body.append(box); }
  const t = document.createElement('div');
  t.className = `toast ${type ? `toast--${type}` : ''}`;
  t.textContent = message;
  box.append(t);
  setTimeout(() => { t.style.transition = 'opacity .3s'; t.style.opacity = '0'; setTimeout(() => t.remove(), 300); }, 3200);
}

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const TH_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
export function thDate(iso, { short = false } = {}) {
  if (!iso) return '-';
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  return short ? `${d} ${TH_MONTHS[m - 1]}` : `${d} ${TH_MONTHS[m - 1]} ${String(y + 543)}`;
}
export const money = (n) => (n == null ? '' : Number(n).toLocaleString('th-TH'));
export function salaryText(p) {
  if (p.salary_min && p.salary_max && p.salary_min !== p.salary_max) return `${money(p.salary_min)}–${money(p.salary_max)}`;
  const v = p.salary_max || p.salary_min;
  return v ? money(v) : null;
}
export const todayTH = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });
export const daysUntil = (iso) => (iso ? Math.round((Date.parse(iso) - Date.parse(todayTH())) / 86400000) : null);

/** Fade/slide elements in as they scroll into view. */
let io;
let scrollFallback = false;
export function reveal(root = document) {
  // A fast jump-scroll can skip past an element without it ever "intersecting";
  // reveal anything that is already above the bottom of the viewport.
  if (!scrollFallback) {
    scrollFallback = true;
    let raf = 0;
    addEventListener('scroll', () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => $$('.reveal:not(.is-in)').forEach((el) => {
        if (el.getBoundingClientRect().top < innerHeight) { el.classList.add('is-in'); io?.unobserve(el); }
      }));
    }, { passive: true });
  }
  io ||= 'IntersectionObserver' in window
    ? new IntersectionObserver((entries) => entries.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -40px 0px' })
    : null;
  $$('.reveal:not(.is-in)', root).forEach((el, i) => {
    if (!io) { el.classList.add('is-in'); return; }
    el.style.transitionDelay = `${Math.min(i, 4) * 50}ms`;
    io.observe(el);
  });
}

/** Animated number count-up. */
export function countUp(el, to, { duration = 1100 } = {}) {
  const target = Number(to) || 0;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || target === 0) { el.textContent = target.toLocaleString('th-TH'); return; }
  const start = performance.now();
  const step = (t) => {
    const k = Math.min(1, (t - start) / duration);
    el.textContent = Math.round(target * (1 - (1 - k) ** 3)).toLocaleString('th-TH');
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

const STATUS = { open: ['เปิดรับ', 'ok'], closing: ['ใกล้ปิด', 'warn'], upcoming: ['เร็วๆ นี้', 'info'], closed: ['ปิดแล้ว', 'muted'] };

export function jobCard(p, { distance = false } = {}) {
  const [label, tone] = STATUS[p.open_status] || STATUS.open;
  let big = '—';
  let small = label;
  if (p.open_status === 'upcoming') { big = String(Math.max(0, daysUntil(p.apply_start))); small = 'วันก่อนเปิด'; }
  else if (p.open_status === 'closed') { big = '✕'; small = 'ปิดแล้ว'; }
  else if (p.days_left != null) { big = p.days_left === 0 ? '!' : String(p.days_left); small = p.days_left === 0 ? 'วันสุดท้าย' : 'วันเหลือ'; }
  const total = p.apply_start && p.apply_end ? Math.max(1, (Date.parse(p.apply_end) - Date.parse(p.apply_start)) / 86400000) : 30;
  const used = p.open_status === 'closed' ? 100 : p.days_left == null || p.open_status === 'upcoming' ? 0 : Math.min(100, Math.max(3, 100 - (p.days_left / total) * 100));
  const salary = salaryText(p);
  const urgent = p.open_status !== 'closed' && p.open_status !== 'upcoming' && p.days_left != null && p.days_left <= 3;
  return `<a class="job-card reveal${urgent ? ' job-card--urgent' : ''}" href="${esc(p.url)}">
    <div class="job-card__top">
      <div>
        <h3 class="job-card__title">${esc(p.position || p.title)}</h3>
        <p class="job-card__agency">${esc(p.agency || '')}</p>
      </div>
      <div class="job-card__deadline ${tone === 'ok' ? '' : `is-${tone}`}"><strong>${big}</strong><small>${small}</small></div>
    </div>
    <div class="job-card__meta">
      ${p.province_name ? `<span>📍 ${p.district ? `${p.province_name === 'กรุงเทพมหานคร' ? 'เขต' : 'อ.'}${esc(p.district)} ` : ''}${esc(p.province_name)}${distance && p.distance_km != null ? ` · ${p.distance_km} กม.` : ''}</span>` : ''}
      ${salary ? `<span>💰 ${salary}</span>` : ''}
      ${p.vacancies ? `<span>👥 ${p.vacancies} อัตรา</span>` : ''}
      ${p.apply_end ? `<span>🗓 ถึง ${thDate(p.apply_end, { short: true })}</span>` : ''}
    </div>
    <div class="chips">
      <span class="chip">${esc(p.job_type_label)}</span>
      ${p.kor_required === true ? '<span class="chip chip--info">ต้องมีภาค ก.</span>' : p.kor_required === false ? '<span class="chip chip--ok">ไม่ต้องมีภาค ก.</span>' : ''}
      ${p.eligibility === 'eligible' ? '<span class="chip chip--ai">✦ ตรงกับคุณ</span>' : ''}
      ${distance && p.distance_km != null && p.distance_km < 15 ? '<span class="chip chip--ok">🚲 ใกล้มาก!</span>' : ''}
    </div>
    <div class="job-card__bar" aria-hidden="true"><i style="width:${used}%"></i></div>
  </a>`;
}

export const skeletons = (n = 4) => Array.from({ length: n }, () => '<div class="skel"></div>').join('');

/** Load an external script once (CDN libraries pinned to exact versions). */
const loaded = {};
export function loadScript(src) {
  loaded[src] ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = reject;
    document.head.append(s);
  });
  return loaded[src];
}
export function loadCss(href) {
  if ($(`link[href="${href}"]`)) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = href;
  document.head.append(l);
}

/** Tiny, safe markdown for AI replies: escapes HTML first, then **bold**, *italic*, `code`, lists, paragraphs. */
export function md(text) {
  // Links: only site paths (/...) and https URLs are turned into anchors.
  const links = (h) => h.replace(/\[([^\]]{1,80})\]\((\/[^)\s]*|https:\/\/[^)\s]+)\)/g, (_, t, u) => `<a href="${u}"${u.startsWith('http') ? ' target="_blank" rel="noopener"' : ''}>${t}</a>`);
  const inline = (s) => links(esc(s)).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*])\*(?!\s)(.+?)\*(?!\*)/g, '$1<em>$2</em>').replace(/`([^`]+)`/g, '<code>$1</code>');
  const out = [];
  let list = null;
  for (const raw of String(text || '').split('\n')) {
    const line = raw.trimEnd();
    const ul = line.match(/^\s*[-•*]\s+(.*)/);
    const ol = line.match(/^\s*\d+[.)]\s+(.*)/);
    if (ul || ol) {
      const type = ul ? 'ul' : 'ol';
      if (list !== type) { if (list) out.push(`</${list}>`); out.push(`<${type}>`); list = type; }
      out.push(`<li>${inline((ul || ol)[1])}</li>`);
      continue;
    }
    if (list) { out.push(`</${list}>`); list = null; }
    if (line.trim()) out.push(`<p>${inline(line.replace(/^#+\s*/, ''))}</p>`);
  }
  if (list) out.push(`</${list}>`);
  return out.join('');
}

/** Show an upgrade prompt when the API says the daily quota is used up. Returns true if handled. */
export function handleQuota(err) {
  if (err?.code === 'consent_required') { askConsent(err); return true; }
  if (err?.code !== 'quota_exceeded') return false;
  toast(err.message, 'error');
  setTimeout(() => { if (confirm(`${err.message}\n\nดูแพ็กเกจ Pro?`)) location.href = '/pricing.html'; }, 300);
  return true;
}

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const PARTY = ['#6366f1', '#a855f7', '#ec4899', '#f59e0b', '#10b981', '#22d3ee'];

/** Confetti rain from the top (DOM only, cleans itself up). */
export function confetti({ count = 90, duration = 2600 } = {}) {
  if (calm()) return;
  const layer = document.createElement('div');
  layer.className = 'confetti';
  layer.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < count; i++) {
    const p = document.createElement('i');
    p.style.cssText = `--x:${Math.random() * 100}vw;--dx:${(Math.random() - 0.5) * 40}vw;--r:${Math.random() * 720 - 360}deg;--d:${duration * (0.6 + Math.random() * 0.6)}ms;--delay:${Math.random() * 300}ms;background:${PARTY[i % PARTY.length]};${i % 3 ? '' : 'border-radius:50%;'}`;
    layer.append(p);
  }
  document.body.append(layer);
  setTimeout(() => layer.remove(), duration * 1.4 + 400);
}

/** Small particle burst from an element (e.g. a correct answer). */
export function burst(el, { count = 16, colors = PARTY } = {}) {
  if (calm() || !el) return;
  const r = el.getBoundingClientRect();
  const layer = document.createElement('div');
  layer.className = 'burst';
  layer.setAttribute('aria-hidden', 'true');
  layer.style.left = `${r.left + r.width * 0.12}px`;
  layer.style.top = `${r.top + r.height / 2}px`;
  for (let i = 0; i < count; i++) {
    const p = document.createElement('i');
    const a = (i / count) * Math.PI * 2;
    const d = 40 + Math.random() * 50;
    p.style.cssText = `--tx:${Math.cos(a) * d}px;--ty:${Math.sin(a) * d}px;background:${colors[i % colors.length]}`;
    layer.append(p);
  }
  document.body.append(layer);
  setTimeout(() => layer.remove(), 900);
}

/** Show XP / mission / badge rewards returned by the API (`game` objects). */
export function celebrate(game) {
  if (!game) return;
  let box = $('.rewards');
  if (!box) { box = document.createElement('div'); box.className = 'rewards'; box.setAttribute('aria-live', 'polite'); document.body.append(box); }
  const pop = (html, cls = '') => {
    const el = document.createElement('div');
    el.className = `reward ${cls}`;
    el.innerHTML = html;
    box.append(el);
    setTimeout(() => { el.classList.add('is-out'); setTimeout(() => el.remove(), 400); }, 2600);
  };
  for (const b of game.badges || []) pop(`<span class="reward__icon">${b.icon}</span><span><strong>ได้รับเหรียญ "${esc(b.name)}"</strong><small>${esc(b.desc)}</small></span>`, 'reward--badge');
  for (const m of game.completed || []) pop(`<span class="reward__icon">✅</span><span><strong>ภารกิจสำเร็จ!</strong><small>${esc(m.title)} · +${m.xp} XP</small></span>`, 'reward--mission');
  if (game.xp && !(game.completed || []).length && !(game.badges || []).length) pop(`<span class="xp-chip">+${game.xp} XP</span>`, 'reward--xp');
  if ((game.completed || []).length || (game.badges || []).length) { confetti({ count: (game.badges || []).length ? 120 : 60 }); document.dispatchEvent(new CustomEvent('game:update')); }
}

/** Ask for notification permission and register this browser for Web Push. */
export async function enablePush() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) throw new Error('เบราว์เซอร์นี้ไม่รองรับการแจ้งเตือน (บน iPhone ต้องเพิ่มเว็บไปที่หน้าจอโฮมก่อน)');
  const { key } = await api('/notifications/vapid-key');
  if (!key) throw new Error('ระบบแจ้งเตือนยังไม่ได้ตั้งค่า');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('ไม่ได้รับอนุญาตให้แจ้งเตือน เปิดได้ในการตั้งค่าเบราว์เซอร์');
  const reg = await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;
  const raw = atob(key.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (key.length % 4)) % 4));
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(raw, (c) => c.charCodeAt(0)) });
  await api('/notifications/push', { method: 'POST', body: sub.toJSON() });
  return true;
}

/** Friendly dialog to grant a missing consent; the user then simply tries again. */
export function askConsent(err) {
  const dlg = document.createElement('dialog');
  dlg.className = 'modal';
  dlg.innerHTML = `<div class="modal__body" style="text-align:center">
    <img src="/img/mascot.svg" alt="" width="84" height="84" style="margin:0 auto 6px">
    <h2>ขออนุญาตก่อนนะ 🙏</h2>
    <p><strong>${esc(err.purpose_label || 'ฟีเจอร์นี้')}</strong></p>
    <p class="muted">${esc(err.purpose_desc || '')}</p>
    <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin-top:14px">
      <button class="btn btn--ghost" data-no>ไว้ก่อน</button><button class="btn btn--primary btn--glow" data-yes>อนุญาต</button></div>
    <p class="small muted" style="margin-top:12px">ถอนความยินยอมได้ทุกเมื่อที่หน้า "ของฉัน"</p></div>`;
  document.body.append(dlg);
  dlg.showModal();
  const close = () => { dlg.close(); dlg.outerHTML = ''; };
  dlg.querySelector('[data-no]').onclick = close;
  dlg.querySelector('[data-yes]').onclick = async () => {
    try { await api('/me/consents', { method: 'PUT', body: { granted: { [err.purpose || 'ai_processing']: true } } }); toast('ขอบคุณนะ ✨ กดอีกครั้งได้เลย'); }
    catch (e) { toast(e.message, 'error'); }
    close();
  };
}
