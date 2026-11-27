// Create / edit a success story. Photos are re-encoded to JPEG in the browser
// (this also drops EXIF/GPS); the server strips metadata again as a second line of defence.
import { $, $$, api, esc, getMe, handleQuota, toast } from '../lib.js';

const me = await getMe();
if (!me) { location.replace(`/auth.html?next=${encodeURIComponent(location.pathname + location.search)}`); await new Promise(() => {}); }

const form = $('#story-form');
const err = $('#form-error');
const editId = Number(new URLSearchParams(location.search).get('edit')) || null;
const { features } = await api('/stories/meta');
const photos = [];
let proof = null;

$('#features').innerHTML = Object.entries(features).map(([k, v]) => `<label><input type="checkbox" name="features" value="${k}"><span>${esc(v)}</span></label>`).join('');

async function toJpeg(file, max = 1600) {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * scale);
  c.height = Math.round(img.height * scale);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.85);
}

function drawPhotos() {
  $('#photos').innerHTML = [0, 1, 2, 3].map((i) => photos[i]
    ? `<div class="slot"><img src="${photos[i]}" alt=""><button type="button" data-rm="${i}" aria-label="ลบรูป">✕</button></div>`
    : `<label class="slot">＋<input type="file" accept="image/*" hidden data-add></label>`).join('');
}
drawPhotos();
$('#photos').addEventListener('change', async (e) => {
  if (!e.target.matches('[data-add]')) return;
  for (const f of [...e.target.files].slice(0, 4 - photos.length)) {
    try { photos.push(await toJpeg(f)); } catch { toast('อ่านรูปไม่ได้', 'error'); }
  }
  drawPhotos();
});
$('#photos').addEventListener('click', (e) => { const i = e.target.dataset?.rm; if (i != null) { photos.splice(Number(i), 1); drawPhotos(); } });
$('#proof').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  proof = await toJpeg(f, 2000);
  $('#proof-name').textContent = `แนบแล้ว: ${f.name}`;
});

const body = form.body;
const count = () => { $('#body-count').textContent = `${body.value.length}/8000`; };
body.addEventListener('input', count);

$('#polish').addEventListener('click', async (e) => {
  if (body.value.trim().length < 30) { toast('เขียนอย่างน้อย 30 ตัวอักษรก่อนนะ', 'error'); return; }
  const btn = e.currentTarget;
  btn.disabled = true;
  btn.innerHTML = '<span class="ai-badge">✦ กำลังเกลา…</span>';
  try {
    const { text } = await api('/stories/polish', { method: 'POST', body: { text: body.value } });
    if (confirm(`AI เกลาให้แล้ว แทนที่ข้อความเดิมไหม?\n\n${text.slice(0, 600)}${text.length > 600 ? '…' : ''}`)) { body.value = text; count(); }
  } catch (ex) { if (!handleQuota(ex)) toast(ex.message, 'error'); }
  btn.disabled = false;
  btn.innerHTML = '<span class="ai-badge">✦</span> ให้ AI ช่วยเกลา';
});

if (editId) {
  const s = await api(`/stories/${editId}`);
  $('#form-title').textContent = 'แก้ไขเรื่องเล่า';
  for (const k of ['agency', 'position', 'exam_year', 'prep_months', 'title', 'body']) form.elements[k].value = s[k] ?? '';
  form.tips.value = s.tips.join('\n');
  $$('[name="features"]').forEach((c) => { c.checked = s.features_used.includes(c.value); });
  $('#photos-field').classList.add('hidden');
  $('#proof-field').classList.add('hidden');
  form.consent.closest('label').classList.add('hidden');
  $('#submit').textContent = 'บันทึกการแก้ไข';
  count();
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  err.textContent = '';
  const data = {
    agency: form.agency.value, position: form.position.value, title: form.title.value, body: form.body.value,
    exam_year: form.exam_year.value || null, prep_months: form.prep_months.value || null,
    tips: form.tips.value.split('\n').map((t) => t.trim()).filter(Boolean).slice(0, 10),
    features_used: $$('[name="features"]:checked').map((c) => c.value),
  };
  if (!editId && !form.consent.checked) { err.textContent = 'กรุณายืนยันสิทธิ์ในการเผยแพร่'; return; }
  const btn = $('#submit');
  btn.disabled = true;
  btn.innerHTML = '<span class="ai-badge" style="color:#fff;-webkit-text-fill-color:#fff">✦ กำลังตรวจเนื้อหาและอัปโหลด…</span>';
  try {
    const r = editId
      ? await api(`/stories/${editId}`, { method: 'PUT', body: data })
      : await api('/stories', { method: 'POST', body: { ...data, images: photos, proof, consent: true } });
    if (r.status === 'published') { toast('🌟 เผยแพร่แล้ว! ขอบคุณที่แบ่งปัน'); location.href = `/story.html?id=${r.id}`; return; }
    if (r.status === 'rejected') { err.textContent = `ยังเผยแพร่ไม่ได้: ${r.reason}`; }
    else { toast('ส่งแล้ว ผู้ดูแลจะตรวจและเผยแพร่เร็วๆ นี้'); location.href = '/stories.html?mine=1'; return; }
  } catch (ex) {
    err.textContent = ex.issues?.length ? `${ex.message}: ${ex.issues.map((i) => i.message).join(', ')}` : ex.message;
  }
  btn.disabled = false;
  btn.textContent = editId ? 'บันทึกการแก้ไข' : 'ส่งเรื่องเล่า';
});
