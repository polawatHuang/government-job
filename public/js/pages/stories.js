import { $, $$, api, esc, getMe, reveal, skeletons, thDate } from '../lib.js';
import { storyCard } from '../widgets.js';

const me = await getMe();
const params = new URLSearchParams(location.search);
const feed = $('#feed');
const state = { q: '', sort: 'new', verified: false, page: 1 };
if (me) $('#mine-link').classList.remove('hidden');

const STATUS = { pending: ['⏳ รอตรวจ', 'info'], published: ['✅ เผยแพร่แล้ว', 'ok'], rejected: ['ไม่ผ่าน', 'danger'], hidden: ['ถูกซ่อน', 'muted'] };

async function loadMine() {
  $('#story-search').closest('.search-row').classList.add('hidden');
  $('.filter-pills').classList.add('hidden');
  const items = await api('/stories/mine');
  feed.style.columns = 'auto';
  feed.innerHTML = `<h2>เรื่องของฉัน</h2>${items.length ? items.map((s) => {
    const [label, tone] = STATUS[s.status] || STATUS.pending;
    return `<div class="card" style="margin-bottom:12px"><div class="chips"><span class="chip chip--${tone}">${label}</span>${s.verification === 'pending' ? '<span class="chip chip--info">รอยืนยันหลักฐาน</span>' : s.verified ? '<span class="chip chip--ok">✓ ยืนยันแล้ว</span>' : ''}</div>
      <h3>${esc(s.title)}</h3><p class="small muted">${esc(s.position)} · ${esc(s.agency)} · ${thDate(String(s.created_at).slice(0, 10))}</p>
      ${s.status !== 'published' && s.moderation_note ? `<p class="small" style="color:var(--warn)">${esc(s.moderation_note)}</p>` : ''}
      <div style="display:flex;gap:6px;flex-wrap:wrap"><a class="btn btn--ghost btn--sm" href="/story.html?id=${s.id}">ดู</a><a class="btn btn--ghost btn--sm" href="/story-new.html?edit=${s.id}">แก้ไข</a>
      <button class="btn btn--danger btn--sm" data-del="${s.id}">ลบ</button></div></div>`;
  }).join('') : '<div class="empty card"><div class="empty__art">✍️</div><p>ยังไม่มีเรื่องเล่า</p><a class="btn btn--primary" href="/story-new.html">แชร์เรื่องแรก</a></div>'}`;
  feed.addEventListener('click', async (e) => {
    const id = e.target.dataset?.del;
    if (!id || !confirm('ลบเรื่องเล่านี้ถาวร? รูปภาพจะถูกลบด้วย')) return;
    await api(`/stories/${id}`, { method: 'DELETE' });
    loadMine();
  });
}

async function load({ append = false } = {}) {
  if (!append) { state.page = 1; feed.innerHTML = skeletons(3); }
  const d = await api('/stories', { query: { q: state.q, sort: state.sort, verified: state.verified ? '1' : '', page: state.page } });
  const html = d.items.map(storyCard).join('');
  if (append) feed.insertAdjacentHTML('beforeend', html);
  else feed.innerHTML = html || `<div class="empty card" style="column-span:all"><div class="empty__art">🌱</div><h3>ยังไม่มีเรื่องเล่า${state.q ? 'ที่ตรงกับคำค้น' : ''}</h3><p class="muted">เป็นคนแรกที่แบ่งปันเรื่องราวให้กำลังใจคนอื่น</p><a class="btn btn--primary" href="/story-new.html">แชร์เรื่องของฉัน</a></div>`;
  $('#more').classList.toggle('hidden', !d.has_more);
  reveal(feed);
}

if (params.get('mine') === '1' && me) loadMine();
else {
  $('#story-search').addEventListener('submit', (e) => { e.preventDefault(); state.q = $('#sq').value.trim(); load(); });
  $$('[data-sort]').forEach((b) => b.addEventListener('click', () => { state.sort = b.dataset.sort; $$('[data-sort]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); load(); }));
  $('[data-verified]').addEventListener('click', (e) => { state.verified = !state.verified; e.currentTarget.setAttribute('aria-pressed', String(state.verified)); load(); });
  $('#more').addEventListener('click', () => { state.page++; load({ append: true }); });
  load();
}
