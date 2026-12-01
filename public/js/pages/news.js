import { $, api, esc, thDate } from '../lib.js';

const params = new URLSearchParams(location.search);
let category = params.get('category') || '';

export function eventChip(n) {
  const ev = n.event;
  if (!ev) return '';
  const label = esc(n.event_label || 'ช่วงเวลา');
  if (ev.state === 'upcoming') return `<span class="chip chip--info">${label} เริ่มในอีก ${ev.days} วัน</span>`;
  if (ev.state === 'open') return `<span class="chip chip--ok"><span class="dot"></span>${label} ${ev.days == null ? 'เปิดอยู่' : ev.days === 0 ? 'วันสุดท้ายวันนี้' : `เหลืออีก ${ev.days} วัน`}</span>`;
  return `<span class="chip chip--muted">${label} สิ้นสุดแล้ว</span>`;
}
export function newsCard(n) {
  return `<a class="news-card${n.pinned ? ' news-card--pinned' : ''}" href="${esc(n.url)}">
    <span class="news-card__meta">${n.pinned ? '<span class="chip chip--warn">📌 ปักหมุด</span>' : ''}<span class="chip">${esc(n.category_label)}</span>${eventChip(n)}</span>
    <strong class="news-card__title">${esc(n.title)}</strong>
    ${n.summary ? `<span class="news-card__summary">${esc(n.summary)}</span>` : ''}
    <span class="small muted">${thDate((n.published_at || '').slice(0, 10))}</span>
  </a>`;
}

async function load() {
  const list = $('#news-list');
  try {
    const { categories, items } = await api('/news', { query: { category } });
    $('#news-cats').innerHTML = [['', 'ทั้งหมด'], ...Object.entries(categories)].map(([k, v]) => `<button class="chip chip--btn" data-cat="${k}" aria-pressed="${k === category}">${esc(v)}</button>`).join('');
    list.innerHTML = items.length ? items.map(newsCard).join('') : '<div class="empty card"><div class="empty__art">📰</div><p class="muted">ยังไม่มีข่าวในหมวดนี้</p></div>';
  } catch (e) { list.innerHTML = `<div class="card">${esc(e.message)}</div>`; }
}
if (document.body.dataset.page === 'news') {
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-cat]');
    if (!b) return;
    category = b.dataset.cat;
    history.replaceState(null, '', category ? `?category=${category}` : location.pathname);
    load();
  });
  load();
}
