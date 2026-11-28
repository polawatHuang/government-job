import { $, api, daysUntil, enablePush, esc, getMe, getMeta, handleQuota, jobCard, reveal, skeletons, thDate, toast } from '../lib.js';
import { badgesGrid, studyPlanBlock } from '../widgets.js';

const me = await getMe();
if (!me || !me.onboarded) {
  location.replace(me ? '/onboarding.html?next=/me.html' : '/auth.html?next=/me.html');
  await new Promise(() => {}); // stop here while navigating away
}

const meta = await getMeta();
const p = me.profile || {};
const hour = Number(new Date().toLocaleString('en-US', { hour: 'numeric', hour12: false, timeZone: 'Asia/Bangkok' }));
$('#greet-time').textContent = hour < 12 ? 'อรุณสวัสดิ์ ☀️' : hour < 17 ? 'สวัสดีตอนบ่าย 🌤' : 'สวัสดีตอนเย็น 🌙';
$('#greet-name').textContent = me.display_name;
const goal = [p.goal_position, p.goal_agency].filter(Boolean).join(' · ');
if (goal) $('#goal-line').innerHTML = `🎯 เป้าหมาย: <strong>${esc(goal)}</strong>`;
const province = meta.provinces.find((x) => x.code === p.province_code);
$('#profile-chips').innerHTML = [
  meta.education_levels[p.education_level] && `🎓 ${meta.education_levels[p.education_level]}`,
  p.major && `📚 ${p.major}`,
  province && `📍 ${province.name_th}`,
  meta.kor_status[p.kor_status],
].filter(Boolean).map((t) => `<span class="chip">${esc(t)}</span>`).join('');

// Countdown to the user's target exam date.
if (p.goal_exam_date) {
  const box = $('#goal-countdown');
  const target = new Date(`${String(p.goal_exam_date).slice(0, 10)}T09:00:00+07:00`);
  const tick = () => {
    const ms = Math.max(0, target - Date.now());
    const d = Math.floor(ms / 86400000), h = Math.floor(ms / 3600000) % 24, m = Math.floor(ms / 60000) % 60, s = Math.floor(ms / 1000) % 60;
    box.innerHTML = `<p class="small muted" style="margin-bottom:6px">นับถอยหลังถึงวันสอบ (${thDate(p.goal_exam_date)})</p>
      <div class="countdown"><div><strong>${d}</strong><small>วัน</small></div><div><strong>${h}</strong><small>ชม.</small></div><div><strong>${m}</strong><small>นาที</small></div><div><strong>${s}</strong><small>วินาที</small></div></div>`;
  };
  tick();
  setInterval(tick, 1000);
}

// Saved jobs with document-checklist progress.
const savedEl = $('#saved');
savedEl.innerHTML = skeletons(2);
const saved = await api('/me/saved').catch(() => []);
savedEl.innerHTML = saved.length
  ? saved.map((j) => {
    const total = j.documents_required.length;
    const done = Object.values(j.checklist || {}).filter(Boolean).length;
    const card = jobCard(j);
    const extra = total
      ? `<div class="small" style="margin-top:-2px">เอกสาร ${done}/${total}<div class="progress"><i style="width:${(done / total) * 100}%"></i></div></div>`
      : '';
    const exam = j.exam_date && daysUntil(j.exam_date) >= 0 ? `<span class="chip chip--info">📝 สอบอีก ${daysUntil(j.exam_date)} วัน</span>` : '';
    return card.replace('<div class="job-card__bar"', `${extra}${exam ? `<div class="chips">${exam}</div>` : ''}<div class="job-card__bar"`);
  }).join('')
  : `<div class="empty card"><div class="empty__art">⭐</div><h3>ยังไม่ได้ติดตามประกาศไหนเลย</h3><p class="muted">กด "บันทึกเข้าแผนของฉัน" ในหน้าประกาศ เพื่อติดตามวันปิดรับและเตรียมเอกสาร</p><a class="btn btn--primary btn--sm" href="/jobs.html">ค้นหางาน</a></div>`;

const recs = await api('/me/recommendations').catch(() => []);
$('#recs').innerHTML = recs.length ? recs.map((j) => jobCard(j)).join('') : '<p class="muted">ยังไม่มีประกาศที่ตรงกับโปรไฟล์ตอนนี้</p>';

const searches = await api('/me/searches').catch(() => []);
const searchEl = $('#searches');
const toQs = (q) => new URLSearchParams(Object.entries(q).filter(([, v]) => v !== '' && v != null)).toString();
searchEl.innerHTML = searches.length
  ? searches.map((s) => `<span class="chip"><a href="/jobs.html?${toQs(s.query)}">${esc(s.label)}</a><button class="chip--btn" style="border:0;background:none;cursor:pointer" data-del="${s.id}" aria-label="ลบ">✕</button></span>`).join('')
  : '<p class="muted">กด "บันทึกการค้นหา" ในหน้าค้นหางาน เพื่อกลับมาดูได้เร็วๆ</p>';
searchEl.addEventListener('click', async (e) => {
  const id = e.target.dataset?.del;
  if (!id) return;
  await api(`/me/searches/${id}`, { method: 'DELETE' });
  e.target.closest('.chip').remove();
});

$('#logout').onclick = async () => { await api('/auth/logout', { method: 'POST' }); location.href = '/'; };
$('#export').onclick = async () => {
  const data = await api('/me/export');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  a.download = 'my-data.json';
  a.click();
};
$('#delete').onclick = async () => {
  if (!confirm('ลบบัญชีและข้อมูลทั้งหมดถาวร? การกระทำนี้ย้อนกลับไม่ได้')) return;
  try { await api('/me/account', { method: 'DELETE' }); location.href = '/'; } catch (e) { toast(e.message, 'error'); }
};
reveal();

// ---------- AI study plan ----------
const planBody = $('#plan-body');
const plan = await api('/game/study-plan').catch(() => null);
if (plan) { planBody.innerHTML = studyPlanBlock(plan); $('#make-plan').textContent = '↻ จัดแผนใหม่'; }
$('#make-plan').addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  btn.disabled = true;
  btn.innerHTML = '<span class="ai-badge" style="color:#fff;-webkit-text-fill-color:#fff">✦ AI กำลังวิเคราะห์และจัดแผน…</span>';
  try {
    const p2 = await api('/game/study-plan', { method: 'POST' });
    planBody.innerHTML = studyPlanBlock(p2);
    btn.textContent = '↻ จัดแผนใหม่';
  } catch (err) {
    if (!handleQuota(err)) toast(err.message, 'error');
    btn.textContent = '✦ ให้ AI จัดแผน';
  }
  btn.disabled = false;
});

// ---------- badges ----------
const game = await api('/game/summary').catch(() => null);
if (game) {
  $('#badges').innerHTML = badgesGrid(game.badges, game.all_badges);
  $('#badge-count').textContent = `${game.badges.length}/${Object.keys(game.all_badges).length}`;
}

// ---------- notification settings ----------
async function drawNotify() {
  const prefs = await api('/notifications/prefs');
  const box = $('#notify-body');
  const pushSupported = 'serviceWorker' in navigator && 'PushManager' in window;
  box.innerHTML = `
    <label class="switch"><span>แจ้งเตือนทางอีเมล${prefs.email_available ? '' : ' <span class="small muted">(ยังไม่เปิดใช้ในระบบ)</span>'}</span><input type="checkbox" data-pref="email_enabled" ${prefs.email_enabled ? 'checked' : ''}></label>
    <label class="switch"><span>แจ้งเตือนบนเครื่อง (Web Push)${prefs.push_devices ? ` <span class="small muted">· ${prefs.push_devices} เครื่อง</span>` : ''}</span><input type="checkbox" data-pref="push_enabled" ${prefs.push_enabled ? 'checked' : ''}></label>
    <label class="switch"><span>แจ้งเตือนทาง LINE</span><input type="checkbox" data-pref="line_enabled" ${prefs.line_enabled ? 'checked' : ''}></label>
    ${prefs.push_available && pushSupported ? `<button class="btn btn--ghost btn--sm" id="enable-push" style="margin:6px 0 10px">📲 เปิดการแจ้งเตือนบนเครื่องนี้</button>` : ''}
    <p class="small muted" style="margin:10px 0 4px">ประเภทการแจ้งเตือน</p>
    ${Object.entries(prefs.labels).map(([k, label]) => `<label class="switch"><span>${esc(label)}</span><input type="checkbox" data-type="${k}" ${prefs.types[k] === false ? '' : 'checked'}></label>`).join('')}`;
  $('#enable-push')?.addEventListener('click', async () => {
    try { await enablePush(); toast('📲 เปิดการแจ้งเตือนบนเครื่องนี้แล้ว'); drawNotify(); } catch (err) { toast(err.message, 'error'); }
  });
}
// One listener for the settings box; it survives redraws.
$('#notify-body').addEventListener('change', async () => {
  const box = $('#notify-body');
  const body = { email_enabled: $('[data-pref="email_enabled"]', box).checked, push_enabled: $('[data-pref="push_enabled"]', box).checked, line_enabled: $('[data-pref="line_enabled"]', box).checked, types: {} };
  box.querySelectorAll('[data-type]').forEach((i) => { body.types[i.dataset.type] = i.checked; });
  try { await api('/notifications/prefs', { method: 'PUT', body }); toast('บันทึกการตั้งค่าแล้ว'); } catch (err) { toast(err.message, 'error'); }
});
await drawNotify();
$('#test-notify').addEventListener('click', async () => {
  try { await api('/notifications/test', { method: 'POST' }); toast('ส่งการแจ้งเตือนทดสอบแล้ว ดูที่กระดิ่ง 🔔'); } catch (err) { toast(err.message, 'error'); }
});
if (location.hash) document.querySelector(location.hash)?.scrollIntoView({ behavior: 'smooth' });
reveal();

// ---------- LINE OA linking ----------
async function drawLine() {
  const st = await api('/line/status').catch(() => null);
  if (!st?.available) return;
  let box = $('#line-box');
  if (!box) { $('#notify-body').insertAdjacentHTML('afterend', '<div id="line-box" style="margin-top:14px;padding-top:14px;border-top:1px solid var(--border)"></div>'); box = $('#line-box'); }
  box.innerHTML = st.linked
    ? `<div class="switch"><span>💚 เชื่อม LINE แล้ว รับแจ้งเตือนทาง LINE</span><button class="btn btn--ghost btn--sm" id="line-unlink">ยกเลิก</button></div>`
    : `<p><strong>💚 รับแจ้งเตือนทาง LINE</strong></p><ol class="bullets small"><li>${st.add_friend_url ? `<a href="${esc(st.add_friend_url)}" target="_blank" rel="noopener">เพิ่มเพื่อน LINE Official Account</a>` : 'เพิ่มเพื่อน LINE OA ของเรา'}</li><li>กดปุ่มด้านล่างเพื่อรับรหัส แล้วส่งรหัสในแชท LINE</li></ol>
       <button class="btn btn--ghost btn--sm" id="line-code">รับรหัสเชื่อม LINE</button> <strong id="line-code-val" style="font-size:1.4rem;letter-spacing:.15em"></strong>`;
  $('#line-unlink')?.addEventListener('click', async () => { await api('/line/link', { method: 'DELETE' }); drawLine(); });
  $('#line-code')?.addEventListener('click', async () => {
    const r = await api('/line/link-code', { method: 'POST' });
    $('#line-code-val').textContent = r.code;
    toast('ส่งรหัสนี้ในแชท LINE ภายใน 15 นาที');
  });
}
drawLine();

// ---------- Install as an app ----------
const banner = $('#install-banner');
const isStandalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
function showInstall() { if (!isStandalone) banner.classList.remove('hidden'); }
if (window.__pwa?.event) showInstall();
document.addEventListener('pwa:installable', showInstall);
if (isIos && !isStandalone) {
  showInstall();
  $('#install-hint').textContent = 'บน iPhone: แตะปุ่มแชร์ ⤴ แล้วเลือก "เพิ่มไปยังหน้าจอโฮม" เพื่อรับแจ้งเตือน';
  $('#install-btn').classList.add('hidden');
}
$('#install-btn').addEventListener('click', async () => {
  const ev = window.__pwa?.event;
  if (!ev) return;
  ev.prompt();
  const { outcome } = await ev.userChoice;
  window.__pwa.event = null;
  if (outcome === 'accepted') { banner.classList.add('hidden'); toast('🎉 ติดตั้งแล้ว เปิดได้จากหน้าจอโฮม'); }
});

// ---------- sign-in methods: password + LINE Login ----------
async function drawSecurity() {
  const [fresh, metaNow] = await Promise.all([getMe(true), getMeta()]);
  const box = $('#security-body');
  const lineLinked = fresh.providers?.includes('line');
  box.innerHTML = `
    <div class="switch"><span>อีเมล: <strong>${esc(fresh.email)}</strong> ${fresh.email_verified ? '<span class="chip chip--ok">ยืนยันแล้ว</span>' : fresh.verification_required ? '<span class="chip chip--warn">ยังไม่ยืนยัน</span>' : ''}</span></div>
    ${metaNow.line_login ? `<div class="switch"><span>💚 เข้าสู่ระบบด้วย LINE</span>${lineLinked ? '<span class="chip chip--ok">เชื่อมแล้ว</span>' : '<a class="btn btn--line btn--sm" style="margin:0" href="/auth/line?link=1">เชื่อมบัญชี LINE</a>'}</div>` : ''}
    <form id="pw-form" style="margin-top:12px">
      <p class="small muted" style="margin-bottom:8px">${fresh.has_password ? 'เปลี่ยนรหัสผ่าน' : 'ตั้งรหัสผ่าน เพื่อเข้าสู่ระบบด้วยอีเมลได้ด้วย'}</p>
      ${fresh.has_password ? '<label class="field"><span>รหัสผ่านเดิม</span><input class="input" type="password" name="current" autocomplete="current-password" required></label>' : ''}
      <label class="field"><span>รหัสผ่านใหม่</span><input class="input" type="password" name="password" minlength="8" autocomplete="new-password" required></label>
      <button class="btn btn--ghost btn--sm">${fresh.has_password ? 'เปลี่ยนรหัสผ่าน' : 'ตั้งรหัสผ่าน'}</button>
    </form>`;
  $('#pw-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      await api('/auth/change-password', { method: 'POST', body: { current: f.current?.value, password: f.password.value } });
      toast('🔐 บันทึกรหัสผ่านแล้ว อุปกรณ์อื่นถูกออกจากระบบ');
      drawSecurity();
    } catch (err) { toast(err.message, 'error'); }
  });
}
drawSecurity();

const qs = new URLSearchParams(location.search);
if (qs.get('verified') === '1') { toast('✅ ยืนยันอีเมลเรียบร้อย'); document.querySelector('#verify-banner')?.classList.add('hidden'); }
if (qs.get('verified') === '0') toast('ลิงก์ยืนยันไม่ถูกต้องหรือหมดอายุ กดส่งใหม่ได้ที่แถบด้านบน', 'error');
if (qs.get('line') === 'linked') toast('💚 เชื่อมบัญชี LINE แล้ว');
if ([...qs.keys()].length) history.replaceState(null, '', location.pathname + location.hash);

// ---------- privacy center (per-purpose consent) ----------
async function drawConsents() {
  const c = await api('/me/consents');
  const box = $('#consent-body');
  box.innerHTML = Object.entries(c.purposes).map(([k, p]) => `<label class="switch"><span><strong>${esc(p.label)}</strong><small class="muted" style="display:block">${esc(p.desc)}</small></span>
    <input type="checkbox" data-consent="${k}" ${c.granted[k] ? 'checked' : ''}></label>`).join('') + `<p class="small muted" style="margin-top:8px">เวอร์ชันความยินยอม ${esc(c.version)} · อ่าน<a href="/privacy.html">นโยบายความเป็นส่วนตัว</a></p>`;
  box.querySelectorAll('[data-consent]').forEach((i) => i.addEventListener('change', async () => {
    try {
      await api('/me/consents', { method: 'PUT', body: { granted: { [i.dataset.consent]: i.checked } } });
      toast(i.checked ? 'อนุญาตแล้ว ✨' : 'ถอนความยินยอมแล้ว');
    } catch (err) { i.checked = !i.checked; toast(err.message, 'error'); }
  }));
}
drawConsents();
