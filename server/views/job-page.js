import { config } from '../config.js';
import { escapeHtml as e } from '../lib/util.js';
import { pageShell } from './shell.js';

const TH_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
export function thDate(iso) {
  if (!iso) return '-';
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  return `${d} ${TH_MONTHS[m - 1]} ${y + 543}`;
}
const money = (n) => (n == null ? null : Number(n).toLocaleString('th-TH'));
const EDU = { m3: 'ม.3', m6: 'ม.6', vocational: 'ปวช.', high_vocational: 'ปวส.', bachelor: 'ปริญญาตรี', master: 'ปริญญาโท', doctorate: 'ปริญญาเอก' };
const STATUS = {
  open: ['เปิดรับสมัคร', 'ok'], closing: ['ใกล้ปิดรับ', 'warn'], upcoming: ['เร็วๆ นี้', 'info'], closed: ['ปิดรับแล้ว', 'muted'],
};

export function salaryText(p) {
  if (p.salary_min && p.salary_max && p.salary_min !== p.salary_max) return `${money(p.salary_min)} – ${money(p.salary_max)} บาท`;
  if (p.salary_max || p.salary_min) return `${money(p.salary_max || p.salary_min)} บาท`;
  return 'ตามประกาศ';
}

function jobPostingLd(p) {
  const ld = {
    '@context': 'https://schema.org/',
    '@type': 'JobPosting',
    title: p.position || p.title,
    description: [p.summary, p.qualifications].filter(Boolean).join('\n\n') || p.title,
    datePosted: String(p.published_at || p.created_at || '').slice(0, 10),
    hiringOrganization: { '@type': 'Organization', name: p.agency || 'หน่วยงานภาครัฐ' },
    jobLocation: { '@type': 'Place', address: { '@type': 'PostalAddress', addressRegion: p.province_name || p.location_text || 'ประเทศไทย', addressCountry: 'TH' } },
    employmentType: p.job_type === 'temporary_employee' ? 'TEMPORARY' : 'FULL_TIME',
    directApply: false,
  };
  if (p.apply_end) ld.validThrough = `${p.apply_end}T23:59:59+07:00`;
  if (p.salary_min || p.salary_max) {
    ld.baseSalary = { '@type': 'MonetaryAmount', currency: 'THB', value: { '@type': 'QuantitativeValue', minValue: p.salary_min || p.salary_max, maxValue: p.salary_max || p.salary_min, unitText: 'MONTH' } };
  }
  if (p.vacancies) ld.totalJobOpenings = p.vacancies;
  return ld;
}

/** Deadline ring: share of the application window already used. */
function deadlineRing(p) {
  let pct = 0;
  let big = '-';
  let small = '';
  if (p.open_status === 'closed') { pct = 100; big = 'ปิด'; small = 'รับสมัครแล้ว'; }
  else if (p.open_status === 'upcoming') { big = String(Math.max(0, Math.round((Date.parse(p.apply_start) - Date.now()) / 86400000))); small = 'วันก่อนเปิด'; }
  else if (p.days_left != null) {
    const total = p.apply_start ? Math.max(1, (Date.parse(p.apply_end) - Date.parse(p.apply_start)) / 86400000) : 30;
    pct = Math.min(100, Math.max(4, Math.round(100 - (p.days_left / total) * 100)));
    big = p.days_left === 0 ? 'วันนี้' : String(p.days_left);
    small = p.days_left === 0 ? 'วันสุดท้าย!' : 'วันก่อนปิดรับ';
  } else { big = '∞'; small = 'ไม่ระบุวันปิด'; }
  return `<div class="ring ring--${STATUS[p.open_status]?.[1] || 'ok'}" style="--p:${pct}" data-countdown="${e(p.apply_end || '')}">
    <div class="ring__inner"><strong>${e(big)}</strong><span>${e(small)}</span></div></div>`;
}

const list = (items, cls = '') => (items?.length ? `<ul class="${cls}">${items.map((x) => `<li>${e(x)}</li>`).join('')}</ul>` : '<p class="muted">ประกาศไม่ได้ระบุ</p>');

export function renderJobPage(p) {
  const [statusLabel, statusTone] = STATUS[p.open_status] || STATUS.open;
  const path = p.url;
  const desc = (p.summary || `${p.position || p.title} ${p.agency || ''} รับสมัครถึง ${thDate(p.apply_end)}`).slice(0, 160);
  const facts = [
    ['💰', 'เงินเดือน', salaryText(p)],
    ['👥', 'อัตราว่าง', p.vacancies ? `${p.vacancies} อัตรา` : 'ตามประกาศ'],
    ['🎓', 'วุฒิ', (p.education_levels || []).map((x) => EDU[x] || x).join(', ') || 'ตามประกาศ'],
    ['📍', 'สถานที่', p.location_text || p.province_name || 'ตามประกาศ'],
    ['📝', 'ภาค ก.', p.kor_required == null ? 'ไม่ระบุ' : p.kor_required ? 'ต้องผ่านภาค ก.' : 'ไม่ต้องใช้'],
    ['🧾', 'ค่าสมัคร', p.fee != null ? `${money(p.fee)} บาท` : 'ตามประกาศ'],
  ];
  const timeline = [
    ['เปิดรับสมัคร', p.apply_start], ['ปิดรับสมัคร', p.apply_end], ['วันสอบ', p.exam_date],
  ];

  const body = `
<article class="job container" data-job-id="${p.id}" data-job='${e(JSON.stringify({ id: p.id, title: p.title, documents: p.documents_required || [], apply_end: p.apply_end, exam_date: p.exam_date }))}'>
  <nav class="crumbs reveal"><a href="/jobs.html">ค้นหางาน</a><span>›</span><span>${e(p.agency || 'ประกาศ')}</span></nav>

  <section class="job-hero glass reveal">
    <div class="job-hero__main">
      <div class="chips">
        <span class="chip chip--${statusTone}"><i class="dot"></i>${statusLabel}</span>
        <span class="chip">${e(p.job_type_label)}</span>
        ${p.province_name ? `<span class="chip">📍 ${e(p.province_name)}</span>` : ''}
      </div>
      <h1 class="job-hero__title">${e(p.position || p.title)}</h1>
      <p class="job-hero__agency">${e(p.agency || '')}${p.ministry ? ` · ${e(p.ministry)}` : ''}</p>
      <p class="job-hero__notice muted">${e(p.title)}</p>
      <div class="job-hero__actions">
        ${p.apply_url ? `<a class="btn btn--primary btn--glow" href="${e(p.apply_url)}" target="_blank" rel="noopener nofollow">สมัครที่เว็บหน่วยงาน ↗</a>` : ''}
        <button class="btn btn--ghost" data-action="save-job" data-id="${p.id}">☆ บันทึกเข้าแผนของฉัน</button>
        <button class="btn btn--ghost btn--icon" data-action="share" aria-label="แชร์">⤴</button>
      </div>
    </div>
    ${deadlineRing(p)}
  </section>

  <section class="facts reveal">
    ${facts.map(([i, k, v]) => `<div class="fact glass"><span class="fact__icon">${i}</span><span class="fact__k">${k}</span><strong class="fact__v">${e(v)}</strong></div>`).join('')}
  </section>

  <div class="job-grid">
    <div class="job-col">
      <section class="card ai-card reveal">
        <header class="ai-card__head"><span class="ai-badge">✦ AI สรุปให้</span><span class="muted small">อ่าน 20 วินาทีแทนอ่าน PDF 20 หน้า</span></header>
        <p class="ai-card__summary">${e(p.summary || 'ยังไม่มีสรุป')}</p>
        ${p.highlights?.length ? `<div class="chips">${p.highlights.map((h) => `<span class="chip chip--ai">${e(h)}</span>`).join('')}</div>` : ''}
        <p class="disclaimer">ข้อมูลสรุปโดย AI โปรดตรวจสอบกับ<a href="${e(p.pdf_url || p.source_url)}" target="_blank" rel="noopener nofollow">ประกาศฉบับจริง</a>ก่อนสมัคร</p>
      </section>

      <section class="card reveal" id="eligibility">
        <h2>คุณสมัครได้ไหม?</h2>
        <div class="elig" data-eligibility>
          <p class="muted">เข้าสู่ระบบและกรอกโปรไฟล์ เพื่อให้ AI เช็คคุณสมบัติให้ทันที</p>
          <a class="btn btn--primary btn--sm" href="/auth.html?next=${encodeURIComponent(path)}">เช็คคุณสมบัติของฉัน</a>
        </div>
      </section>

      <section class="card reveal">
        <h2>คุณสมบัติ</h2>
        <p class="prose">${e(p.qualifications || 'ประกาศไม่ได้ระบุ')}</p>
        ${p.majors?.length ? `<h3>สาขาที่รับ</h3><div class="chips">${p.majors.map((m) => `<span class="chip">${e(m)}</span>`).join('')}</div>` : ''}
      </section>

      <section class="card reveal">
        <h2>เอกสารที่ต้องเตรียม <span class="muted small" data-checklist-progress></span></h2>
        ${p.documents_required?.length
          ? `<ul class="checklist" data-checklist>${p.documents_required.map((d, i) => `<li><label><input type="checkbox" data-idx="${i}"><span>${e(d)}</span></label></li>`).join('')}</ul>`
          : '<p class="muted">ประกาศไม่ได้ระบุ</p>'}
      </section>

      <section class="card reveal">
        <h2>วิธีคัดเลือก & วิชาที่สอบ</h2>
        ${p.selection_method ? `<p class="prose">${e(p.selection_method)}</p>` : ''}
        ${list(p.exam_subjects, 'bullets')}
      </section>
    </div>

    <div class="job-col job-col--side">
      <section class="card reveal">
        <h2>ไทม์ไลน์</h2>
        <ol class="timeline">
          ${timeline.map(([k, d]) => `<li class="${d && d < new Date().toISOString().slice(0, 10) ? 'is-past' : ''}"><span class="timeline__dot"></span><span class="timeline__k">${k}</span><strong>${thDate(d)}</strong></li>`).join('')}
        </ol>
        <button class="btn btn--ghost btn--sm btn--block" data-action="add-calendar">📅 เพิ่มลงปฏิทิน</button>
      </section>

      <section class="card reveal prep-card" id="prep">
        <h2>🎯 เตรียมสอบตำแหน่งนี้</h2>
        <button class="prep-btn" data-action="khor">
          <span class="prep-btn__icon">📝</span>
          <span><strong>ฝึกแนวข้อสอบภาค ข.</strong><small data-khor-status>AI สร้างจากวิชาที่ประกาศนี้สอบ</small></span><span aria-hidden="true">→</span>
        </button>
        <a class="prep-btn" href="/interview.html?posting=${p.id}">
          <span class="prep-btn__icon">🎤</span>
          <span><strong>ซ้อมสัมภาษณ์ภาค ค. กับ AI</strong><small>กรรมการ AI ถามตรงตำแหน่ง ตอบด้วยเสียงได้</small></span><span aria-hidden="true">→</span>
        </a>
      </section>

      <section class="card ask reveal" id="ask">
        <header class="ai-card__head"><span class="ai-badge">✦ ถาม AI เกี่ยวกับประกาศนี้</span></header>
        <div class="ask__log" data-ask-log role="log" tabindex="0" aria-label="บทสนทนากับ AI">
          <div class="bubble bubble--ai">สงสัยอะไรในประกาศนี้ ถามได้เลย เช่น "สมัครทางไหน" หรือ "ต้องใช้เอกสารอะไรบ้าง"</div>
        </div>
        <div class="ask__suggest" data-ask-suggest>
          <button class="chip chip--btn">สมัครทางไหน?</button><button class="chip chip--btn">สอบวิชาอะไรบ้าง?</button><button class="chip chip--btn">จบสาขาอื่นสมัครได้ไหม?</button>
        </div>
        <form class="ask__form" data-ask-form>
          <input name="q" maxlength="300" placeholder="พิมพ์คำถาม..." autocomplete="off" required>
          <button class="btn btn--primary btn--icon" aria-label="ส่ง">➤</button>
        </form>
      </section>

      <section class="card reveal">
        <h2>เอกสารต้นฉบับ</h2>
        ${p.pdf_url || p.pdf_file ? `<button class="btn btn--primary btn--block" data-action="view-pdf" style="margin-bottom:10px">📄 อ่านประกาศฉบับเต็มในหน้านี้</button>` : ''}
        <a class="doc-link" href="${e(p.pdf_url || p.source_url)}" target="_blank" rel="noopener nofollow">
          <span class="doc-link__icon">PDF</span><span><strong>ประกาศรับสมัครฉบับเต็ม</strong><small class="muted">${e(p.source_name || 'แหล่งที่มา')}</small></span>
        </a>
        ${p.source_url && p.pdf_url && p.source_url !== p.pdf_url ? `<a class="small" href="${e(p.source_url)}" target="_blank" rel="noopener nofollow">หน้าประกาศของหน่วยงาน ↗</a>` : ''}
      </section>
    </div>
  </div>
</article>`;

  return pageShell({
    title: `${p.position || p.title} ${p.agency ? `- ${p.agency}` : ''} | สอบติด.ไทย`,
    description: desc,
    path,
    body,
    jsonLd: jobPostingLd(p),
    page: 'job',
  });
}

export const jobPageUrl = (p) => `${config.appUrl}${p.url}`;
