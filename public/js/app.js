// Boot: inject header / tab bar / footer, then load the page module.
import { $, api, esc, getMe, reveal, thDate } from './lib.js';

const ICONS = {
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  chart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
  exam: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3h6l1 2h3v16H5V5h3z"/><path d="m9 13 2 2 4-4"/></svg>',
  heart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20s-7-4.4-9.2-8.6C1.3 8.5 3 5 6.4 5c2 0 3.3 1.1 4 2.3h3.2C14.3 6.1 15.6 5 17.6 5 21 5 22.7 8.5 21.2 11.4 19 15.6 12 20 12 20z"/></svg>',
  user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>',
};
// Desktop nav shows everything; the mobile tab bar keeps the 5 most used (dashboard and news are linked from home).
const NAV = [
  ['/', 'หน้าแรก', 'home', 'home'],
  ['/jobs.html', 'ค้นหางาน', 'search', 'jobs'],
  ['/exam.html', 'ฝึกสอบ', 'exam', 'exam'],
  ['/news.html', 'ข่าวสาร', 'news', 'news'],
  ['/stories.html', 'เรื่องเล่า', 'heart', 'stories'],
  ['/dashboard.html', 'ภาพรวม', 'chart', 'dashboard'],
  ['/me.html', 'ของฉัน', 'user', 'me'],
];
const TABS = NAV.filter(([, , , key]) => !['dashboard', 'news'].includes(key));

async function shell() {
  const page = document.body.dataset.page || '';
  const SECTION = { 'news-post': 'news', interview: 'exam', 'exam-offline': 'exam', offline: 'home', job: 'jobs', 'exam-take': 'exam', tutor: 'exam', pricing: 'me', story: 'stories', 'story-new': 'stories' };
  const cur = (key) => (key === page || SECTION[page] === key ? ' aria-current="page"' : '');
  const header = $('#app-header');
  header.className = 'header';
  header.innerHTML = `<div class="container header__in">
    <a class="logo" href="/"><span class="logo__mark">ส</span><span>สอบติด<span class="grad-text">.ไทย</span></span></a>
    <nav class="nav" aria-label="เมนูนำทางหลัก">${NAV.map(([href, label, , key]) => `<a href="${href}"${cur(key)}>${label}</a>`).join('')}</nav>
    <div class="header__right" id="header-right"><a class="btn btn--primary btn--sm" href="/auth.html">เข้าสู่ระบบ</a></div>
  </div>`;
  const tabbar = $('#app-tabbar');
  // Focused flows (sign-in, onboarding) hide the tab bar so the form owns the screen.
  if (['auth', 'reset', 'onboarding', 'exam-take', 'story-new'].includes(page)) document.body.classList.add('no-tabbar');
  tabbar.className = 'tabbar';
  tabbar.innerHTML = TABS.map(([href, label, icon, key]) => `<a href="${href}"${cur(key)}>${ICONS[icon]}<span>${label}</span></a>`).join('');
  $('#app-footer').innerHTML = `<div class="footer"><div class="container footer__in">
    <span>© ${new Date().getFullYear() + 543} สอบติด.ไทย · ผู้ช่วยสอบราชการด้วย AI</span>
    <span><a href="/privacy.html">นโยบายความเป็นส่วนตัว</a> · <a href="/terms.html">เงื่อนไขการใช้งาน</a></span>
  </div><div class="container small" style="margin-top:8px">ข้อมูลประกาศรวบรวมจากแหล่งข้อมูลสาธารณะของหน่วยงานรัฐและสรุปด้วย AI โปรดตรวจสอบกับประกาศฉบับจริงก่อนสมัคร</div></div>`;

  const me = await getMe();
  if (me) {
    $('#header-right').innerHTML = `${me.role === 'admin' ? '<a class="btn btn--ghost btn--sm" href="/admin.html">Admin</a>' : ''}
      ${me.tier === 'pro' ? '<span class="pro-badge" title="สมาชิก Pro">PRO</span>' : '<a class="btn btn--ghost btn--sm upgrade-link" href="/pricing.html">⚡ Pro</a>'}
      <button class="bell" id="bell" aria-label="การแจ้งเตือน" aria-haspopup="true">🔔<span class="bell__count hidden" id="bell-count"></span></button>
      <a class="avatar" href="/me.html" title="${esc(me.display_name)}">${esc([...me.display_name][0] || 'ฉ')}</a>`;
    if (me.verification_required && !me.email_verified && !['auth', 'reset'].includes(page)) {
      header.insertAdjacentHTML('afterend', `<div class="verify-banner" id="verify-banner">📧 ยืนยันอีเมล <strong>${esc(me.email)}</strong> เพื่อรับการแจ้งเตือนและโพสต์ในชุมชน
        <button class="btn btn--ghost btn--sm" id="resend-verify">ส่งอีเมลยืนยันอีกครั้ง</button></div>`);
      $('#resend-verify').addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        btn.disabled = true;
        try { await api('/auth/verify-email/resend', { method: 'POST' }); btn.textContent = 'ส่งแล้ว ✓ เช็คอีเมล (รวมกล่องสแปม)'; }
        catch (err) { btn.textContent = err.message; }
      });
    }
  }
}

function timeAgo(ts) {
  const t = Date.parse(`${String(ts).replace(' ', 'T')}${String(ts).includes('Z') ? '' : 'Z'}`);
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'เมื่อสักครู่';
  if (m < 60) return `${m} นาทีที่แล้ว`;
  if (m < 1440) return `${Math.round(m / 60)} ชั่วโมงที่แล้ว`;
  return thDate(new Date(t).toISOString().slice(0, 10));
}

async function bell() {
  const btn = $('#bell');
  if (!btn) return;
  let data = await api('/notifications').catch(() => ({ items: [], unread: 0 }));
  const paint = () => {
    const c = $('#bell-count');
    c.textContent = data.unread > 9 ? '9+' : data.unread;
    c.classList.toggle('hidden', !data.unread);
  };
  paint();
  btn.addEventListener('click', async (e) => {
    e.stopPropagation();
    const open = $('#notif-panel');
    if (open) { open.remove(); return; }
    const panel = document.createElement('div');
    panel.className = 'notif-panel';
    panel.id = 'notif-panel';
    panel.innerHTML = `<header><strong>การแจ้งเตือน</strong><a class="small" href="/me.html#notify">ตั้งค่า</a></header>
      ${data.items.length ? data.items.map((n) => `<a class="notif ${n.read_at ? '' : 'is-unread'}" href="${esc(n.url || '#')}"><strong>${esc(n.title)}</strong>${n.body ? `<small>${esc(n.body)}</small>` : ''}<small>${timeAgo(n.created_at)}</small></a>`).join('')
        : '<p class="muted small" style="padding:10px">ยังไม่มีการแจ้งเตือน บันทึกประกาศหรือการค้นหาไว้ แล้วเราจะเตือนให้</p>'}`;
    document.body.append(panel);
    if (data.unread) { await api('/notifications/read', { method: 'POST', body: {} }).catch(() => {}); data = { ...data, unread: 0 }; paint(); }
  });
  document.addEventListener('click', (e) => { if (!e.target.closest('#notif-panel')) $('#notif-panel')?.remove(); });
}

// ---------- PWA: service worker, install prompt, offline badge ----------
if ('serviceWorker' in navigator) {
  addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch((e) => console.warn('SW', e)));
}
// Kept on window so page modules can offer an "install app" button.
window.__pwa = { event: null };
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); window.__pwa.event = e; document.dispatchEvent(new CustomEvent('pwa:installable')); });
function offlineBadge() {
  const old = $('.offline-badge');
  if (old) old.outerHTML = '';
  if (!navigator.onLine) document.body.insertAdjacentHTML('beforeend', '<div class="offline-badge" role="status">📴 ออฟไลน์ · <a href="/exam-offline.html" style="color:inherit;text-decoration:underline">ฝึกข้อสอบออฟไลน์</a></div>');
}
addEventListener('online', offlineBadge);
addEventListener('offline', offlineBadge);

await shell().catch(() => {});
offlineBadge();
bell();
import('./fx.js?v=5').then((m) => m.initFx()).catch((e) => console.warn('fx', e));
if (!['exam-take', 'tutor', 'exam-offline', 'story-new', 'interview', 'admin'].includes(document.body.dataset.page)) {
  import('./chatbot.js?v=5').then((m) => m.initChatbot()).catch((e) => console.warn('chatbot', e));
}

// 3D scenes: the glass blob behind every hero, and a softer full-screen version on focused pages.
{
  const hero = document.querySelector('.hero');
  const focused = ['auth', 'reset', 'onboarding', 'offline', 'notfound'].includes(document.body.dataset.page);
  const host = hero || (focused ? document.querySelector('#main') : null);
  if (host && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    // The home hero has its own stage column, so the scene never sits behind the headline.
    const stage = hero?.querySelector('.hero__stage');
    const el = document.createElement('div');
    // Other hero pages: a smaller scene tucked in the top corner, clear of the centred headline.
    const corner = hero && !stage;
    el.className = hero ? `scene3d hero-3d${corner ? ' hero-3d--corner' : ''}` : 'scene3d';
    el.setAttribute('aria-hidden', 'true');
    (stage || host).prepend(el);
    const start = () => import('./scene3d.js?v=5').then((m) => m.mountHero(el, { compact: !hero || document.body.dataset.page !== 'home', stage: Boolean(stage) || corner })).catch((e) => console.warn('3d', e));
    // Let the page's own content load first.
    if ('requestIdleCallback' in window) requestIdleCallback(start, { timeout: 1500 }); else setTimeout(start, 300);
  }
}
// Reveal static content right away; page modules may wait on the network (APIs, CDN charts).
reveal();
const page = document.body.dataset.page;
if (page) {
  try { await import(`./pages/${page}.js`); } catch (e) { console.error(e); }
}
reveal();
