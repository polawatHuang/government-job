import { $, api, toast } from '../lib.js';

const token = new URLSearchParams(location.search).get('token');
const form = $('#reset-form');
const err = $('#reset-error');
// Keep the token out of the address bar / history once the page has it.
history.replaceState(null, '', location.pathname);
if (!token) err.textContent = 'ลิงก์ไม่ครบ กรุณาเปิดจากอีเมลอีกครั้ง';

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  err.textContent = '';
  if (form.password.value.length < 8) { err.textContent = 'รหัสผ่านอย่างน้อย 8 ตัวอักษร'; return; }
  if (form.password.value !== form.confirm.value) { err.textContent = 'รหัสผ่านทั้งสองช่องไม่ตรงกัน'; return; }
  const btn = $('#reset-submit');
  btn.disabled = true;
  try {
    await api('/auth/reset', { method: 'POST', body: { token, password: form.password.value } });
    toast('🔐 ตั้งรหัสผ่านใหม่แล้ว');
    location.href = '/me.html';
  } catch (ex) { err.textContent = ex.message; btn.disabled = false; }
});
