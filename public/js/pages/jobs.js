import { $, $$, api, esc, getMe, getMeta, handleQuota, jobCard, loadCss, loadScript, reveal, skeletons, toast } from '../lib.js';

const LEAFLET = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet';
const FILTER_KEYS = ['q', 'province', 'region', 'job_type', 'education', 'kor', 'salary_min', 'sort', 'status'];

const form = $('#filters');
const qInput = $('#q');
const results = $('#results');
const sheet = form;
const backdrop = $('#sheet-backdrop');

const state = { page: 1, items: [], total: 0, view: 'list', near: null };
const params = new URLSearchParams(location.search);

// ---- populate selects from meta ----
const meta = await getMeta();
form.province.insertAdjacentHTML('beforeend', meta.provinces.map((p) => `<option value="${p.code}">${esc(p.name_th)}</option>`).join(''));
form.job_type.insertAdjacentHTML('beforeend', Object.entries(meta.job_types).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join(''));
form.education.insertAdjacentHTML('beforeend', Object.entries(meta.education_levels).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join(''));

// ---- state <-> URL ----
let status = params.get('status') || 'active';
qInput.value = params.get('q') || '';
for (const k of FILTER_KEYS) if (form.elements[k] && params.get(k)) form.elements[k].value = params.get(k);

function filters() {
  const f = { q: qInput.value.trim(), status };
  for (const k of ['province', 'region', 'job_type', 'education', 'kor', 'salary_min', 'sort']) f[k] = form.elements[k].value;
  if (state.near) { f.lat = state.near.lat; f.lng = state.near.lng; }
  return f;
}
function syncUrl() {
  const f = filters();
  const qs = new URLSearchParams();
  for (const k of FILTER_KEYS) if (f[k] && !(k === 'status' && f[k] === 'active')) qs.set(k, f[k]);
  if (state.near) qs.set('near', '1');
  history.replaceState(null, '', `${location.pathname}${[...qs].length ? `?${qs}` : ''}`);
}
function paintPills() {
  $$('[data-status]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.status === status)));
  $('[data-near]').setAttribute('aria-pressed', String(Boolean(state.near)));
}

// ---- search ----
async function search({ append = false } = {}) {
  if (!append) { state.page = 1; results.innerHTML = skeletons(4); }
  syncUrl();
  paintPills();
  try {
    const data = await api('/jobs', { query: { ...filters(), page: state.page } });
    state.total = data.total;
    state.items = append ? [...state.items, ...data.items] : data.items;
    $('#result-count').textContent = `พบ ${data.total.toLocaleString('th-TH')} ประกาศ`;
    if (!state.items.length) {
      results.innerHTML = `<div class="empty card"><div class="empty__art">🔍</div><h3>ยังไม่พบประกาศที่ตรงเงื่อนไข</h3>
        <p class="muted">ลองลดตัวกรอง หรือเปลี่ยนสถานะเป็น "เร็วๆ นี้" เพื่อดูประกาศที่กำลังจะเปิด</p></div>`;
    } else {
      const html = (append ? data.items : state.items).map((p) => jobCard(p, { distance: Boolean(state.near) })).join('');
      if (append) results.insertAdjacentHTML('beforeend', html); else results.innerHTML = html;
    }
    $('#more').classList.toggle('hidden', state.items.length >= data.total);
    reveal(results);
    if (state.view === 'map') drawMap();
  } catch (e) {
    results.innerHTML = `<div class="empty card"><p>${esc(e.message)}</p></div>`;
  }
}

// ---- near me ----
async function enableNear() {
  const banner = $('#near-banner');
  const set = (loc, label) => {
    state.near = loc;
    banner.innerHTML = `<span>📍 เรียงตามระยะทางจาก${esc(label)}</span><button class="btn btn--ghost btn--sm" id="near-off">ยกเลิก</button>`;
    banner.classList.remove('hidden');
    $('#near-off').onclick = () => { state.near = null; banner.classList.add('hidden'); search(); };
    search();
  };
  const fromProfile = async () => {
    const me = await getMe();
    const code = me?.profile?.province_code || form.province.value;
    const p = meta.provinces.find((x) => x.code === code);
    if (p) set({ lat: Number(p.lat), lng: Number(p.lng) }, `จ.${p.name_th}`);
    else toast('เปิดสิทธิ์ตำแหน่ง หรือเลือกจังหวัดในตัวกรองก่อน', 'error');
  };
  if (!('geolocation' in navigator)) return fromProfile();
  banner.textContent = '📡 กำลังหาตำแหน่งของคุณ…';
  banner.classList.remove('hidden');
  navigator.geolocation.getCurrentPosition(
    // Coordinates stay in the browser; only rounded values are sent for distance sorting.
    (pos) => set({ lat: pos.coords.latitude.toFixed(2), lng: pos.coords.longitude.toFixed(2) }, 'ตำแหน่งของคุณ'),
    () => { banner.classList.add('hidden'); fromProfile(); },
    { enableHighAccuracy: false, timeout: 8000, maximumAge: 600000 },
  );
}

// ---- map ----
let map, layer;
async function drawMap() {
  loadCss(`${LEAFLET}.css`);
  await loadScript(`${LEAFLET}.js`);
  const L = window.L;
  if (!map) {
    map = L.map('map', { zoomControl: true, attributionControl: true }).setView([13.2, 101.0], 5);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© OpenStreetMap' }).addTo(map);
  }
  setTimeout(() => map.invalidateSize(), 50);
  layer?.remove();
  layer = L.layerGroup().addTo(map);
  const groups = new Map();
  for (const p of state.items) {
    if (p.lat == null) continue;
    const key = p.province_code;
    if (!groups.has(key)) groups.set(key, { lat: Number(p.lat), lng: Number(p.lng), name: p.province_name, items: [] });
    groups.get(key).items.push(p);
  }
  const bounds = [];
  for (const g of groups.values()) {
    const icon = L.divIcon({ className: '', html: `<div class="map-pin">${g.items.length}</div>`, iconSize: [38, 38], iconAnchor: [19, 19] });
    const html = `<strong>${esc(g.name)}</strong>${g.items.slice(0, 8).map((p) => `<a href="${esc(p.url)}">${esc(p.position || p.title)}</a>`).join('')}${g.items.length > 8 ? `<small>และอีก ${g.items.length - 8} ประกาศ</small>` : ''}`;
    L.marker([g.lat, g.lng], { icon }).bindPopup(html).addTo(layer);
    bounds.push([g.lat, g.lng]);
  }
  if (state.near) {
    L.marker([state.near.lat, state.near.lng], { icon: L.divIcon({ className: '', html: '<div class="map-pin map-pin--me"></div>', iconSize: [22, 22] }) }).addTo(layer);
    bounds.push([state.near.lat, state.near.lng]);
  }
  if (bounds.length) map.fitBounds(bounds, { padding: [40, 40], maxZoom: 9 });
}

// ---- sheet (mobile) ----
const openSheet = () => { sheet.classList.add('is-open'); backdrop.classList.add('is-open'); };
const closeSheet = () => { sheet.classList.remove('is-open'); backdrop.classList.remove('is-open'); };
$('#open-filters').onclick = openSheet;
backdrop.onclick = closeSheet;

// ---- events ----
// ---- AI smart search: a sentence becomes filters, the database does the searching ----
const aiBtn = $('#ai-toggle');
let aiOn = false;
const paintAi = () => {
  aiBtn.setAttribute('aria-pressed', String(aiOn));
  qInput.placeholder = aiOn ? 'เช่น "งานคอมพิวเตอร์ เชียงใหม่ ไม่ต้องมีภาค ก. ยังเปิดรับ"' : 'ตำแหน่ง หน่วยงาน จังหวัด';
};
aiBtn.addEventListener('click', () => { aiOn = !aiOn; paintAi(); qInput.focus(); });
const LABELS = { province: 'จังหวัด', region: 'ภาค', job_type: 'ประเภท', education: 'วุฒิ', kor: 'ภาค ก.', status: 'สถานะ', salary_min: 'เงินเดือน', q: 'คำค้น', sort: 'เรียง' };
async function smartSearch(text) {
  const me = await getMe();
  if (!me) { location.href = `/auth.html?next=${encodeURIComponent('/jobs.html')}`; return; }
  const box = $('#ai-explain');
  box.classList.remove('hidden');
  box.innerHTML = '<span class="ai-badge">✦ AI กำลังเข้าใจสิ่งที่คุณหา…</span>';
  try {
    const { filters, near_me: nearMe, explain } = await api('/jobs/smart-search', { method: 'POST', body: { query: text } });
    form.reset();
    for (const [k, v] of Object.entries(filters)) if (form.elements[k]) form.elements[k].value = v;
    status = filters.status || 'active';
    qInput.value = filters.q || '';
    const chips = Object.entries(filters).filter(([k]) => k !== 'q').map(([k, v]) => {
      const el = form.elements[k];
      const label = el?.selectedOptions?.[0]?.text || v;
      return `<span class="chip chip--ai">${LABELS[k] || k}: ${esc(label)}</span>`;
    }).join('');
    box.innerHTML = `<span class="ai-badge">✦</span> <span>${esc(explain || 'กำลังค้นหาตามที่คุณบอก')}</span> ${chips}${nearMe ? '<span class="chip chip--ai">📍 ใกล้ฉัน</span>' : ''}`;
    if (nearMe) enableNear(); else search();
  } catch (e) {
    box.classList.add('hidden');
    if (!handleQuota(e)) toast(e.message, 'error');
  }
}

$('#q-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = qInput.value.trim();
  if (aiOn && text) smartSearch(text);
  else { $('#ai-explain').classList.add('hidden'); search(); }
});
form.addEventListener('submit', (e) => { e.preventDefault(); closeSheet(); search(); });
form.addEventListener('change', () => { if (matchMedia('(min-width: 1000px)').matches) search(); });
$('#reset-filters').onclick = () => { form.reset(); status = 'active'; closeSheet(); search(); };
$$('[data-status]').forEach((b) => b.addEventListener('click', () => { status = b.dataset.status; search(); }));
$('[data-near]').addEventListener('click', () => (state.near ? $('#near-off')?.click() : enableNear()));
$('#more').onclick = () => { state.page++; search({ append: true }); };
$$('[data-view]').forEach((b) => b.addEventListener('click', () => {
  state.view = b.dataset.view;
  $$('[data-view]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  results.classList.toggle('hidden', state.view === 'map');
  $('#map').classList.toggle('hidden', state.view !== 'map');
  $('#more').parentElement.classList.toggle('hidden', state.view === 'map');
  if (state.view === 'map') drawMap();
}));

const me = await getMe();
if (me) {
  const btn = $('#save-search');
  btn.classList.remove('hidden');
  btn.onclick = async () => {
    const f = filters();
    delete f.lat; delete f.lng;
    const label = [f.q, form.province.selectedOptions[0]?.value && form.province.selectedOptions[0].text, form.job_type.value && form.job_type.selectedOptions[0].text].filter(Boolean).join(' · ') || 'งานใหม่ทั้งหมด';
    try { await api('/me/searches', { method: 'POST', body: { label, query: f } }); toast('🔖 บันทึกการค้นหาแล้ว ดูได้ที่หน้า "ของฉัน" (ระบบแจ้งเตือนจะเปิดใช้เร็วๆ นี้)'); }
    catch (e) { toast(e.message, 'error'); }
  };
}

if (params.get('near') === '1') enableNear(); else search();

// มือถือ: เลื่อนลงอ่านแล้วแถบค้นหาหลบไปใต้แถบเมนู เลื่อนขึ้นแล้วโผล่กลับ (ไม่หลบขณะพิมพ์ค้นหา)
{
  const head = document.querySelector('.search-head');
  const phone = matchMedia('(max-width: 759px)');
  let lastY = scrollY;
  let ticking = false;
  const update = () => {
    ticking = false;
    const y = scrollY;
    const typing = head.contains(document.activeElement);
    if (!phone.matches || typing || y < 120) head.classList.remove('is-tucked');
    else if (y > lastY + 6) head.classList.add('is-tucked');
    else if (y < lastY - 6) head.classList.remove('is-tucked');
    if (Math.abs(y - lastY) > 6 || y < 120) lastY = y;
  };
  addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } }, { passive: true });
  head.addEventListener('focusin', () => head.classList.remove('is-tucked'));
}

