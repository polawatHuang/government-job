// Sign in / sign up / forgot password / finish a LINE sign-up.
import { $, $$, api, esc, getMe, getMeta } from '../lib.js';

const params = new URLSearchParams(location.search);
const safeNext = (n) => (n && n.startsWith('/') && !n.startsWith('//') ? n : '/me.html');
const next = safeNext(params.get('next'));
const form = $('#auth-form');
const err = $('#auth-error');
const ERRORS = {
  line_disabled: 'ยังไม่เปิดให้เข้าสู่ระบบด้วย LINE',
  line_cancelled: 'ยกเลิกการเข้าสู่ระบบด้วย LINE แล้ว',
  line_failed: 'เข้าสู่ระบบด้วย LINE ไม่สำเร็จ ลองใหม่อีกครั้ง',
  line_state: 'หมดเวลาหรือคำขอไม่ถูกต้อง ลองใหม่อีกครั้ง',
  line_taken: 'บัญชี LINE นี้ผูกกับผู้ใช้อื่นอยู่แล้ว',
};

let mode = ['register', 'forgot', 'line'].includes(params.get('mode')) ? params.get('mode') : 'login';
let pending = null;

const [me, meta] = await Promise.all([getMe(), getMeta()]);
if (me && mode !== 'line') location.replace(next);

if (meta.line_login) {
  $('#line-btn').href = `/auth/line?next=${encodeURIComponent(next)}`;
  $('#line-btn').classList.remove('hidden');
  $('#line-divider').classList.remove('hidden');
}
if (mode === 'line') {
  pending = await api('/auth/line/pending');
  if (!pending) mode = 'login';
}

const consents = () => ({ ai_processing: form.c_ai_processing.checked, personalization: form.c_personalization.checked, marketing: form.c_marketing.checked });

const COPY = {
  login: ['ยินดีต้อนรับกลับมา', 'เข้าสู่ระบบเพื่อดูงานที่ตรงกับคุณ', 'เข้าสู่ระบบ'],
  register: ['เริ่มต้นเส้นทางสอบติด', 'สมัครฟรี ใช้เวลาไม่ถึง 1 นาที', 'สร้างบัญชี'],
  forgot: ['ลืมรหัสผ่าน?', 'กรอกอีเมลที่ใช้สมัคร เราจะส่งลิงก์ตั้งรหัสผ่านใหม่ให้', 'ส่งลิงก์ตั้งรหัสผ่านใหม่'],
  line: ['อีกนิดเดียว! 💚', 'ยืนยันข้อมูลเพื่อสร้างบัญชีด้วย LINE', 'สร้างบัญชี'],
};

function setMode(m) {
  mode = m;
  const keys = new Set([m, ...(m === 'line' && pending?.needs_email ? ['line-email'] : [])]);
  $$('[data-mode]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.mode === m)));
  $$('[data-show]').forEach((el) => el.classList.toggle('hidden', !el.dataset.show.split(' ').some((k) => keys.has(k))));
  $('#mode-tabs').classList.toggle('hidden', m === 'forgot' || m === 'line');
  const showLine = meta.line_login && (m === 'login' || m === 'register');
  $('#line-btn').classList.toggle('hidden', !showLine);
  $('#line-divider').classList.toggle('hidden', !showLine);
  const [title, sub, cta] = COPY[m];
  $('#auth-title').textContent = title;
  $('#auth-sub').textContent = m === 'line' && pending ? `สวัสดี ${pending.name} ${pending.needs_email ? 'กรอกอีเมลไว้รับการแจ้งเตือนและกู้คืนบัญชี' : 'ยอมรับเงื่อนไขเพื่อเริ่มใช้งาน'}` : sub;
  $('#auth-submit').textContent = cta;
  form.password.autocomplete = m === 'register' ? 'new-password' : 'current-password';
  if (m === 'line' && pending && !form.display_name.value) form.display_name.value = pending.name;
  err.textContent = '';
}
$$('[data-mode]').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
$('#to-forgot').addEventListener('click', (e) => { e.preventDefault(); setMode('forgot'); });
setMode(mode);
if (ERRORS[params.get('error')]) err.textContent = ERRORS[params.get('error')];

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  err.textContent = '';
  const email = form.email.value.trim();
  const btn = $('#auth-submit');
  btn.disabled = true;
  try {
    if (mode === 'forgot') {
      const r = await api('/auth/forgot', { method: 'POST', body: { email } });
      form.innerHTML = `<div class="empty"><div class="empty__art">📬</div><h2>เช็คอีเมลของคุณ</h2>
        <p class="muted">ถ้ามีบัญชีที่ใช้ ${esc(email)} เราได้ส่งลิงก์ตั้งรหัสผ่านใหม่ไปแล้ว (ใช้ได้ 1 ชั่วโมง) อย่าลืมดูในกล่องสแปมด้วย</p>
        ${r.mail_enabled ? '' : '<p class="small" style="color:var(--warn)">ระบบส่งอีเมลยังไม่เปิดใช้งาน กรุณาติดต่อผู้ดูแล</p>'}
        <a class="btn btn--ghost" href="/auth.html">กลับไปหน้าเข้าสู่ระบบ</a></div>`;
      return;
    }
    if (mode === 'line') {
      if (!form.accept_terms.checked) throw new Error('กรุณายอมรับเงื่อนไขและนโยบายความเป็นส่วนตัว');
      await api('/auth/line/complete', { method: 'POST', body: { email: pending.needs_email ? email : undefined, display_name: form.display_name.value.trim() || undefined, accept_terms: true, consents: consents() } });
      location.href = `/onboarding.html?next=${encodeURIComponent(next)}`;
      return;
    }
    const body = { email, password: form.password.value };
    if (mode === 'register') {
      body.display_name = form.display_name.value.trim() || email.split('@')[0];
      body.accept_terms = form.accept_terms.checked;
      body.consents = consents();
      if (!body.accept_terms) throw new Error('กรุณายอมรับเงื่อนไขและนโยบายความเป็นส่วนตัว');
      if (body.password.length < 8) throw new Error('รหัสผ่านอย่างน้อย 8 ตัวอักษร');
    }
    const user = await api(`/auth/${mode}`, { method: 'POST', body });
    // Admins skip the job-seeker onboarding and land in the back office (unless sent elsewhere).
    if (user.role === 'admin') { location.href = params.get('next') ? next : '/admin.html'; return; }
    location.href = user.onboarded ? next : `/onboarding.html?next=${encodeURIComponent(next)}`;
  } catch (ex) {
    err.textContent = ex.code === 'validation' && ex.issues?.[0] ? `ข้อมูลไม่ถูกต้อง: ${ex.issues[0].message}` : ex.message;
    btn.disabled = false;
  }
});
