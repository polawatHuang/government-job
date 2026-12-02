// Admin → 📰 ข่าวสาร: write, preview, publish, pin news posts.
import { $, api, esc, md, toast } from '../lib.js';

let editing = null; // post being edited (null = new)
const blank = { title: '', slug: '', category: 'exam', summary: '', body: '', source_name: '', source_url: '', event_label: '', event_start: '', event_end: '', pinned: false, status: 'draft' };

export async function renderNewsAdmin(body, { isActive = () => true } = {}) {
  const posts = await api('/admin/news');
  if (!isActive()) return; // เปิดเมนูอื่นไปแล้วระหว่างรอ: ไม่เขียนทับหน้านั้น
  body.innerHTML = `<div class="news-admin">
    <section class="card">
      <div class="section__head" style="margin:0 0 10px"><h2>📰 ข่าวสาร (${posts.length})</h2><button class="btn btn--primary btn--sm" data-news-new>＋ เขียนข่าวใหม่</button></div>
      <div class="table-wrap"><table><thead><tr><th>ข่าว</th><th>สถานะ</th><th></th></tr></thead><tbody>
      ${posts.map((p) => `<tr>
        <td>${p.pinned ? '📌 ' : ''}<strong>${esc(p.title)}</strong><br><span class="small muted">${esc(p.category_label)}${p.event_end ? ` · ${esc(p.event_label || 'ช่วงเวลา')} ถึง ${esc(p.event_end)}` : ''}</span></td>
        <td><span class="chip chip--${p.status === 'published' ? 'ok' : 'muted'}">${p.status === 'published' ? 'เผยแพร่' : 'ร่าง'}</span></td>
        <td style="white-space:nowrap"><button class="btn btn--ghost btn--sm" data-news-edit="${p.id}">แก้ไข</button>${p.status === 'published' ? ` <a class="btn btn--ghost btn--sm" href="${esc(p.url)}" target="_blank" rel="noopener">ดู</a>` : ''}</td>
      </tr>`).join('') || '<tr><td colspan="3" class="muted">ยังไม่มีข่าว</td></tr>'}
      </tbody></table></div>
    </section>
    <section class="card hidden" id="news-editor"></section>
  </div>`;
  body.querySelector('.news-admin').addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.hasAttribute('data-news-new')) openEditor({ ...blank });
    if (b.dataset.newsEdit) openEditor(posts.find((p) => p.id === Number(b.dataset.newsEdit)), Number(b.dataset.newsEdit));
  });

  function openEditor(p, id = null) {
    editing = id;
    const ed = $('#news-editor');
    ed.classList.remove('hidden');
    ed.innerHTML = `<h2>${id ? 'แก้ไขข่าว' : 'เขียนข่าวใหม่'}</h2>
    <form id="news-form" class="form-grid">
      <label class="field span-2"><span>หัวข้อข่าว</span><input class="input" name="title" required maxlength="191" value="${esc(p.title)}"></label>
      <label class="field"><span>หมวด</span><select class="select" name="category">${[['exam', 'ข่าวสอบ'], ['announcement', 'ประกาศจากสอบติด.ไทย'], ['tips', 'เทคนิคการสอบ']].map(([k, v]) => `<option value="${k}" ${p.category === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label class="field"><span>slug (ภาษาอังกฤษ ใช้ในลิงก์)</span><input class="input" name="slug" pattern="[a-z0-9-]*" placeholder="เช่น ocsc-2570-registration" value="${esc(p.slug || '')}"></label>
      <label class="field span-2"><span>สรุปสั้น (แสดงในการ์ดและผลค้นหา Google)</span><textarea class="input" name="summary" rows="2" maxlength="500">${esc(p.summary || '')}</textarea></label>
      <label class="field span-2"><span>เนื้อหา (## หัวข้อย่อย, - รายการ, 1. ลำดับ, **ตัวหนา**, [ข้อความ](ลิงก์), > หมายเหตุ)</span><textarea class="input" name="body" rows="14" required>${esc(p.body || '')}</textarea></label>
      <label class="field"><span>ชื่อช่วงเวลาสำคัญ</span><input class="input" name="event_label" maxlength="80" placeholder="เช่น ลงทะเบียนล่วงหน้า / รับสมัครสอบ" value="${esc(p.event_label || '')}"></label>
      <div class="form-grid" style="gap:8px">
        <label class="field"><span>เริ่ม (ค.ศ.)</span><input class="input" type="date" name="event_start" value="${esc(p.event_start || '')}"></label>
        <label class="field"><span>สิ้นสุด (ค.ศ.)</span><input class="input" type="date" name="event_end" value="${esc(p.event_end || '')}"></label>
      </div>
      <label class="field"><span>ชื่อแหล่งที่มา</span><input class="input" name="source_name" maxlength="191" placeholder="เช่น สำนักงาน ก.พ." value="${esc(p.source_name || '')}"></label>
      <label class="field"><span>ลิงก์ทางการ (https://)</span><input class="input" name="source_url" type="url" placeholder="https://" value="${esc(p.source_url || '')}"></label>
      <label class="field"><span>สถานะ</span><select class="select" name="status"><option value="draft" ${p.status !== 'published' ? 'selected' : ''}>ร่าง</option><option value="published" ${p.status === 'published' ? 'selected' : ''}>เผยแพร่</option></select></label>
      <label style="display:flex;align-items:center;gap:8px;align-self:end;padding-bottom:12px;cursor:pointer"><input type="checkbox" name="pinned" ${p.pinned ? 'checked' : ''}> <span>📌 ปักหมุดไว้บนสุด (แสดงในหน้าแรก)</span></label>
      <div class="span-2" style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn btn--primary">บันทึก</button>
        <button type="button" class="btn btn--ghost" data-news-preview>ดูตัวอย่าง</button>
        ${id ? '<button type="button" class="btn btn--ghost" data-news-delete style="color:var(--danger)">ลบข่าว</button>' : ''}
        <button type="button" class="btn btn--ghost" data-news-cancel>ยกเลิก</button>
      </div>
    </form>
    <div class="news-body card hidden" id="news-preview" style="margin-top:12px"></div>`;
    ed.scrollIntoView({ behavior: 'smooth', block: 'start' });
    const f = $('#news-form');
    const collect = () => ({
      title: f.title.value, slug: f.slug.value || null, category: f.category.value, summary: f.summary.value || null, body: f.body.value,
      event_label: f.event_label.value || null, event_start: f.event_start.value || null, event_end: f.event_end.value || null,
      source_name: f.source_name.value || null, source_url: f.source_url.value || null, status: f.status.value, pinned: f.pinned.checked,
    });
    f.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      try {
        await api(editing ? `/admin/news/${editing}` : '/admin/news', { method: editing ? 'PUT' : 'POST', body: collect() });
        toast('บันทึกแล้ว');
        renderNewsAdmin(body);
      } catch (ex) { toast(ex.message, 'error'); }
    });
    ed.querySelector('[data-news-preview]').addEventListener('click', () => {
      const pv = $('#news-preview');
      pv.innerHTML = md(f.body.value.replace(/^#{2,3}\s+/gm, '**').replace(/^(\*\*.+)$/gm, '$1**'));
      pv.classList.remove('hidden');
    });
    ed.querySelector('[data-news-cancel]').addEventListener('click', () => { ed.classList.add('hidden'); });
    ed.querySelector('[data-news-delete]')?.addEventListener('click', async () => {
      if (!confirm('ลบข่าวนี้ถาวร?')) return;
      try { await api(`/admin/news/${editing}`, { method: 'DELETE' }); toast('ลบแล้ว'); renderNewsAdmin(body); } catch (ex) { toast(ex.message, 'error'); }
    });
  }
}
