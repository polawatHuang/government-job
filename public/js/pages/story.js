import { $, $$, api, esc, getMe, handleQuota, reveal, thDate, toast } from '../lib.js';
import { studyPlanBlock } from '../widgets.js';

const me = await getMe();
const id = Number(new URLSearchParams(location.search).get('id'));
const root = $('#story-root');
const FEATURES = (await api('/stories/meta')).features;
let s;
try { s = await api(`/stories/${id}`); } catch (e) {
  root.innerHTML = `<div class="empty card"><div class="empty__art">🔍</div><p>${esc(e.message)}</p><a class="btn btn--primary" href="/stories.html">กลับไปหน้าเรื่องเล่า</a></div>`;
  await new Promise(() => {});
}
document.title = `${s.title} | สอบติด.ไทย`;
const login = `/auth.html?next=${encodeURIComponent(location.pathname + location.search)}`;

function render() {
  root.innerHTML = `
    ${s.is_mine && s.status !== 'published' ? `<div class="status-banner" style="background:var(--warn-bg)">⏳ เรื่องนี้ยังไม่เผยแพร่ (${esc(s.status)}) ${s.moderation_note ? `· ${esc(s.moderation_note)}` : ''}</div>` : ''}
    ${s.images.length ? `<div class="gallery reveal" id="gallery">${s.images.map((i) => `<img src="${i.url}" alt="" loading="lazy" width="${i.width}" height="${i.height}">`).join('')}</div>
      ${s.images.length > 1 ? `<div class="gallery-dots">${s.images.map((_, i) => `<i class="${i === 0 ? 'is-on' : ''}"></i>`).join('')}</div>` : ''}` : ''}
    <article class="story-head reveal">
      <div class="chips" style="margin-top:14px">${s.verified ? '<span class="chip chip--ok">✓ ยืนยันแล้วว่าสอบติด</span>' : ''}<span class="chip">🏛 ${esc(s.agency)}</span><span class="chip">💼 ${esc(s.position)}</span>
        ${s.exam_year ? `<span class="chip">📅 ${s.exam_year}</span>` : ''}${s.prep_months != null ? `<span class="chip">⏱ เตรียมตัว ${s.prep_months} เดือน</span>` : ''}</div>
      <h1>${esc(s.title)}</h1>
      <p class="muted">โดย <strong>${esc(s.author)}</strong> · ${thDate(String(s.published_at || s.created_at).slice(0, 10))}</p>
    </article>
    <section class="card reveal"><div class="story-body">${esc(s.body)}</div></section>
    ${s.tips.length ? `<section class="card reveal"><h2>💡 เทคนิคจากรุ่นพี่</h2><ol class="tips">${s.tips.map((t) => `<li>${esc(t)}</li>`).join('')}</ol></section>` : ''}
    ${s.features_used.length ? `<section class="card reveal"><h2>ฟีเจอร์ที่ช่วยให้สอบติด</h2><div class="chips">${s.features_used.map((f) => `<span class="chip chip--ai">${esc(FEATURES[f] || f)}</span>`).join('')}</div></section>` : ''}
    <section class="card reveal ai-card" id="follow-box">
      <header class="ai-card__head"><span class="ai-badge">✦ ทำตามเส้นทางนี้</span></header>
      <p>ให้ AI จัดแผนอ่านหนังสือของคุณ โดยนำเทคนิคของ ${esc(s.author)} มาปรับให้เข้ากับจุดอ่อนและวันสอบของคุณ</p>
      <button class="btn btn--primary" id="follow">✦ สร้างแผนจากเส้นทางนี้</button>
      <div id="follow-plan" style="margin-top:14px"></div>
    </section>
    <section class="section" id="comments">
      <h2>💬 กำลังใจ & คำถาม (${s.comments.filter((c) => !c.pending).length})</h2>
      <div style="display:grid;gap:8px" id="comment-list">${s.comments.map((c) => `<div class="comment"><header><strong>${esc(c.author)}</strong><span>${c.pending ? 'รอตรวจ · ' : ''}${thDate(String(c.created_at).slice(0, 10))}${c.is_mine ? ` · <button class="chip chip--btn" data-del-c="${c.id}">ลบ</button>` : ` · <button class="chip chip--btn" data-report-c="${c.id}">รายงาน</button>`}</span></header>${esc(c.body)}</div>`).join('') || '<p class="muted">เป็นคนแรกที่ส่งกำลังใจ</p>'}</div>
      ${s.status === 'published' ? `<form class="ask__form" id="comment-form" style="margin-top:12px"><input name="body" maxlength="1000" placeholder="${me ? 'ส่งกำลังใจหรือถามรุ่นพี่…' : 'เข้าสู่ระบบเพื่อคอมเมนต์'}" required><button class="btn btn--primary btn--icon" aria-label="ส่ง">➤</button></form>` : ''}
    </section>
    <div class="story-actions glass">
      <button class="btn btn--ghost btn--sm cheer ${s.cheered ? 'is-on' : ''}" id="cheer"><span>${s.cheered ? '💜' : '🤍'}</span><span id="cheer-n">${s.cheers}</span> ให้กำลังใจ</button>
      <button class="btn btn--ghost btn--sm" id="share">⤴ แชร์</button>
      ${s.is_mine ? `<a class="btn btn--ghost btn--sm btn--icon-only" href="/story-new.html?edit=${s.id}" aria-label="แก้ไข">✏️</a>` : `<button class="btn btn--ghost btn--sm btn--icon-only" id="report" aria-label="รายงาน">🚩</button>`}
    </div>`;
  reveal();
}
render();

// Gallery dots follow the swipe position.
const gallery = $('#gallery');
gallery?.addEventListener('scroll', () => {
  const i = Math.round(gallery.scrollLeft / gallery.clientWidth);
  $$('.gallery-dots i').forEach((d, j) => d.classList.toggle('is-on', i === j));
}, { passive: true });

$('#cheer').addEventListener('click', async (e) => {
  if (!me) { location.href = login; return; }
  const btn = e.currentTarget;
  try {
    const r = await api(`/stories/${s.id}/cheer`, { method: 'POST' });
    btn.classList.toggle('is-on', r.cheered);
    btn.firstElementChild.textContent = r.cheered ? '💜' : '🤍';
    $('#cheer-n').textContent = r.cheers;
    btn.classList.remove('pop'); void btn.offsetWidth; btn.classList.add('pop');
  } catch (err) { toast(err.message, 'error'); }
});

$('#share').addEventListener('click', async () => {
  try { if (navigator.share) await navigator.share({ title: s.title, url: location.href }); else { await navigator.clipboard.writeText(location.href); toast('คัดลอกลิงก์แล้ว'); } } catch { /* cancelled */ }
});

async function report(type, targetId) {
  if (!me) { location.href = login; return; }
  const reason = prompt('รายงานเพราะอะไร? (เช่น ข้อมูลส่วนตัว สแปม ไม่เหมาะสม)');
  if (!reason) return;
  try { await api('/stories/reports', { method: 'POST', body: { target_type: type, target_id: targetId, reason } }); toast('ขอบคุณที่ช่วยดูแลชุมชน ผู้ดูแลจะตรวจสอบ'); } catch (err) { toast(err.message, 'error'); }
}
$('#report')?.addEventListener('click', () => report('story', s.id));

$('#comment-list').addEventListener('click', async (e) => {
  const del = e.target.dataset?.delC;
  const rep = e.target.dataset?.reportC;
  if (del && confirm('ลบคอมเมนต์นี้?')) { await api(`/stories/comments/${del}`, { method: 'DELETE' }); e.target.closest('.comment').remove(); }
  if (rep) report('comment', Number(rep));
});

$('#comment-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!me) { location.href = login; return; }
  const input = e.target.body;
  try {
    const r = await api(`/stories/${s.id}/comments`, { method: 'POST', body: { body: input.value } });
    $('#comment-list').insertAdjacentHTML('beforeend', `<div class="comment"><header><strong>${esc(me.display_name)}</strong><span>${r.status === 'published' ? 'เมื่อสักครู่' : 'รอตรวจ'}</span></header>${esc(input.value)}</div>`);
    input.value = '';
    toast(r.status === 'published' ? '💬 ส่งแล้ว' : 'ส่งแล้ว รอผู้ดูแลตรวจก่อนแสดง');
  } catch (err) { toast(err.message, 'error'); }
});

$('#follow').addEventListener('click', async (e) => {
  if (!me) { location.href = login; return; }
  const btn = e.currentTarget;
  btn.disabled = true;
  btn.textContent = 'AI กำลังจัดแผนจากเส้นทางนี้…';
  try {
    const p = await api(`/stories/${s.id}/follow`, { method: 'POST' });
    $('#follow-plan').innerHTML = `${studyPlanBlock(p)}<a class="btn btn--ghost btn--sm" href="/me.html#plan">ดูในหน้าของฉัน →</a>`;
    btn.remove();
  } catch (err) {
    if (!handleQuota(err)) toast(err.message, 'error');
    btn.disabled = false;
    btn.textContent = '✦ สร้างแผนจากเส้นทางนี้';
  }
});
if (location.hash === '#comments') $('#comments').scrollIntoView();
