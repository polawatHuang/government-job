import { $, api, countUp, daysUntil, esc, getMeta, loadScript, thDate } from '../lib.js';

const CHART_JS = 'https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/chart.umd.min.js';
const TH_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

async function load() {
  try {
    const res = await fetch('/data/dashboard.json', { cache: 'no-cache' });
    if (res.ok) return await res.json();
  } catch { /* fall through */ }
  return api('/dashboard');
}

const d = await load();
const css = getComputedStyle(document.documentElement);
const color = (v) => css.getPropertyValue(v).trim();

$('#updated').textContent = new Date(d.generated_at).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' });
document.querySelectorAll('[data-kpi]').forEach((el) => countUp(el, d.kpi[el.dataset.kpi]));

if (d.insight?.insights?.length) {
  $('#insight').classList.remove('hidden');
  $('#insight-headline').textContent = d.insight.headline;
  $('#insight-list').innerHTML = d.insight.insights.map((s) => `<li>${esc(s)}</li>`).join('');
}

function bars(el, rows, { link } = {}) {
  if (!rows.length) { el.innerHTML = '<p class="muted">ยังไม่มีข้อมูล</p>'; return; }
  const max = Math.max(...rows.map((r) => r.count));
  el.innerHTML = rows.map((r) => `<div class="bar-list__row">
      <span>${link ? `<a href="${link(r)}">${esc(r.label)}</a>` : esc(r.label)}</span><strong>${r.count.toLocaleString('th-TH')}</strong>
      <div class="bar-list__track"><i data-w="${Math.max(4, (r.count / max) * 100)}"></i></div></div>`).join('');
  // Animate bars when they scroll into view.
  const io = new IntersectionObserver((es) => es.forEach((e) => {
    if (!e.isIntersecting) return;
    e.target.querySelectorAll('i[data-w]').forEach((i) => { i.style.width = `${i.dataset.w}%`; });
    io.disconnect();
  }));
  io.observe(el);
}
bars($('#by-region'), d.by_region, { link: (r) => `/jobs.html?region=${r.key}` });
bars($('#by-province'), d.top_provinces, { link: (r) => `/jobs.html?province=${r.code}` });
bars($('#by-ministry'), d.top_ministries);

const jobUrl = (j) => `/jobs/${j.id}-${encodeURIComponent(j.slug)}.html`;
$('#closing').innerHTML = d.closing_soon.length
  ? d.closing_soon.map((j) => { const n = daysUntil(j.apply_end); return `<li><a href="${jobUrl(j)}"><span>${esc(j.title)}<small>${esc(j.agency || '')}</small></span><span class="tag">${n === 0 ? 'วันนี้!' : `${n} วัน`}</span></a></li>`; }).join('')
  : '<li class="muted">ไม่มีประกาศที่ใกล้ปิดรับ</li>';
$('#exams').innerHTML = d.upcoming_exams.length
  ? d.upcoming_exams.map((j) => `<li><a href="${jobUrl(j)}"><span>${esc(j.title)}<small>${esc(j.agency || '')}</small></span><span class="tag" style="color:var(--brand)">${thDate(j.exam_date, { short: true })}</span></a></li>`).join('')
  : '<li class="muted">ยังไม่มีวันสอบที่ประกาศ</li>';

// ---- 3D province map ----
(async () => {
  const card = $('#map3d-card');
  try {
    const meta = await getMeta();
    const counts = new Map((d.by_province || []).map((p) => [p.code, p.count]));
    const provinces = meta.provinces.map((p) => ({ code: p.code, name: p.name_th, lat: Number(p.lat), lng: Number(p.lng), count: counts.get(p.code) || 0 }));
    const { mountMap3d } = await import('../scene3d.js?v=2');
    if (!(await mountMap3d($('#map3d'), provinces))) card.classList.add('hidden');
  } catch (e) { console.warn('map3d', e); card.classList.add('hidden'); }
})();

// ---- charts ----
await loadScript(CHART_JS);
const { Chart } = window;
Chart.defaults.font.family = '"Anuphan", sans-serif';
Chart.defaults.color = color('--muted');
Chart.defaults.borderColor = color('--border');

const monthlyCtx = $('#chart-monthly').getContext('2d');
const grad = monthlyCtx.createLinearGradient(0, 0, 0, 260);
grad.addColorStop(0, 'rgba(124, 58, 237, .45)');
grad.addColorStop(1, 'rgba(124, 58, 237, 0)');
// A line needs a few months of history; show bars until then.
const fewMonths = d.monthly.length < 3;
new Chart(monthlyCtx, {
  type: fewMonths ? 'bar' : 'line',
  data: {
    labels: d.monthly.map((m) => { const [y, mo] = m.month.split('-').map(Number); return `${TH_MONTHS[mo - 1]} ${String(y + 543).slice(2)}`; }),
    datasets: [{ data: d.monthly.map((m) => m.count), fill: true, backgroundColor: fewMonths ? '#7c3aed' : grad, borderRadius: 10, maxBarThickness: 64, borderColor: '#7c3aed', borderWidth: 3, tension: .4, pointRadius: 4, pointBackgroundColor: '#fff', pointBorderColor: '#7c3aed', pointBorderWidth: 2 }],
  },
  options: { maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } }, x: { grid: { display: false } } } },
});

const palette = ['#6366f1', '#a855f7', '#ec4899', '#f59e0b', '#10b981', '#0ea5e9'];
new Chart($('#chart-type'), {
  type: 'doughnut',
  data: { labels: d.by_type.map((t) => t.label), datasets: [{ data: d.by_type.map((t) => t.count), backgroundColor: palette, borderWidth: 0, hoverOffset: 10 }] },
  options: { maintainAspectRatio: false, cutout: '66%', plugins: { legend: { position: 'bottom', labels: { usePointStyle: true, padding: 14 } } } },
});
