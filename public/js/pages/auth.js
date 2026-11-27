import { $, $$, api, getMe } from '../lib.js';

const params = new URLSearchParams(location.search);
const safeNext = (n) => (n && n.startsWith('/') && !n.startsWith('//') ? n : '/me.html');
const next = safeNext(params.get('next'));
const form = $('#auth-form');
const err = $('#auth-error');
let mode = params.get('mode') === 'register' ? 'register' : 'login';

const me = await getMe();
if (me) location.replace(next);

function setMode(m) {
  mode = m;
  $$('[data-mode]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.mode === m)));
  $$('[data-register]').forEach((el) => el.classList.toggle('hidden', m !== 'register'));
  $('#auth-title').textContent = m === 'register' ? 'เริ่มต้นเส้นทางสอบติด' : 'ยินดีต้อนรับกลับมา';
  $('#auth-sub').textContent = m === 'register' ? 'สมัครฟรี ใช้เวลาไม่ถึง 1 นาที' : 'เข้าสู่ระบบเพื่อดูงานที่ตรงกับคุณ';
  $('#auth-submit').textContent = m === 'register' ? 'สร้างบัญชี' : 'เข้าสู่ระบบ';
  form.password.autocomplete = m === 'register' ? 'new-password' : 'current-password';
  err.textContent = '';
}
$$('[data-mode]').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
setMode(mode);

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  err.textContent = '';
  const body = { email: form.email.value.trim(), password: form.password.value };
  if (mode === 'register') {
    body.display_name = form.display_name.value.trim() || body.email.split('@')[0];
    body.accept_terms = form.accept_terms.checked;
    if (!body.accept_terms) { err.textContent = 'กรุณายอมรับเงื่อนไขและนโยบายความเป็นส่วนตัว'; return; }
    if (body.password.length < 8) { err.textContent = 'รหัสผ่านอย่างน้อย 8 ตัวอักษร'; return; }
  }
  const btn = $('#auth-submit');
  btn.disabled = true;
  try {
    const user = await api(`/auth/${mode}`, { method: 'POST', body });
    location.href = user.onboarded ? next : `/onboarding.html?next=${encodeURIComponent(next)}`;
  } catch (ex) {
    err.textContent = ex.issues?.[0]?.message && ex.code === 'validation' ? `ข้อมูลไม่ถูกต้อง: ${ex.issues[0].path}` : ex.message;
    btn.disabled = false;
  }
});
