import { $, $$, api, esc, getMe, getMeta } from '../lib.js';

const me = await getMe();
if (!me) {
  location.replace(`/auth.html?next=${encodeURIComponent(location.pathname)}`);
  await new Promise(() => {});
}

const params = new URLSearchParams(location.search);
const next = (() => { const n = params.get('next'); return n && n.startsWith('/') && !n.startsWith('//') ? n : '/me.html'; })();
const form = $('#wizard');
const err = $('#wiz-error');
const meta = await getMeta();

const EDU_ICONS = { m3: '📘', m6: '🎒', vocational: '🔧', high_vocational: '🛠️', bachelor: '🎓', master: '📚', doctorate: '🧠' };
const KOR_ICONS = { none: '🌱', passed_vocational: '✅', passed_bachelor: '🏅', passed_master: '🏆' };
const tile = (name, value, label, icon) => `<label class="option"><input type="radio" name="${name}" value="${value}"><span><em>${icon}</em>${esc(label)}</span></label>`;
$('#edu-options').innerHTML = Object.entries(meta.education_levels).map(([k, v]) => tile('education_level', k, v, EDU_ICONS[k] || '🎓')).join('');
$('#kor-options').innerHTML = Object.entries(meta.kor_status).map(([k, v]) => tile('kor_status', k, v, KOR_ICONS[k] || '✅')).join('');
form.province_code.insertAdjacentHTML('beforeend', meta.provinces.map((p) => `<option value="${p.code}">${esc(p.name_th)}</option>`).join(''));

// Prefill when editing an existing profile.
const p = me?.profile;
if (p) {
  for (const k of ['major', 'province_code', 'goal_agency', 'goal_position', 'goal_exam_date']) if (p[k]) form.elements[k].value = String(p[k]).slice(0, 10);
  for (const k of ['education_level', 'kor_status']) { const r = form.querySelector(`input[name="${k}"][value="${p[k]}"]`); if (r) r.checked = true; }
}

const steps = $$('[data-step]');
let i = 0;
function show(n) {
  i = n;
  steps.forEach((s, idx) => s.classList.toggle('is-active', idx === n));
  $$('.steps i').forEach((b, idx) => b.classList.toggle('is-done', idx <= n));
  $('#back').style.visibility = n === 0 ? 'hidden' : 'visible';
  $('#next').textContent = n === 3 ? 'เสร็จสิ้น ✨' : 'ถัดไป';
  err.textContent = '';
}
show(0);

// Auto-advance when picking a tile (feels snappy on mobile).
form.addEventListener('change', (e) => {
  if (e.target.type === 'radio') setTimeout(() => $('#next').click(), 250);
});

$('#back').onclick = () => show(Math.max(0, i - 1));
$('#next').onclick = async () => {
  if (i === 0 && !form.education_level.value) { err.textContent = 'เลือกวุฒิการศึกษาก่อนนะ'; return; }
  if (i === 2 && !form.kor_status.value) { err.textContent = 'เลือกสถานะภาค ก. ก่อนนะ'; return; }
  if (i < 3) { show(i + 1); return; }

  const body = Object.fromEntries(['education_level', 'major', 'province_code', 'kor_status', 'goal_agency', 'goal_position', 'goal_exam_date']
    .map((k) => [k, form.elements[k].value || null]));
  $('#wiz-nav').classList.add('hidden');
  steps.forEach((s) => s.classList.remove('is-active'));
  $('[data-step="done"]').classList.add('is-active');
  try {
    await api('/me/profile', { method: 'PUT', body });
    const [recs] = await Promise.all([api('/me/recommendations').catch(() => []), new Promise((r) => setTimeout(r, 1400))]);
    $('#done-art').textContent = '🎉';
    $('#done-title').textContent = recs.length ? `เจอ ${recs.length} ประกาศที่ตรงกับคุณ!` : 'ตั้งเป้าหมายเรียบร้อย!';
    $('#done-sub').textContent = recs.length ? 'เราเรียงงานที่คุณมีโอกาสสมัครได้มากที่สุดไว้ให้แล้ว' : 'ยังไม่มีประกาศที่ตรงตอนนี้ เราจะคอยหาให้ทุกวัน';
    const btn = $('#done-btn');
    btn.href = next;
    btn.classList.remove('hidden');
  } catch (e) {
    $('#wiz-nav').classList.remove('hidden');
    show(3);
    err.textContent = e.message;
  }
};
