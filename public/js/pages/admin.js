import { $, $$, api, esc, getMe, getMeta, thDate, toast } from '../lib.js';

const me = await getMe();
if (me?.role !== 'admin') {
  $('#main').innerHTML = '<div class="empty card" style="margin-top:24px"><div class="empty__art">🔒</div><h2>สำหรับผู้ดูแลระบบเท่านั้น</h2></div>';
  await new Promise(() => {});
}
const meta = await getMeta();
const body = $('#tab-body');
const modal = $('#edit-modal');
const editForm = $('#edit-form');
let tab = 'needs_review';

const STATUS_CHIP = { needs_review: 'warn', pending: 'info', error: 'danger', published: 'ok', rejected: 'muted' };

async function loadOverview() {
  const o = await api('/admin/overview');
  const c = o.counts;
  $('#admin-kpis').innerHTML = [
    ['รอตรวจ', c.needs_review || 0, '🕵️'], ['เผยแพร่', c.published || 0, '✅'],
    ['AI วันนี้ (tokens)', Number(o.usage_today?.tokens || 0), '✦'], ['AI', o.ai_enabled ? 'พร้อม' : 'ยังไม่ตั้งค่า', '🔑'],
  ].map(([k, v, i]) => `<div class="kpi glass"><span class="kpi__icon">${i}</span><span class="kpi__label">${k}</span><strong class="kpi__value" style="font-size:1.6rem">${typeof v === 'number' ? v.toLocaleString('th-TH') : v}</strong></div>`).join('');
  return o;
}

async function renderPostings(status) {
  const rows = await api('/admin/postings', { query: { status } });
  if (!rows.length) { body.innerHTML = '<div class="empty card"><div class="empty__art">🎉</div><p class="muted">ไม่มีรายการ</p></div>'; return; }
  body.innerHTML = `<div class="table-wrap"><table><thead><tr><th>ประกาศ</th><th>สถานะ</th><th>ปิดรับ</th><th></th></tr></thead><tbody>
    ${rows.map((r) => `<tr>
      <td><strong>${esc(r.title)}</strong><br><span class="small muted">${esc(r.agency || '')} · ${esc(r.source_name || '')}</span>
        ${r.error ? `<br><span class="small" style="color:var(--warn)">⚠ ${esc(r.error)}</span>` : ''}</td>
      <td><span class="chip chip--${STATUS_CHIP[r.status]}">${r.status}</span>${r.ai_confidence != null ? `<br><span class="small muted">AI ${Math.round(r.ai_confidence * 100)}%</span>` : ''}</td>
      <td class="small">${thDate(r.apply_end)}</td>
      <td style="white-space:nowrap"><button class="btn btn--ghost btn--sm" data-edit="${r.id}">ตรวจ/แก้ไข</button>
        <button class="btn btn--ghost btn--sm" data-reprocess="${r.id}" title="ให้ AI อ่านใหม่">↻</button></td>
    </tr>`).join('')}</tbody></table></div>`;
}

const FIELDS = [
  ['title', 'หัวข้อประกาศ', 'text', true], ['position', 'ตำแหน่ง'], ['agency', 'หน่วยงาน'], ['ministry', 'กระทรวง'],
  ['job_type', 'ประเภทงาน', 'jobtype'], ['province_code', 'จังหวัด', 'province'], ['location_text', 'สถานที่ปฏิบัติงาน'],
  ['vacancies', 'อัตราว่าง', 'number'], ['salary_min', 'เงินเดือนต่ำสุด', 'number'], ['salary_max', 'เงินเดือนสูงสุด', 'number'],
  ['apply_start', 'เปิดรับ', 'date'], ['apply_end', 'ปิดรับ', 'date'], ['exam_date', 'วันสอบ', 'date'], ['fee', 'ค่าสมัคร', 'number'],
  ['kor_required', 'ต้องมีภาค ก.', 'kor'], ['apply_url', 'ลิงก์สมัคร', 'url', true],
  ['education_levels', 'วุฒิ (คั่นด้วย ,) เช่น bachelor,master', 'list', true], ['majors', 'สาขา (คั่นด้วย ,)', 'list', true],
  ['summary', 'สรุป', 'textarea', true], ['highlights', 'จุดเด่น (บรรทัดละข้อ)', 'lines', true], ['qualifications', 'คุณสมบัติ', 'textarea', true],
  ['documents_required', 'เอกสาร (บรรทัดละข้อ)', 'lines', true], ['exam_subjects', 'วิชาที่สอบ (บรรทัดละข้อ)', 'lines', true],
  ['selection_method', 'วิธีคัดเลือก', 'textarea', true],
];

function fieldHtml([k, label, type = 'text', wide], p) {
  const v = p[k];
  const cls = wide ? 'field span-2' : 'field';
  if (type === 'textarea' || type === 'lines') {
    const val = type === 'lines' ? (v || []).join('\n') : v || '';
    return `<label class="${cls}"><span>${label}</span><textarea class="input" rows="3" name="${k}">${esc(val)}</textarea></label>`;
  }
  if (type === 'jobtype') return `<label class="${cls}"><span>${label}</span><select class="select" name="${k}">${Object.entries(meta.job_types).map(([a, b]) => `<option value="${a}" ${a === v ? 'selected' : ''}>${b}</option>`).join('')}</select></label>`;
  if (type === 'province') return `<label class="${cls}"><span>${label}</span><select class="select" name="${k}"><option value="">-</option>${meta.provinces.map((x) => `<option value="${x.code}" ${x.code === v ? 'selected' : ''}>${x.name_th}</option>`).join('')}</select></label>`;
  if (type === 'kor') return `<label class="${cls}"><span>${label}</span><select class="select" name="${k}"><option value="">ไม่ระบุ</option><option value="true" ${v === true ? 'selected' : ''}>ใช่</option><option value="false" ${v === false ? 'selected' : ''}>ไม่ต้อง</option></select></label>`;
  const val = type === 'list' ? (v || []).join(', ') : v ?? '';
  return `<label class="${cls}"><span>${label}</span><input class="input" type="${type === 'list' ? 'text' : type}" name="${k}" value="${esc(String(val).slice(0, type === 'date' ? 10 : 2000))}"></label>`;
}

function collect(form) {
  const out = {};
  for (const [k, , type = 'text'] of FIELDS) {
    const raw = form.elements[k].value.trim();
    if (type === 'lines') out[k] = raw.split('\n').map((s) => s.trim()).filter(Boolean);
    else if (type === 'list') out[k] = raw.split(',').map((s) => s.trim()).filter(Boolean);
    else if (type === 'number') out[k] = raw === '' ? null : Number(raw);
    else if (type === 'kor') out[k] = raw === '' ? null : raw === 'true';
    else out[k] = raw || null;
  }
  return out;
}

async function openEditor(id) {
  const p = await api(`/admin/postings/${id}`);
  editForm.innerHTML = `<div style="display:flex;justify-content:space-between;gap:8px;align-items:start">
      <h2 style="margin:0">ตรวจประกาศ #${p.id}</h2><button class="btn btn--ghost btn--sm btn--icon" value="cancel" aria-label="ปิด">✕</button></div>
    <p class="small"><a href="${esc(p.source_url)}" target="_blank" rel="noopener">ต้นฉบับ ↗</a>${p.pdf_url ? ` · <a href="${esc(p.pdf_url)}" target="_blank" rel="noopener">PDF ↗</a>` : ''}
      ${p.error ? `<br><span style="color:var(--warn)">⚠ ${esc(p.error)}</span>` : ''}</p>
    <div class="form-grid">${FIELDS.map((f) => fieldHtml(f, p)).join('')}</div>
    <details><summary class="small muted">ข้อความต้นฉบับที่ AI อ่าน</summary><pre class="raw">${esc(p.raw_text || '(ไม่มี)')}</pre></details>
    <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;margin-top:16px">
      <button type="button" class="btn btn--danger btn--sm" data-act="rejected">ปฏิเสธ</button>
      <button type="button" class="btn btn--ghost btn--sm" data-act="save">บันทึก</button>
      <button type="button" class="btn btn--primary btn--sm" data-act="published">บันทึกและเผยแพร่</button>
    </div>`;
  modal.showModal();
  $$('[data-act]', editForm).forEach((b) => b.addEventListener('click', async () => {
    const act = b.dataset.act;
    try {
      const payload = act === 'rejected' ? { status: 'rejected' } : { fields: collect(editForm), ...(act === 'published' ? { status: 'published' } : {}) };
      await api(`/admin/postings/${id}`, { method: 'PUT', body: payload });
      toast(act === 'published' ? 'เผยแพร่แล้ว ✅' : act === 'rejected' ? 'ปฏิเสธแล้ว' : 'บันทึกแล้ว');
      modal.close();
      render();
    } catch (e) { toast(e.issues?.length ? `${e.message}: ${e.issues.map((i) => i.path).join(', ')}` : e.message, 'error'); }
  }));
}

async function renderSources() {
  const rows = await api('/admin/sources');
  body.innerHTML = `<div class="card">
    <h2>แหล่งข้อมูล</h2>
    <p class="muted small">ระบบจะไปดูหน้ารายการประกาศของแต่ละแหล่งทุกรอบ cron เคารพ robots.txt และหน่วงเวลาระหว่างคำขอ ตั้งค่า CSS selector ได้ใน config (JSON)</p>
    <div class="table-wrap"><table><thead><tr><th>ชื่อ</th><th>ประเภท</th><th>สถานะล่าสุด</th><th></th></tr></thead><tbody>
    ${rows.map((s) => `<tr><td><strong>${esc(s.name)}</strong><br><span class="small muted">${esc(s.url || '')}</span></td><td>${s.type}${s.enabled ? '' : ' (ปิด)'}</td>
      <td class="small">${esc(s.last_status || '-')}</td>
      <td style="white-space:nowrap">${s.type === 'manual' ? '' : `<button class="btn btn--ghost btn--sm" data-run="${s.id}">ดึงตอนนี้</button>
        <button class="btn btn--ghost btn--sm" data-toggle="${s.id}" data-enabled="${s.enabled ? 1 : 0}">${s.enabled ? 'ปิด' : 'เปิด'}</button>
        <button class="btn btn--danger btn--sm" data-del-source="${s.id}">ลบ</button>`}</td></tr>`).join('')}
    </tbody></table></div>
    <h3>เพิ่มแหล่งข้อมูล</h3>
    <form id="source-form" class="form-grid">
      <label class="field"><span>ชื่อ</span><input class="input" name="name" required></label>
      <label class="field"><span>ประเภท</span><select class="select" name="type"><option value="html">หน้าเว็บ (HTML)</option><option value="rss">RSS</option></select></label>
      <label class="field span-2"><span>URL หน้ารายการประกาศ</span><input class="input" name="url" type="url" required></label>
      <label class="field span-2"><span>Config (JSON)</span><textarea class="input" rows="4" name="config">{"itemSelector": "", "linkSelector": "a", "titleSelector": "", "include": "รับสมัคร|สอบ", "maxItems": 30}</textarea></label>
      <div class="span-2"><button class="btn btn--primary">เพิ่มแหล่งข้อมูล</button></div>
    </form></div>`;
  $('#source-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      const config = JSON.parse(f.config.value || '{}');
      for (const k of Object.keys(config)) if (config[k] === '') delete config[k];
      await api('/admin/sources', { method: 'POST', body: { name: f.name.value, type: f.type.value, url: f.url.value, config } });
      toast('เพิ่มแล้ว');
      renderSources();
    } catch (ex) { toast(ex instanceof SyntaxError ? 'Config ไม่ใช่ JSON ที่ถูกต้อง' : ex.message, 'error'); }
  });
}

async function renderSystem() {
  const o = await loadOverview();
  body.innerHTML = `<div class="dash-grid">
    <section class="card"><h2>การใช้ AI วันนี้</h2>
      <p>${Number(o.usage_today?.calls || 0)} ครั้ง · ${Number(o.usage_today?.tokens || 0).toLocaleString('th-TH')} tokens · ผิดพลาด ${Number(o.usage_today?.errors || 0)}</p>
      <div class="bar-list">${o.usage_by_purpose.map((u) => `<div class="bar-list__row"><span>${esc(u.purpose)}</span><strong>${Number(u.tokens || 0).toLocaleString('th-TH')}</strong></div>`).join('') || '<p class="muted">ยังไม่มีการใช้งาน</p>'}</div>
    </section>
    <section class="card"><h2>Cron ล่าสุด</h2>
      <div class="table-wrap"><table><tbody>${o.cron_runs.map((r) => `<tr><td>${esc(r.job)}</td><td><span class="chip chip--${r.status === 'ok' ? 'ok' : r.status === 'error' ? 'danger' : 'muted'}">${r.status}</span></td><td class="small muted">${esc(String(r.started_at))}</td></tr>`).join('') || '<tr><td class="muted">ยังไม่เคยรัน</td></tr>'}</tbody></table></div>
    </section></div>`;
}

async function render() {
  $$('[data-tab]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tab === tab)));
  body.innerHTML = '<div class="skel"></div>';
  try {
    if (tab === 'sources') await renderSources();
    else if (tab === 'system') await renderSystem();
    else { await renderPostings(tab); loadOverview(); }
  } catch (e) { body.innerHTML = `<div class="card">${esc(e.message)}</div>`; }
}

body.addEventListener('click', async (e) => {
  const t = e.target.closest('button');
  if (!t) return;
  try {
    if (t.dataset.edit) await openEditor(t.dataset.edit);
    if (t.dataset.reprocess) {
      t.disabled = true; t.textContent = '…';
      const r = await api(`/admin/postings/${t.dataset.reprocess}/reprocess`, { method: 'POST', body: { refetch: true } });
      toast(`AI อ่านใหม่แล้ว: ${r.status}`); render();
    }
    if (t.dataset.run) { t.disabled = true; const r = await api(`/admin/sources/${t.dataset.run}/run`, { method: 'POST' }); toast(`พบ ${r.found} ประกาศ ใหม่ ${r.created}`); renderSources(); }
    if (t.dataset.toggle) { await api(`/admin/sources/${t.dataset.toggle}`, { method: 'PUT', body: { enabled: t.dataset.enabled !== '1' } }); renderSources(); }
    if (t.dataset.delSource && confirm('ลบแหล่งข้อมูลนี้?')) { await api(`/admin/sources/${t.dataset.delSource}`, { method: 'DELETE' }); renderSources(); }
  } catch (ex) { toast(ex.message, 'error'); t.disabled = false; }
});

$$('[data-tab]').forEach((b) => b.addEventListener('click', () => { tab = b.dataset.tab; render(); }));

$('#add-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('#add-btn');
  btn.disabled = true;
  const label = btn.innerHTML;
  btn.textContent = 'AI กำลังอ่านประกาศ…';
  try {
    const r = await api('/admin/postings', { method: 'POST', body: { url: e.target.url.value } });
    toast(r.created ? `เพิ่มแล้ว: ${r.status}${r.error ? ` (${r.error})` : ''}` : 'มีประกาศนี้อยู่แล้ว');
    e.target.reset();
    tab = r.status === 'published' ? 'published' : r.status;
    render();
  } catch (ex) { toast(ex.message, 'error'); }
  btn.disabled = false;
  btn.innerHTML = label;
});

render();
