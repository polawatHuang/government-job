import { $, api, daysUntil, esc, getMe, getMeta, jobCard, reveal, skeletons, thDate, toast } from '../lib.js';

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
