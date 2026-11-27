// Boot: inject header / tab bar / footer, then load the page module.
import { $, esc, getMe, reveal } from './lib.js';

const ICONS = {
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  chart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
  exam: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3h6l1 2h3v16H5V5h3z"/><path d="m9 13 2 2 4-4"/></svg>',
  user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>',
};
const TABS = [
  ['/', 'หน้าแรก', 'home', 'home'],
  ['/jobs.html', 'ค้นหางาน', 'search', 'jobs'],
  ['/exam.html', 'ฝึกสอบ', 'exam', 'exam'],
  ['/dashboard.html', 'ภาพรวม', 'chart', 'dashboard'],
  ['/me.html', 'ของฉัน', 'user', 'me'],
];

async function shell() {
  const page = document.body.dataset.page || '';
  const SECTION = { job: 'jobs', 'exam-take': 'exam', tutor: 'exam', pricing: 'me' };
  const cur = (key) => (key === page || SECTION[page] === key ? ' aria-current="page"' : '');
  const header = $('#app-header');
  header.className = 'header';
  header.innerHTML = `<div class="container header__in">
    <a class="logo" href="/"><span class="logo__mark">ส</span><span>สอบติด<span class="grad-text">.ไทย</span></span></a>
    <nav class="nav">${TABS.map(([href, label, , key]) => `<a href="${href}"${cur(key)}>${label}</a>`).join('')}</nav>
    <div class="header__right" id="header-right"><a class="btn btn--primary btn--sm" href="/auth.html">เข้าสู่ระบบ</a></div>
  </div>`;
  const tabbar = $('#app-tabbar');
  // Focused flows (sign-in, onboarding) hide the tab bar so the form owns the screen.
  if (['auth', 'onboarding', 'exam-take'].includes(page)) document.body.classList.add('no-tabbar');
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
      <a class="avatar" href="/me.html" title="${esc(me.display_name)}">${esc([...me.display_name][0] || 'ฉ')}</a>`;
  }
}

await shell();
// Reveal static content right away; page modules may wait on the network (APIs, CDN charts).
reveal();
const page = document.body.dataset.page;
if (page) {
  try { await import(`./pages/${page}.js`); } catch (e) { console.error(e); }
}
reveal();
