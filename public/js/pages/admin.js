import { $, $$, api, esc, getMe, getMeta, thDate, toast } from '../lib.js';
import { renderLineInbox } from './admin-line.js';
import { renderNewsAdmin } from './admin-news.js';
import { MENU, POSTING_STATUSES, POSTING_STATUS_LABEL } from './admin-menu.js';
import { mountShell, setBadges, startBadgePolling } from './admin-shell.js';

const me = await getMe();
if (!me) {
  // Admins sign in on the normal login page and come straight back here.
  location.replace(`/auth.html?next=${encodeURIComponent('/admin.html')}`);
  await new Promise(() => {});
}
if (me.role !== 'admin') {
  $('#main').innerHTML = `<div class="empty card" style="margin-top:24px;text-align:center">
    <div class="empty__art">🔒</div>
    <h2 style="text-align:center">สำหรับผู้ดูแลระบบเท่านั้น</h2>
    <p class="muted">คุณเข้าสู่ระบบด้วย <b>${esc(me.email || me.display_name || '')}</b> ซึ่งยังไม่มีสิทธิ์ผู้ดูแลระบบ</p>
    <p class="small muted" style="max-width:34em;margin:0 auto 16px">ถ้าคุณเป็นผู้ดูแลระบบ ให้ใส่อีเมลนี้ใน <code>ADMIN_EMAILS</code> ของไฟล์ .env แล้วรีสตาร์ตแอป จากนั้นออกจากระบบแล้วเข้าใหม่ (ถ้าตั้ง SMTP ไว้ ต้องยืนยันอีเมลก่อน)</p>
    <a class="btn btn--primary" href="/">กลับหน้าแรก</a>
  </div>`;
  await new Promise(() => {});
}
const meta = await getMeta();
const body = $('#tab-body');
const modal = $('#edit-modal');
const editForm = $('#edit-form');
// หน้าที่เปิดอยู่ ({ id, sub }) ตั้งโดย router ใน admin-shell.js จาก location.hash (เช่น #questions, #postings/error)
let route = { id: 'home', sub: null };
// ทุกหน้าที่รอข้อมูลก่อนวาด ต้องเช็ค route อีกครั้งหลัง await: ผู้ดูแลอาจกดเมนูอื่นไปแล้ว (test/e2e/admin.e2e.js)

const STATUS_CHIP = { needs_review: 'warn', pending: 'info', error: 'danger', published: 'ok', rejected: 'muted' };

// หน้าแชต LINE อัปเดตตัวเลขแชตของตัวเองเป็นระยะ: ใส่เข้าไปในชุดตัวเลขเดียวกับเมนู ให้ตรงกันเสมอ
function lineBadge(counts) {
  if (!counts || !overview) return;
  overview.todo = { ...overview.todo, line_unread: Number(counts.unread || 0), line_handoff: Number(counts.handoff || 0) };
  setBadges(overview.todo, overview.harvest_last);
}

// การ์ด "งานที่ต้องทำ" บนหน้าแรก: ตัวเลขจาก /admin/overview → todo (นิยามใน docs/changes/admin-dashboard-redesign/spec.md)
// tone: danger = มีคนรอหรือมีข้อผิดพลาด, warn = รอดำเนินการ
const TODO_CARDS = [
  { key: 'postings_review', label: 'ประกาศรอตรวจ', icon: '🕵️', href: '#postings/needs_review', tone: 'warn' },
  { key: 'postings_error', label: 'ประกาศที่ AI อ่านไม่สำเร็จ', icon: '⚠️', href: '#postings/error', tone: 'danger' },
  { key: 'line_handoff', label: 'แชต LINE รอเจ้าหน้าที่', icon: '🙋', href: '#line', tone: 'danger' },
  { key: 'line_unread', label: 'แชต LINE ยังไม่อ่าน', icon: '💬', href: '#line', tone: 'warn' },
  { key: 'payments_failed', label: 'สลิปตรวจไม่ผ่าน', icon: '🧾', href: '#payments', tone: 'warn', hint: 'ผู้ใช้อาจโอนแล้ว ตรวจและเปิด Pro ให้เอง' },
  { key: 'stories_pending', label: 'เรื่องเล่ารอตรวจ', icon: '📝', href: '#community', tone: 'warn' },
  { key: 'stories_verify', label: 'หลักฐานสอบติดรอตรวจ', icon: '🏅', href: '#community', tone: 'warn' },
  { key: 'comments_pending', label: 'คอมเมนต์รอตรวจ', icon: '🗨️', href: '#community', tone: 'warn' },
  { key: 'reports_open', label: 'รายงานจากผู้ใช้', icon: '🚩', href: '#community', tone: 'danger' },
  { key: 'questions_review', label: 'ข้อสอบรอตรวจ', icon: '📚', href: '#questions', tone: 'warn' },
];

let overview = null; // ผลล่าสุดของ /admin/overview
async function loadOverview() {
  overview = await api('/admin/overview');
  setBadges(overview.todo, overview.harvest_last);
  return overview;
}

async function renderPostings(status) {
  const rows = await api('/admin/postings', { query: { status } });
  if (route.id !== 'postings' || route.sub !== status) return; // เปลี่ยนเมนูหรือสถานะไปแล้ว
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
  if (route.id !== 'sources') return; // เปิดเมนูอื่นไปแล้วระหว่างรอ: ไม่เขียนทับหน้านั้น
  body.innerHTML = `<div class="card">
    <h2>แหล่งข้อมูล</h2>
    <p class="muted small">ระบบจะไปดูแต่ละแหล่งทุกรอบ cron และเมื่อกด 🚀 เริ่มดึงประกาศ เคารพ robots.txt และหน่วงเวลาระหว่างคำขอ แบบ "auto" ให้ MiniMax หาประกาศเองจากหน้าเว็บหน่วยงาน</p>
    <div class="table-wrap"><table><thead><tr><th>ชื่อ</th><th>ประเภท</th><th>สถานะล่าสุด</th><th></th></tr></thead><tbody>
    ${rows.map((s) => `<tr><td><strong>${esc(s.name)}</strong><br><span class="small muted">${esc(s.url || '')}</span></td><td>${s.type}${s.enabled ? '' : ' (ปิด)'}${s.province_code === '11' ? '<br><span class="chip chip--info">📍 สมุทรปราการ</span>' : ''}</td>
      <td class="small">${esc(s.last_status || '-')}</td>
      <td style="white-space:nowrap">${s.type === 'manual' ? '' : `<button class="btn btn--ghost btn--sm" data-run="${s.id}">ดึงตอนนี้</button>
        <button class="btn btn--ghost btn--sm" data-toggle="${s.id}" data-enabled="${s.enabled ? 1 : 0}">${s.enabled ? 'ปิด' : 'เปิด'}</button>
        <button class="btn btn--danger btn--sm" data-del-source="${s.id}">ลบ</button>`}</td></tr>`).join('')}
    </tbody></table></div>
    <h3>เพิ่มแหล่งข้อมูล</h3>
    <form id="source-form" class="form-grid">
      <label class="field"><span>ชื่อ</span><input class="input" name="name" required></label>
      <label class="field"><span>ประเภท</span><select class="select" name="type"><option value="auto">อัตโนมัติด้วย AI (แนะนำ: ใส่แค่ URL เว็บหน่วยงาน)</option><option value="html">หน้าเว็บ (HTML + CSS selector)</option><option value="rss">RSS</option></select></label>
      <label class="field span-2"><span>URL เว็บไซต์หน่วยงาน หรือหน้ารายการประกาศ</span><input class="input" name="url" type="url" required></label>
      <label class="field span-2"><span>Config (JSON) ใช้เฉพาะแบบ HTML/RSS</span><textarea class="input" rows="4" name="config">{"itemSelector": "", "linkSelector": "a", "titleSelector": "", "include": "รับสมัคร|สอบ", "maxItems": 30}</textarea></label>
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
  if (route.id !== 'system') return; // เปิดเมนูอื่นไปแล้วระหว่างรอ: ไม่เขียนทับหน้านั้น
  body.innerHTML = `<div class="dash-grid">
    <section class="card"><h2>การใช้ AI วันนี้</h2>
      <p>${Number(o.usage_today?.calls || 0)} ครั้ง · ${Number(o.usage_today?.tokens || 0).toLocaleString('th-TH')} tokens · ผิดพลาด ${Number(o.usage_today?.errors || 0)}</p>
      <div class="bar-list">${o.usage_by_purpose.map((u) => `<div class="bar-list__row"><span>${esc(u.purpose)}</span><strong>${Number(u.tokens || 0).toLocaleString('th-TH')}</strong></div>`).join('') || '<p class="muted">ยังไม่มีการใช้งาน</p>'}</div>
    </section>
    <section class="card"><h2>Cron ล่าสุด</h2>
      <div class="table-wrap"><table><tbody>${o.cron_runs.map((r) => `<tr><td>${esc(r.job)}</td><td><span class="chip chip--${r.status === 'ok' ? 'ok' : r.status === 'error' ? 'danger' : 'muted'}">${r.status}</span></td><td class="small muted">${esc(String(r.started_at))}</td></tr>`).join('') || '<tr><td class="muted">ยังไม่เคยรัน</td></tr>'}</tbody></table></div>
    </section></div>`;
}

// ---------------- question bank ----------------
let qStatus = 'needs_review';
let categories = [];
const KEYS = ['ก', 'ข', 'ค', 'ง'];

async function renderQuestions() {
  if (!categories.length) categories = (await api('/exam/categories')).categories;
  const catOptions = categories.map((c) => `<option value="${c.id}">${esc(c.name_th)} (${c.question_count})</option>`).join('');
  const data = await api('/admin/questions', { query: { status: qStatus } });
  if (route.id !== 'questions') return; // เปิดเมนูอื่นไปแล้วระหว่างรอ: ไม่เขียนทับหน้านั้น
  const c = data.counts;
  body.innerHTML = `
    <section class="card harvest" id="qbank">
      <div class="harvest__head">
        <div>
          <h2>🧠 สร้างคลังข้อสอบทุกหมวดด้วย AI</h2>
          <p class="muted small">กดครั้งเดียว MiniMax จะแต่งข้อสอบให้ทุกหมวดจนครบตามจำนวนที่เลือก (ง่าย/กลาง/ยากคละกัน) แล้วให้ AI อีกรอบแก้โจทย์โดยไม่เห็นเฉลย ข้อที่ตอบตรงกันเปิดใช้ทันที ข้อที่ไม่ตรงไปอยู่ "รอตรวจ"</p>
        </div>
        <div class="qbank__controls">
          <label class="small">จำนวนข้อต่อหมวด <select class="select" id="qbank-target"><option>10</option><option selected>20</option><option>40</option></select></label>
          <label class="check small"><input type="checkbox" id="qbank-auto" checked><span>เปิดใช้ข้อที่ AI ตรวจผ่านทันที</span></label>
          <button class="btn btn--primary btn--lg" id="qbank-btn">✦ สร้างคลังข้อสอบ</button>
        </div>
      </div>
      <div id="qbank-status"></div>
    </section>
    <div class="dash-grid">
      <section class="card">
        <h2><span class="ai-badge">✦</span> สร้างข้อสอบด้วย AI (ทีละหมวด)</h2>
        <p class="small muted">AI แต่งข้อสอบใหม่ แล้วให้ AI อีกรอบแก้โจทย์โดยไม่เห็นเฉลยเพื่อตรวจคำตอบ ทุกข้อต้องผ่านการอนุมัติจากผู้ดูแลก่อนเผยแพร่</p>
        <form id="gen-form" class="form-grid">
          <label class="field span-2"><span>หมวด</span><select class="select" name="category_id">${catOptions}</select></label>
          <label class="field"><span>ความยาก</span><select class="select" name="difficulty"><option value="1">ง่าย</option><option value="2" selected>ปานกลาง</option><option value="3">ยาก</option></select></label>
          <label class="field"><span>จำนวน</span><select class="select" name="count"><option>3</option><option selected>5</option><option>10</option></select></label>
          <div class="span-2"><button class="btn btn--primary btn--block" id="gen-btn">✦ สร้างข้อสอบ</button></div>
        </form>
      </section>
      <section class="card" id="q-add">
        <h2>เพิ่ม/นำเข้าข้อสอบเอง</h2>
        <p class="small muted">วาง JSON: <code>[{"stem","choices":[4 ข้อ],"answer_index":0-3,"explanation","difficulty":1-3}]</code> ข้อสอบจากแหล่งสาธารณะต้องระบุแหล่งที่มาและสิทธิ์</p>
        <p class="small muted">📅 <b>ข้อสอบตามปี</b>: ใส่ปีและรอบด้านล่าง แต่ละข้อใส่ <code>"category":"number-series"</code> และ <code>"exam_order":1</code> ได้ ต้องระบุแหล่งที่มาและสิทธิ์การใช้งานทุกครั้ง ผู้เรียนจะเลือกทำทั้งชุดได้ที่หน้าฝึกสอบเมื่อข้อสอบผ่านการอนุมัติ</p>
        <form id="import-form">
          <label class="field"><span>หมวด</span><select class="select" name="category_id">${catOptions}</select></label>
          <div class="form-grid">
            <label class="field"><span>ที่มา</span><select class="select" name="source_type"><option value="manual">เขียนเอง</option><option value="public">แหล่งสาธารณะ</option></select></label>
            <label class="field"><span>สิทธิ์การใช้</span><input class="input" name="license" placeholder="เช่น ได้รับอนุญาต/สาธารณสมบัติ"></label>
          </div>
          <label class="field"><span>แหล่งที่มา</span><input class="input" name="source_note" placeholder="URL หรือชื่อเอกสาร"></label>
          <div class="form-grid">
            <label class="field"><span>ปีข้อสอบ (พ.ศ.)</span><input class="input" name="exam_year" inputmode="numeric" placeholder="เช่น 2569 (เว้นว่างถ้าไม่ใช่ข้อสอบตามปี)"></label>
            <label class="field"><span>รอบ</span><input class="input" name="exam_round" maxlength="40" placeholder="เช่น Paper & Pencil"></label>
          </div>
          <label class="field"><span>JSON</span><textarea class="input" name="json" rows="4" required></textarea></label>
          <button class="btn btn--ghost btn--block">นำเข้า</button>
        </form>
      </section>
    </div>
    <div class="admin-tabs">
      ${[['needs_review', 'รอตรวจ'], ['approved', 'อนุมัติแล้ว'], ['rejected', 'ปฏิเสธ']].map(([k, l]) => `<button class="chip chip--btn" data-qstatus="${k}" aria-pressed="${k === qStatus}">${l} (${c[k] || 0})</button>`).join('')}
      ${qStatus === 'needs_review' && data.items.some((q) => q.ai_verified) ? '<button class="btn btn--primary btn--sm" id="approve-verified">✓ อนุมัติทุกข้อที่ AI ตรวจผ่าน</button>' : ''}
    </div>
    <div style="display:grid;gap:12px">${data.items.map((q) => `
      <article class="card" data-qid="${q.id}">
        <div class="qcard__meta"><span class="chip">${esc(q.category_name)}</span><span class="chip">${'★'.repeat(q.difficulty)}</span>
          <span class="chip">${q.source_type}</span>
          ${q.ai_verified === true ? '<span class="chip chip--ok">AI ตรวจผ่าน</span>' : q.ai_verified === false ? '<span class="chip chip--danger">AI ตอบไม่ตรง</span>' : ''}</div>
        <p class="qcard__stem" style="font-size:1rem">${esc(q.stem)}</p>
        <ol style="margin:0 0 8px;padding-left:0;list-style:none">${q.choices.map((ch, i) => `<li style="${i === q.answer_index ? 'color:var(--ok);font-weight:700' : ''}">${KEYS[i]}) ${esc(ch)} ${i === q.answer_index ? '✓' : ''}</li>`).join('')}</ol>
        ${q.explanation ? `<p class="small muted" style="white-space:pre-line">💡 ${esc(q.explanation)}</p>` : ''}
        ${q.verify_note ? `<p class="small" style="color:${q.ai_verified ? 'var(--ok)' : 'var(--warn)'}">🔎 ${esc(q.verify_note)}</p>` : ''}
        ${q.source_note ? `<p class="small muted">ที่มา: ${esc(q.source_note)}${q.license ? ` · ${esc(q.license)}` : ''}</p>` : ''}
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          ${q.status !== 'approved' ? `<button class="btn btn--primary btn--sm" data-qset="approved">อนุมัติ</button>` : ''}
          ${q.status !== 'rejected' ? `<button class="btn btn--danger btn--sm" data-qset="rejected">ปฏิเสธ</button>` : ''}
          <button class="btn btn--ghost btn--sm" data-qedit>แก้ไข</button>
          <button class="btn btn--ghost btn--sm" data-qverify>🔎 ให้ AI ตรวจอีกครั้ง</button>
        </div>
      </article>`).join('') || '<div class="empty card"><p class="muted">ไม่มีรายการ</p></div>'}</div>`;

  $$('[data-qstatus]').forEach((b) => b.addEventListener('click', () => { qStatus = b.dataset.qstatus; renderQuestions(); }));
  $('#approve-verified')?.addEventListener('click', async () => {
    const ids = data.items.filter((q) => q.ai_verified).map((q) => q.id);
    if (!confirm(`อนุมัติ ${ids.length} ข้อที่ AI ตรวจผ่าน? (แนะนำให้อ่านทวนก่อน)`)) return;
    await api('/admin/questions/bulk', { method: 'POST', body: { ids, status: 'approved' } });
    toast(`อนุมัติ ${ids.length} ข้อแล้ว`);
    renderQuestions();
  });
  bindQbank();
  $('#gen-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const btn = $('#gen-btn');
    btn.disabled = true;
    btn.textContent = 'AI กำลังแต่งและตรวจข้อสอบ… (อาจใช้ 1-2 นาที)';
    try {
      const r = await api('/admin/questions/generate', { method: 'POST', body: { category_id: Number(f.category_id.value), difficulty: Number(f.difficulty.value), count: Number(f.count.value) } });
      toast(`สร้าง ${r.created} ข้อ (AI ตรวจผ่าน ${r.verified}) ซ้ำ ${r.duplicates} ไม่สมบูรณ์ ${r.invalid}`);
      qStatus = 'needs_review';
      renderQuestions();
    } catch (ex) { toast(ex.message, 'error'); btn.disabled = false; btn.textContent = '✦ สร้างข้อสอบ'; }
  });
  $('#import-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    let list;
    try { list = JSON.parse(f.json.value); if (!Array.isArray(list)) list = [list]; } catch { toast('JSON ไม่ถูกต้อง', 'error'); return; }
    try {
      const r = await api('/admin/questions', { method: 'POST', body: { category_id: Number(f.category_id.value), source_type: f.source_type.value, source_note: f.source_note.value || undefined, license: f.license.value || undefined, exam_year: f.exam_year.value ? Number(f.exam_year.value) : undefined, exam_round: f.exam_round.value.trim() || undefined, questions: list } });
      toast(`นำเข้า ${r.created} ข้อ ซ้ำ ${r.duplicates}${r.invalid.length ? ` ผิดรูปแบบ ${r.invalid.length}` : ''}`);
      renderQuestions();
    } catch (ex) { toast(ex.message, 'error'); }
  });
}

body.addEventListener('click', async (e) => {
  const card = e.target.closest('[data-qid]');
  const btn = e.target.closest('button');
  if (!card || !btn) return;
  const qid = card.dataset.qid;
  try {
    if (btn.dataset.qset) { await api(`/admin/questions/${qid}`, { method: 'PUT', body: { status: btn.dataset.qset } }); toast('บันทึกแล้ว'); renderQuestions(); }
    if (btn.hasAttribute('data-qverify')) { btn.disabled = true; btn.textContent = 'กำลังตรวจ…'; const v = await api(`/admin/questions/${qid}/verify`, { method: 'POST' }); toast(v.note); renderQuestions(); }
    if (btn.hasAttribute('data-qedit')) {
      const items = (await api('/admin/questions', { query: { status: qStatus } })).items;
      const q = items.find((x) => String(x.id) === qid);
      editForm.innerHTML = `<div style="display:flex;justify-content:space-between"><h2 style="margin:0">แก้ไขข้อสอบ #${q.id}</h2><button class="btn btn--ghost btn--sm btn--icon" value="cancel" aria-label="ปิด">✕</button></div>
        <label class="field"><span>โจทย์</span><textarea class="input" rows="4" name="stem">${esc(q.stem)}</textarea></label>
        ${q.choices.map((ch, i) => `<label class="field"><span>ตัวเลือก ${KEYS[i]}</span><input class="input" name="c${i}" value="${esc(ch)}"></label>`).join('')}
        <div class="form-grid"><label class="field"><span>คำตอบที่ถูก</span><select class="select" name="answer">${KEYS.map((k, i) => `<option value="${i}" ${i === q.answer_index ? 'selected' : ''}>${k}</option>`).join('')}</select></label>
        <label class="field"><span>ความยาก</span><select class="select" name="difficulty">${[1, 2, 3].map((d) => `<option ${d === q.difficulty ? 'selected' : ''}>${d}</option>`).join('')}</select></label></div>
        <label class="field"><span>เฉลย</span><textarea class="input" rows="4" name="explanation">${esc(q.explanation || '')}</textarea></label>
        <div style="display:flex;gap:8px;justify-content:flex-end"><button type="button" class="btn btn--ghost btn--sm" data-save="needs_review">บันทึก</button><button type="button" class="btn btn--primary btn--sm" data-save="approved">บันทึกและอนุมัติ</button></div>`;
      modal.showModal();
      $$('[data-save]', editForm).forEach((s) => s.addEventListener('click', async () => {
        const f = editForm;
        try {
          await api(`/admin/questions/${qid}`, { method: 'PUT', body: { status: s.dataset.save, question: { stem: f.stem.value, choices: [0, 1, 2, 3].map((i) => f[`c${i}`].value), answer_index: Number(f.answer.value), difficulty: Number(f.difficulty.value), explanation: f.explanation.value } } });
          modal.close(); toast('บันทึกแล้ว'); renderQuestions();
        } catch (ex) { toast(ex.message, 'error'); }
      }));
    }
  } catch (ex) { toast(ex.message, 'error'); btn.disabled = false; }
});

// ---------------- legal knowledge base ----------------
async function renderLegal() {
  const rows = await api('/admin/legal');
  if (route.id !== 'legal') return; // เปิดเมนูอื่นไปแล้วระหว่างรอ: ไม่เขียนทับหน้านั้น
  const card = (r) => `<article class="card" data-legal="${r.id}">
    <div class="chips"><span class="chip chip--${r.status === 'approved' ? 'ok' : 'warn'}">${r.status === 'approved' ? '✓ ตรวจแล้ว' : 'ร่าง รอตรวจ'}</span><span class="chip">${esc(r.law_name)}${r.section ? ` ${esc(r.section)}` : ''}</span></div>
    <h3>${esc(r.title)}</h3><p style="white-space:pre-line">${esc(r.content)}</p>
    <p class="small muted">คำสำคัญ: ${esc(r.keywords || '-')}${r.source_url ? ` · <a href="${esc(r.source_url)}" target="_blank" rel="noopener">ที่มา ↗</a>` : ''}</p>
    <div style="display:flex;gap:6px;flex-wrap:wrap">${r.status !== 'approved' ? '<button class="btn btn--primary btn--sm" data-lapprove>✓ อนุมัติ (ตรวจกับตัวบทแล้ว)</button>' : ''}
      <button class="btn btn--ghost btn--sm" data-ledit>แก้ไข</button><button class="btn btn--danger btn--sm" data-ldel>ลบ</button></div></article>`;
  body.innerHTML = `<div class="status-banner glass">📚 ครูติว AI และตัวสร้างข้อสอบจะอ้างเลขมาตราได้เฉพาะจากรายการที่ <strong>อนุมัติแล้ว</strong> ตรวจทุกรายการกับตัวบทจริงก่อนอนุมัติ (เช่น จากราชกิจจานุเบกษา หรือ krisdika.go.th)</div>
    <div class="dash-grid">
      <form class="card" id="legal-form"><h2>เพิ่มรายการเอง</h2>
        <div class="form-grid"><label class="field"><span>ชื่อกฎหมาย</span><input class="input" name="law_name" required></label><label class="field"><span>มาตรา</span><input class="input" name="section" placeholder="เช่น มาตรา 5"></label></div>
        <label class="field"><span>หัวข้อ</span><input class="input" name="title" required></label>
        <label class="field"><span>ใจความ</span><textarea class="input" name="content" rows="4" required></textarea></label>
        <label class="field"><span>คำสำคัญ (คั่นด้วย ,)</span><input class="input" name="keywords" placeholder="ละเมิด, เจ้าหน้าที่, ความรับผิด"></label>
        <label class="field"><span>ลิงก์ที่มา</span><input class="input" name="source_url" type="url"></label>
        <button class="btn btn--primary btn--sm">บันทึกเป็นร่าง</button></form>
      <form class="card" id="legal-draft"><h2><span class="ai-badge">✦</span> ให้ AI ช่วยร่างจากตัวบท</h2>
        <p class="small muted">วางตัวบทกฎหมาย AI จะสรุปเป็นรายการให้ (บันทึกเป็นร่าง ต้องตรวจก่อนอนุมัติ)</p>
        <label class="field"><span>ชื่อกฎหมาย</span><input class="input" name="law_name" required></label>
        <label class="field"><span>ตัวบท</span><textarea class="input" name="text" rows="7" required></textarea></label>
        <label class="field"><span>ลิงก์ที่มา</span><input class="input" name="source_url" type="url"></label>
        <button class="btn btn--primary btn--sm" id="legal-draft-btn">✦ ร่างด้วย AI</button></form>
    </div>
    <div style="display:grid;gap:12px;margin-top:16px">${rows.map(card).join('') || '<div class="empty card"><p class="muted">ยังไม่มีรายการ</p></div>'}</div>`;
  const formBody = (f) => Object.fromEntries([...new FormData(f)].map(([k, v]) => [k, String(v).trim() || null]));
  $('#legal-form').addEventListener('submit', async (e) => { e.preventDefault(); try { await api('/admin/legal', { method: 'POST', body: formBody(e.target) }); toast('บันทึกร่างแล้ว'); renderLegal(); } catch (ex) { toast(ex.message, 'error'); } });
  $('#legal-draft').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('#legal-draft-btn');
    btn.disabled = true; btn.textContent = 'AI กำลังสรุป…';
    try { await api('/admin/legal/draft', { method: 'POST', body: formBody(e.target) }); toast('ได้ร่างแล้ว ตรวจและอนุมัติด้านล่าง'); renderLegal(); }
    catch (ex) { toast(ex.message, 'error'); btn.disabled = false; btn.textContent = '✦ ร่างด้วย AI'; }
  });
  body.querySelectorAll('[data-legal]').forEach((el) => {
    const id = el.dataset.legal;
    const r = rows.find((x) => String(x.id) === id);
    el.querySelector('[data-lapprove]')?.addEventListener('click', async () => { await api(`/admin/legal/${id}`, { method: 'PUT', body: { status: 'approved' } }); renderLegal(); });
    el.querySelector('[data-ldel]').addEventListener('click', async () => { if (confirm('ลบรายการนี้?')) { await api(`/admin/legal/${id}`, { method: 'DELETE' }); renderLegal(); } });
    el.querySelector('[data-ledit]').addEventListener('click', () => {
      editForm.innerHTML = `<div style="display:flex;justify-content:space-between"><h2 style="margin:0">แก้ไขรายการ</h2><button class="btn btn--ghost btn--sm btn--icon" value="cancel" aria-label="ปิด">✕</button></div>
        ${['law_name', 'section', 'title', 'keywords', 'source_url'].map((k) => `<label class="field"><span>${k}</span><input class="input" name="${k}" value="${esc(r[k] || '')}"></label>`).join('')}
        <label class="field"><span>content</span><textarea class="input" name="content" rows="6">${esc(r.content)}</textarea></label>
        <p class="small muted">แก้ไขแล้วสถานะจะกลับเป็น "ร่าง" เพื่อให้ตรวจอีกครั้ง</p>
        <button type="button" class="btn btn--primary btn--sm" id="legal-save">บันทึก</button>`;
      modal.showModal();
      $('#legal-save').addEventListener('click', async () => {
        try { await api(`/admin/legal/${id}`, { method: 'PUT', body: formBody(editForm) }); modal.close(); renderLegal(); } catch (ex) { toast(ex.message, 'error'); }
      });
    });
  });
}

// ---------------- service settings (API keys) ----------------
const SOURCE = { db: ['ตั้งจากหน้านี้', 'ok'], env: ['จากไฟล์ .env', 'info'], unset: ['ยังไม่ได้ตั้ง', 'muted'] };
function settingsField(f) {
  const [label, tone] = SOURCE[f.source];
  const input = f.options
    ? `<select class="select" name="${f.key}"><option value="">(ค่าเริ่มต้น)</option>${f.options.map((o) => `<option ${o === f.value ? 'selected' : ''}>${o}</option>`).join('')}</select>`
    : `<input class="input" name="${f.key}" type="${f.secret ? 'password' : f.type === 'number' ? 'text' : 'text'}" inputmode="${f.type === 'number' ? 'numeric' : 'text'}"
        autocomplete="off" spellcheck="false" value="${f.secret ? '' : esc(f.value)}" placeholder="${f.secret ? (f.set ? `ตั้งไว้แล้ว ${f.preview} · พิมพ์เพื่อเปลี่ยน` : 'วางค่าที่นี่') : esc(f.placeholder || '')}">`;
  return `<label class="field"><span style="display:flex;justify-content:space-between;gap:8px">${esc(f.label)} <span class="chip chip--${tone}" style="font-size:.7rem">${label}</span></span>${input}
    ${f.source === 'db' ? `<button type="button" class="small" data-clear="${f.key}" style="justify-self:start;background:none;border:0;color:var(--muted);cursor:pointer;padding:0">↺ ล้างค่าที่ตั้งไว้ ใช้ค่าจาก .env แทน</button>` : ''}</label>`;
}
// Step-by-step LINE setup shown above the LINE settings (URLs use this site's address).
const copyRow = (label, value) => `<div class="copy-row"><span class="small muted">${label}</span><code>${esc(value)}</code><button type="button" class="btn btn--ghost btn--sm" data-copy="${esc(value)}">คัดลอก</button></div>`;
const LINE_HELP = {
  line_oa: () => `<details class="setup-help"><summary>วิธีเชื่อม LINE OA + AI ตอบแชท</summary><ol class="small">
    <li>สร้าง LINE Official Account แล้วเปิด Messaging API ที่ <a href="https://manager.line.biz" target="_blank" rel="noopener">LINE OA Manager</a> → ตั้งค่า → Messaging API</li>
    <li>ที่ <a href="https://developers.line.biz/console/" target="_blank" rel="noopener">LINE Developers Console</a> เลือก channel ของ OA → แท็บ Messaging API → ใส่ Webhook URL ด้านล่าง กด Verify และเปิด Use webhook</li>
    <li>คัดลอก Channel secret (แท็บ Basic settings) และกด Issue Channel access token (แท็บ Messaging API) มาใส่ช่องด้านล่าง</li>
    <li>ใน LINE OA Manager → ตั้งค่าการตอบกลับ: ปิด "ข้อความตอบกลับอัตโนมัติ" และเปิด "Webhook" เพื่อให้น้องติด (MiniMax) ตอบแทน</li>
    <li>กด "ทดสอบการเชื่อมต่อ" แล้วลองแอดเพื่อน OA และพิมพ์ถามได้เลย</li></ol>
    ${copyRow('Webhook URL', `${location.origin}/webhooks/line`)}</details>`,
  line_login: () => `<details class="setup-help"><summary>วิธีเปิด "เข้าสู่ระบบด้วย LINE"</summary><ol class="small">
    <li>ที่ LINE Developers Console สร้าง channel ประเภท LINE Login ใน Provider เดียวกับ OA (เพื่อให้เชื่อมแจ้งเตือนได้อัตโนมัติ)</li>
    <li>แท็บ LINE Login → ใส่ Callback URL ด้านล่าง และขอสิทธิ์ OpenID Connect → Email address permission</li>
    <li>แท็บ Basic settings → Linked LINE Official Account เลือก OA ของคุณ (ผู้ใช้จะถูกชวนแอดเพื่อนตอนเข้าสู่ระบบ)</li>
    <li>คัดลอก Channel ID และ Channel secret มาใส่ช่องด้านล่าง แล้วกด Publish channel ใน LINE Console</li></ol>
    ${copyRow('Callback URL', `${location.origin}/auth/line/callback`)}</details>`,
};

async function renderSettings() {
  const groups = await api('/admin/settings');
  if (route.id !== 'settings') return; // เปิดเมนูอื่นไปแล้วระหว่างรอ: ไม่เขียนทับหน้านั้น
  const tests = new Set(['minimax', 'slip2go', 'email', 'push', 'line_oa', 'line_login']);
  body.innerHTML = `<div class="status-banner glass">🔒 ค่าลับเก็บแบบเข้ารหัสในฐานข้อมูล และจะไม่แสดงกลับมาเต็มๆ ค่าที่ตั้งในหน้านี้ใช้แทนค่าใน .env ทันทีโดยไม่ต้องรีสตาร์ท ทุกการแก้ไขถูกบันทึกในประวัติ (ไม่บันทึกตัวค่า)</div>
    <div class="dash-grid">${groups.map((g) => `<form class="card settings-group" data-group="${g.group}">
      <div class="section__head" style="margin-bottom:8px"><h2 style="margin:0">${g.icon} ${esc(g.title)}</h2>
        ${tests.has(g.group) ? `<button type="button" class="btn btn--ghost btn--sm" data-test="${g.group}">ทดสอบการเชื่อมต่อ</button>` : ''}</div>
      <p class="small" data-result="${g.group}" style="min-height:1.2em;margin:0 0 8px"></p>
      ${LINE_HELP[g.group]?.() || ''}
      ${g.fields.map(settingsField).join('')}
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn btn--primary btn--sm">บันทึก</button>
        ${g.group === 'push' ? '<button type="button" class="btn btn--ghost btn--sm" id="gen-vapid">✨ สร้างคีย์ใหม่</button>' : ''}
      </div></form>`).join('')}</div>`;

  body.querySelectorAll('.settings-group').forEach((form) => {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const changes = {};
      const group = groups.find((x) => x.group === form.dataset.group);
      for (const f of group.fields) {
        const v = form.elements[f.key].value.trim();
        if (f.secret ? v !== '' : v !== (f.value || '')) changes[f.key] = v;
      }
      if (!Object.keys(changes).length) { toast('ไม่มีอะไรเปลี่ยน'); return; }
      try { await api('/admin/settings', { method: 'PUT', body: { changes } }); toast(`บันทึก ${group.title} แล้ว ✅`); renderSettings(); }
      catch (ex) { toast(ex.message, 'error'); }
    });
  });
  body.querySelectorAll('[data-clear]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm('ล้างค่าที่ตั้งไว้ในหน้านี้ แล้วกลับไปใช้ค่าจาก .env?')) return;
    await api('/admin/settings', { method: 'PUT', body: { changes: { [b.dataset.clear]: null } } });
    renderSettings();
  }));
  body.querySelectorAll('[data-test]').forEach((b) => b.addEventListener('click', async () => {
    const out = body.querySelector(`[data-result="${b.dataset.test}"]`);
    b.disabled = true;
    out.textContent = 'กำลังทดสอบ…';
    out.style.color = 'var(--muted)';
    try {
      const r = await api(`/admin/settings/test/${b.dataset.test}`, { method: 'POST' });
      out.textContent = `${r.ok ? '✅' : '⚠️'} ${r.message}`;
      out.style.color = r.ok ? 'var(--ok)' : 'var(--warn)';
    } catch (ex) { out.textContent = `⚠️ ${ex.message}`; out.style.color = 'var(--warn)'; }
    b.disabled = false;
  }));
  body.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(b.dataset.copy); toast('คัดลอกแล้ว'); } catch { prompt('คัดลอกค่านี้', b.dataset.copy); }
  }));
  $('#gen-vapid')?.addEventListener('click', async () => {
    if (!confirm('สร้างคีย์ Web Push ใหม่? เครื่องที่เคยเปิดแจ้งเตือนไว้จะต้องกดเปิดใหม่')) return;
    await api('/admin/settings/vapid', { method: 'POST' });
    toast('สร้างคีย์ใหม่แล้ว');
    renderSettings();
  });
}

// ---------------- community ----------------
let cTab = 'pending';
async function renderCommunity() {
  const views = [['pending', 'รอตรวจ'], ['verify', 'รอยืนยันหลักฐาน'], ['reports', 'รายงาน'], ['comments', 'คอมเมนต์รอตรวจ'], ['published', 'เผยแพร่แล้ว'], ['rejected', 'ไม่ผ่าน'], ['hidden', 'ซ่อน']];
  let html = '';
  if (cTab === 'reports') {
    const rows = await api('/admin/reports');
    html = rows.length ? rows.map((r) => `<article class="card" data-report="${r.id}"><p class="small muted">${r.target_type === 'story' ? 'เรื่องเล่า' : 'คอมเมนต์'} #${r.target_id} · รายงานโดย ${esc(r.reporter)}</p>
      <p><strong>${esc(r.target?.title || r.target?.body || '(ถูกลบแล้ว)')}</strong></p><p class="small">เหตุผล: ${esc(r.reason)}</p>
      <div style="display:flex;gap:6px"><button class="btn btn--danger btn--sm" data-resolve="hide">ซ่อนเนื้อหา</button><button class="btn btn--ghost btn--sm" data-resolve="dismiss">ไม่มีปัญหา</button>
      ${r.target_type === 'story' ? `<a class="btn btn--ghost btn--sm" href="/story.html?id=${r.target_id}" target="_blank">เปิดดู ↗</a>` : ''}</div></article>`).join('') : '<div class="empty card"><p class="muted">ไม่มีรายงานค้าง</p></div>';
  } else if (cTab === 'comments') {
    const rows = await api('/admin/comments');
    html = rows.length ? rows.map((c) => `<article class="card" data-comment="${c.id}"><p class="small muted">${esc(c.display_name)} · เรื่อง #${c.story_id}</p><p>${esc(c.body)}</p>
      <div style="display:flex;gap:6px"><button class="btn btn--primary btn--sm" data-cstatus="published">อนุมัติ</button><button class="btn btn--danger btn--sm" data-cstatus="hidden">ซ่อน</button></div></article>`).join('') : '<div class="empty card"><p class="muted">ไม่มีคอมเมนต์รอตรวจ</p></div>';
  } else {
    const d = await api('/admin/stories', { query: { status: cTab } });
    html = d.items.length ? d.items.map((s) => `<article class="card" data-story="${s.id}">
      <div class="chips"><span class="chip">${esc(s.status)}</span>${s.verification !== 'none' ? `<span class="chip chip--info">หลักฐาน: ${esc(s.verification)}</span>` : ''}${s.ai_flags.map((f) => `<span class="chip chip--danger">${esc(f)}</span>`).join('')}</div>
      <h3>${esc(s.title)}</h3><p class="small muted">${esc(s.author)} (${esc(s.email)}) · ${esc(s.position)} · ${esc(s.agency)}</p>
      ${s.moderation_note ? `<p class="small" style="color:var(--warn)">🤖 ${esc(s.moderation_note)}</p>` : ''}
      <details><summary class="small">อ่านเนื้อหา</summary><p style="white-space:pre-line">${esc(s.body)}</p>${s.tips.length ? `<ul class="bullets small">${s.tips.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
        <div class="photo-pick">${s.images.map((i) => `<div class="slot"><img src="${i.url}" alt=""></div>`).join('')}</div></details>
      ${s.has_proof && cTab === 'verify' ? `<details style="margin-top:8px"><summary class="small">ดูหลักฐาน (ลบอัตโนมัติหลังตัดสิน)</summary><img src="/api/admin/stories/${s.id}/proof" alt="หลักฐาน" style="max-height:420px;border-radius:12px;margin-top:8px"></details>` : ''}
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px">
        ${cTab === 'verify' ? '<button class="btn btn--primary btn--sm" data-verify="true">✓ ยืนยันสอบติด</button><button class="btn btn--danger btn--sm" data-verify="false">หลักฐานไม่ผ่าน</button>' : ''}
        ${s.status !== 'published' ? '<button class="btn btn--primary btn--sm" data-sstatus="published">เผยแพร่</button>' : ''}
        ${s.status !== 'rejected' ? '<button class="btn btn--danger btn--sm" data-sstatus="rejected">ไม่ผ่าน</button>' : ''}
        ${s.status === 'published' ? '<button class="btn btn--ghost btn--sm" data-sstatus="hidden">ซ่อน</button>' : ''}
      </div></article>`).join('') : '<div class="empty card"><p class="muted">ไม่มีรายการ</p></div>';
  }
  if (route.id !== 'community') return; // เปิดเมนูอื่นไปแล้วระหว่างรอ: ไม่เขียนทับหน้านั้น
  body.innerHTML = `<div class="admin-tabs">${views.map(([k, l]) => `<button class="chip chip--btn" data-ctab="${k}" aria-pressed="${k === cTab}">${l}</button>`).join('')}</div><div style="display:grid;gap:12px">${html}</div>`;
  $$('[data-ctab]').forEach((b) => b.addEventListener('click', () => { cTab = b.dataset.ctab; renderCommunity(); }));
}

body.addEventListener('click', async (e) => {
  const btn = e.target.closest('button');
  if (!btn || route.id !== 'community') return;
  try {
    const story = btn.closest('[data-story]')?.dataset.story;
    if (btn.dataset.sstatus) {
      const note = btn.dataset.sstatus === 'rejected' ? prompt('เหตุผล (ผู้เขียนจะเห็น)') || undefined : undefined;
      await api(`/admin/stories/${story}`, { method: 'PUT', body: { status: btn.dataset.sstatus, note } });
    }
    if (btn.dataset.verify) await api(`/admin/stories/${story}/verify`, { method: 'POST', body: { verified: btn.dataset.verify === 'true' } });
    if (btn.dataset.resolve) await api(`/admin/reports/${btn.closest('[data-report]').dataset.report}/resolve`, { method: 'POST', body: { action: btn.dataset.resolve } });
    if (btn.dataset.cstatus) await api(`/admin/comments/${btn.closest('[data-comment]').dataset.comment}`, { method: 'PUT', body: { status: btn.dataset.cstatus } });
    if (btn.dataset.sstatus || btn.dataset.verify || btn.dataset.resolve || btn.dataset.cstatus) { toast('บันทึกแล้ว'); renderCommunity(); }
  } catch (ex) { toast(ex.message, 'error'); }
});

// ---------------- payments ----------------
async function renderPayments() {
  const d = await api('/admin/payments');
  if (route.id !== 'payments') return; // เปิดเมนูอื่นไปแล้วระหว่างรอ: ไม่เขียนทับหน้านั้น
  body.innerHTML = `<section class="kpis" style="margin-top:0">
      <div class="kpi glass"><span class="kpi__label">รายได้รวม</span><strong class="kpi__value" style="font-size:1.6rem">฿${d.revenue.toLocaleString('th-TH')}</strong></div>
      <div class="kpi glass"><span class="kpi__label">ชำระสำเร็จ</span><strong class="kpi__value" style="font-size:1.6rem">${d.paid_count}</strong></div>
      <div class="kpi glass"><span class="kpi__label">สมาชิก Pro ตอนนี้</span><strong class="kpi__value" style="font-size:1.6rem">${d.active_subscribers}</strong></div>
    </section>
    <section class="card" style="margin-bottom:16px"><h2>เปิด Pro ให้ผู้ใช้ด้วยตนเอง</h2>
      <p class="small muted">ใช้กรณีลูกค้าโอนจริงแต่ระบบตรวจสลิปไม่ผ่าน ตรวจยอดในบัญชีธนาคารก่อนทุกครั้ง ระบบบันทึกประวัติการให้สิทธิ์</p>
      <form id="grant-form" class="form-grid">
        <label class="field"><span>อีเมลผู้ใช้</span><input class="input" name="email" type="email" required></label>
        <label class="field"><span>แพ็กเกจ</span><select class="select" name="plan"><option value="pro_monthly">Pro รายเดือน</option><option value="pro_quarterly">Pro 3 เดือน</option></select></label>
        <label class="field span-2"><span>หมายเหตุ</span><input class="input" name="note" placeholder="เช่น อ้างอิงรายการโอน"></label>
        <div class="span-2"><button class="btn btn--primary">ให้สิทธิ์ Pro</button></div>
      </form></section>
    <div class="table-wrap"><table><thead><tr><th>ผู้ใช้</th><th>แพ็กเกจ</th><th>ยอด</th><th>สถานะ</th><th>อ้างอิง</th><th>วันที่</th></tr></thead><tbody>
    ${d.items.map((p) => `<tr><td>${esc(p.display_name)}<br><span class="small muted">${esc(p.email)}</span></td><td>${esc(p.plan_label || p.plan)}</td><td>฿${p.amount}</td>
      <td><span class="chip chip--${p.status === 'paid' ? 'ok' : p.status === 'pending' ? 'info' : 'muted'}">${p.status}</span>${p.error ? `<br><span class="small" style="color:var(--warn)">${esc(p.error)}</span>` : ''}</td>
      <td class="small">${esc(p.trans_ref || '')}${p.result_code ? `<br><span class="muted">code ${esc(p.result_code)} · ${p.attempts} ครั้ง</span>` : ''}</td>
      <td class="small muted">${esc(String(p.paid_at || p.created_at))}</td></tr>`).join('') || '<tr><td class="muted" colspan="6">ยังไม่มีรายการ</td></tr>'}
    </tbody></table></div>`;
  $('#grant-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    if (!confirm(`ให้สิทธิ์ ${f.plan.selectedOptions[0].text} แก่ ${f.email.value}?`)) return;
    try { const r = await api('/admin/subscriptions', { method: 'POST', body: { email: f.email.value, plan: f.plan.value, note: f.note.value || undefined } }); toast(`ให้สิทธิ์แล้ว ถึง ${r.expires_at.slice(0, 10)}`); renderPayments(); }
    catch (ex) { toast(ex.message, 'error'); }
  });
}

// หน้าแรก "งานที่ต้องทำ": การ์ดงานค้าง (กดแล้วไปหน้านั้น) + สถานะระบบสั้นๆ
const fmtTime = (t) => (t ? String(t).replace('T', ' ').slice(0, 16) : '');
function harvestText(h) {
  if (!h) return 'ยังไม่เคยดึง';
  if (h.status === 'running') return `⏳ กำลังดึง (เริ่ม ${esc(fmtTime(h.started_at))})`;
  if (h.status === 'error') return `⚠ ล้มเหลว ${esc(fmtTime(h.started_at))}${h.error ? ` · ${esc(h.error)}` : ''}`;
  return `✅ สำเร็จ ${esc(fmtTime(h.finished_at || h.started_at))}`;
}

async function renderHome() {
  const o = await loadOverview();
  if (route.id !== 'home') return; // เปิดเมนูอื่นไปแล้วระหว่างรอ: ไม่เขียนทับหน้านั้น
  const todo = o.todo || {};
  const total = TODO_CARDS.reduce((n, c) => n + Number(todo[c.key] || 0), 0);
  const cards = TODO_CARDS.map((c) => {
    const n = Number(todo[c.key] || 0);
    return `<a class="todo-card todo-card--${c.tone}${n ? '' : ' is-zero'}" data-todo="${c.key}" href="${c.href}" aria-label="${esc(c.label)} ${n} รายการ">
      <span class="todo-card__icon" aria-hidden="true">${c.icon}</span>
      <strong class="todo-card__count">${n.toLocaleString('th-TH')}</strong>
      <span class="todo-card__label">${esc(c.label)}</span>
      <span class="todo-card__hint small">${n ? esc(c.hint || 'ไปจัดการ →') : 'ไม่มีงานค้าง'}</span>
    </a>`;
  }).join('');
  const row = (label, value, href, linkText) => `<li><span class="sys-status__label">${label}</span><span class="sys-status__value">${value}</span><a href="${href}">${linkText}</a></li>`;
  body.innerHTML = `
    ${total ? '' : '<div class="card todo-empty"><strong>วันนี้ไม่มีงานค้าง 🎉</strong><p class="small muted">งานใหม่จะขึ้นที่นี่และเป็นตัวเลขข้างเมนู</p></div>'}
    <section aria-label="งานที่ต้องทำ" class="todo-grid">${cards}</section>
    <section class="card sys-status" aria-label="สถานะระบบ">
      <h2>สถานะระบบ</h2>
      <ul>
        ${row('AI (MiniMax)', o.ai_enabled ? '✅ พร้อม' : '⚠ ยังไม่ตั้งค่า', '#settings', 'ตั้งค่า')}
        ${row('token วันนี้', Number(o.usage_today?.tokens || 0).toLocaleString('th-TH'), '#system', 'ดูการใช้ AI')}
        ${row('ดึงประกาศล่าสุด', harvestText(o.harvest_last), '#harvest', 'ไปที่ดึงประกาศ')}
        ${row('ระบบชำระเงิน', o.billing_enabled ? '✅ เปิดรับชำระแล้ว' : '⚠ ยังไม่ตั้งค่า', '#settings', 'ตั้งค่า')}
      </ul>
    </section>`;
}

const postingChips = (status) => `<div class="admin-substatus" role="group" aria-label="สถานะประกาศ">${POSTING_STATUSES.map((s) => `<button type="button" class="chip chip--btn" data-posting-status="${s}" aria-pressed="${s === status}">${POSTING_STATUS_LABEL[s]}</button>`).join('')}</div>`;

async function render() {
  // การ์ดดึงประกาศ ฟอร์มเพิ่มประกาศ และตัวเลขภาพรวม อยู่เฉพาะหน้าของตัวเอง
  $('#harvest').hidden = route.id !== 'harvest';
  $('#add-pane').hidden = route.id !== 'add';
  body.innerHTML = ['harvest', 'add'].includes(route.id) ? '' : '<div class="skel"></div>';
  try {
    if (route.id === 'home') await renderHome();
    else if (route.id === 'postings') {
      const r = route;
      await renderPostings(r.sub);
      if (route === r) body.insertAdjacentHTML('afterbegin', postingChips(r.sub)); // ยังอยู่หน้าเดิม
      loadOverview().catch(() => {});
    }
    else if (route.id === 'harvest') await pollHarvest();
    else if (route.id === 'add') { /* ฟอร์มอยู่ใน admin.html แล้ว */ }
    else if (route.id === 'sources') await renderSources();
    else if (route.id === 'system') await renderSystem();
    else if (route.id === 'questions') await renderQuestions();
    else if (route.id === 'payments') await renderPayments();
    else if (route.id === 'community') await renderCommunity();
    else if (route.id === 'settings') await renderSettings();
    else if (route.id === 'legal') await renderLegal();
    else if (route.id === 'news') await renderNewsAdmin(body, { isActive: () => route.id === 'news' });
    else if (route.id === 'line') { await renderLineInbox(body, { isActive: () => route.id === 'line', onCounts: lineBadge }); loadOverview().catch(() => {}); }
  } catch (e) { body.innerHTML = `<div class="card">${esc(e.message)}</div>`; }
}

body.addEventListener('click', async (e) => {
  const t = e.target.closest('button');
  if (!t) return;
  if (t.dataset.postingStatus) { location.hash = `#postings/${t.dataset.postingStatus}`; return; }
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
    location.hash = `#postings/${POSTING_STATUSES.includes(r.status) ? r.status : 'needs_review'}`;
  } catch (ex) { toast(ex.message, 'error'); }
  btn.disabled = false;
  btn.innerHTML = label;
});

// ---------------- one-click question bank ----------------
let qbankTimer = 0;
function renderQbank(run) {
  const el = $('#qbank-status');
  const btn = $('#qbank-btn');
  if (!el || !btn) return;
  const running = run?.status === 'running';
  btn.disabled = running;
  btn.innerHTML = running ? '<span class="spin"></span> กำลังสร้าง…' : '✦ สร้างคลังข้อสอบ';
  if (!run) { el.innerHTML = ''; return; }
  const pct = run.to_make ? Math.min(100, Math.round((run.created / run.to_make) * 100)) : 100;
  const stat = (v, k) => `<div class="harvest__stat"><strong>${esc(String(v ?? 0))}</strong><span>${k}</span></div>`;
  el.innerHTML = `
    <div class="harvest__bar"><span style="width:${running ? pct : 100}%"></span></div>
    <div class="harvest__now"><p class="small" style="margin:0"><strong>${running ? 'MiniMax กำลังแต่งและตรวจข้อสอบ' : run.status === 'ok' ? '✅ สร้างคลังข้อสอบเสร็จแล้ว' : '⚠ หยุดก่อนเสร็จ'}</strong> <span class="muted">· ${pct}%</span></p>
      ${running ? '<button type="button" class="btn btn--ghost btn--sm" id="qbank-stop">⏹ หยุด</button>' : ''}</div>
    ${running && run.current?.length ? `<p class="small muted harvest__current"><span class="spin spin--dark"></span> กำลังทำ: ${run.current.map(esc).join(' · ')}</p>` : ''}
    <div class="harvest__stats">${stat(`${run.categories_done}/${run.categories_total}`, 'หมวดที่เสร็จ')}${stat(run.created, 'ข้อที่สร้าง')}${stat(run.approved, '✓ เปิดใช้ทันที')}${stat(run.review, 'รอตรวจ')}${run.failed ? stat(run.failed, '⚠ ครั้งที่ AI พลาด') : ''}</div>
    <details class="harvest__log"${running ? ' open' : ''}><summary class="small">บันทึกการทำงาน</summary><pre>${esc((run.log || []).slice().reverse().join('\n'))}</pre></details>`;
}
async function pollQbank() {
  clearTimeout(qbankTimer);
  if (!$('#qbank-status')) return;
  try {
    const run = await api('/admin/questions/bank');
    renderQbank(run);
    if (run?.status === 'running') qbankTimer = setTimeout(pollQbank, 3000);
    else if (pollQbank.wasRunning) { toast(`สร้างข้อสอบเสร็จ: ${run.created} ข้อ เปิดใช้ ${run.approved}`); categories = []; renderQuestions(); }
    pollQbank.wasRunning = run?.status === 'running';
  } catch (e) { console.warn('qbank', e); }
}
function bindQbank() {
  $('#qbank-btn').addEventListener('click', async () => {
    try {
      renderQbank(await api('/admin/questions/bank', { method: 'POST', body: { target: Number($('#qbank-target').value), auto_approve: $('#qbank-auto').checked } }));
      pollQbank.wasRunning = true;
      qbankTimer = setTimeout(pollQbank, 2000);
    } catch (ex) { toast(ex.message, 'error'); }
  });
  $('#qbank-status').addEventListener('click', async (e) => {
    if (!e.target.closest('#qbank-stop')) return;
    try { renderQbank(await api('/admin/questions/bank/stop', { method: 'POST' })); } catch (ex) { toast(ex.message, 'error'); }
  });
  pollQbank();
}

// ---------------- one-click nationwide harvest ----------------
const PHASES = { prepare: 'เตรียมแหล่งข้อมูล', crawl: 'กำลังเข้าเว็บไซต์หน่วยงาน', ai: 'MiniMax กำลังอ่านและสรุปประกาศ', done: 'เสร็จแล้ว' };
let harvestTimer = 0;

function renderHarvest(run) {
  const el = $('#harvest-status');
  const btn = $('#harvest-btn');
  const running = run?.status === 'running';
  btn.disabled = running;
  btn.innerHTML = running ? '<span class="spin"></span> กำลังดึงประกาศ…' : '<span class="ai-badge" style="color:#fff;-webkit-text-fill-color:#fff">✦</span> เริ่มดึงประกาศ';
  if (!run) { el.innerHTML = ''; return; }
  const crawlPct = run.sources_total ? run.sources_done / run.sources_total : 0;
  const aiPct = run.to_process ? run.processed / run.to_process : 1;
  const pct = run.phase === 'done' ? 100 : Math.round((run.mode === 'ai' ? aiPct : run.phase === 'ai' ? 0.5 + aiPct * 0.5 : crawlPct * (run.ai ? 0.5 : 1)) * 100);
  const stat = (v, k) => `<div class="harvest__stat"><strong>${typeof v === 'string' ? esc(v) : Number(v || 0).toLocaleString('th-TH')}</strong><span>${k}</span></div>`;
  el.innerHTML = `
    <div class="harvest__bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><span style="width:${pct}%"></span></div>
    <div class="harvest__now">
      <p class="small" style="margin:0"><strong>${running ? PHASES[run.phase] || '' : run.status === 'ok' ? '✅ รอบล่าสุดเสร็จแล้ว' : '⚠ รอบล่าสุดหยุดก่อนเสร็จ'}</strong>
        <span class="muted">· ${pct}% · เริ่ม ${esc(String(run.started_at || '').slice(0, 16))}</span></p>
      ${running ? '<button type="button" class="btn btn--ghost btn--sm" id="harvest-stop">⏹ หยุด</button>' : run.waiting && run.ai ? `<button type="button" class="btn btn--primary btn--sm" id="harvest-ai">✦ ให้ AI อ่านประกาศที่รอ (${Number(run.waiting).toLocaleString('th-TH')})</button>` : ''}
    </div>
    ${!running && run.status === 'error' && run.log?.length ? `<p class="harvest__error">⚠ ${esc(run.log.at(-1))}</p>` : ''}
    ${running && run.current?.length ? `<p class="small muted harvest__current"><span class="spin spin--dark"></span> กำลังเข้า: ${run.current.map(esc).join(' · ')}</p>` : ''}
    <div class="harvest__stats">
      ${run.province_total ? stat(`${run.province_done || 0}/${run.province_total}`, '📍 หน่วยงานสมุทรปราการ') : ''}
      ${stat(run.sources_done, `เว็บที่เข้าแล้ว (จาก ${run.sources_total || 0})`)}
      ${stat(run.found, 'ลิงก์ประกาศที่พบ')}${stat(run.created, 'ประกาศใหม่')}
      ${run.mode === 'ai' || run.phase === 'ai' || run.processed ? stat(`${run.processed || 0}/${run.to_process || 0}`, '✦ AI อ่านแล้ว') : ''}
      ${stat(run.published, 'เผยแพร่แล้ว')}
      ${run.errors ? stat(run.errors, '⚠ AI อ่านไม่สำเร็จ') : ''}${stat(run.needs_review, 'รอตรวจ')}${stat(run.sources_failed, 'เว็บที่เข้าไม่ได้')}
    </div>
    ${run.ai ? '' : '<p class="small" style="color:var(--warn)">ยังไม่ได้ตั้ง MiniMax API Key: ระบบใช้การคัดลิงก์ด้วยคีย์เวิร์ด และประกาศใหม่จะรอ AI อ่าน ตั้งค่าได้ที่แท็บ 🔑 ตั้งค่า API</p>'}
    <details class="harvest__log"${running || run.status === 'error' ? ' open' : ''}><summary class="small">บันทึกการทำงาน</summary>
      <pre>${esc((run.log || []).slice().reverse().join('\n'))}</pre></details>`;
}

async function pollHarvest() {
  clearTimeout(harvestTimer);
  try {
    const run = await api('/admin/harvest');
    renderHarvest(run);
    if (run?.status === 'running') harvestTimer = setTimeout(pollHarvest, 2500);
    else if (run && pollHarvest.wasRunning) { toast(`ดึงประกาศเสร็จ: ใหม่ ${run.created} เผยแพร่ ${run.published}`); loadOverview(); render(); }
    pollHarvest.wasRunning = run?.status === 'running';
  } catch (e) { console.warn('harvest status', e); }
}

$('#harvest-status').addEventListener('click', async (e) => {
  if (e.target.closest('#harvest-ai')) {
    try { renderHarvest(await api('/admin/harvest', { method: 'POST', body: { mode: 'ai' } })); pollHarvest.wasRunning = true; harvestTimer = setTimeout(pollHarvest, 1500); } catch (ex) { toast(ex.message, 'error'); }
    return;
  }
  if (!e.target.closest('#harvest-stop') || !confirm('หยุดการดึงประกาศรอบนี้? ประกาศที่พบแล้วจะยังอยู่ในระบบ')) return;
  try { renderHarvest(await api('/admin/harvest/stop', { method: 'POST' })); toast('หยุดแล้ว'); } catch (ex) { toast(ex.message, 'error'); }
});

$('#harvest-btn').addEventListener('click', async () => {
  if (!confirm('เริ่มดึงประกาศจากเว็บไซต์หน่วยงานรัฐทั้งหมด? อาจใช้เวลาหลายนาทีและใช้โควตา MiniMax')) return;
  try {
    renderHarvest(await api('/admin/harvest', { method: 'POST' }));
    pollHarvest.wasRunning = true;
    harvestTimer = setTimeout(pollHarvest, 1500);
  } catch (ex) { toast(ex.message, 'error'); }
});

mountShell({ onNavigate: (r) => { route = r; return render(); } });
pollHarvest(); // สถานะรอบดึงประกาศที่กำลังรัน (แจ้งเตือนเมื่อเสร็จแม้อยู่หน้าอื่น)
// ตัวเลขงานค้างข้างเมนู: หน้าแรก หน้าตรวจประกาศ และหน้าแชตโหลดเองอยู่แล้ว หน้าอื่นโหลดครั้งแรกที่นี่ แล้วอัปเดตทุก 60 วินาที
if (!['home', 'postings', 'line'].includes(route.id)) loadOverview().catch(() => {});
startBadgePolling(loadOverview);
