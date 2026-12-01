// Rich LINE messages for น้องติด: swipeable job cards (Flex carousel) and quick-reply chips.
// Flex reference: https://developers.line.biz/en/docs/messaging-api/using-flex-messages/
import { config } from '../config.js';

const BRAND = '#6D28D9';
const thb = (n) => Number(n).toLocaleString('th-TH');
const clip = (s, n) => { const t = String(s || '').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const thaiDate = (iso) => (iso ? new Date(`${iso}T00:00:00+07:00`).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'Asia/Bangkok' }) : null);

/** Countdown badge: urgency colour + friendly text. */
function deadline(daysLeft) {
  if (daysLeft == null) return { text: 'ดูวันปิดรับในประกาศ', color: '#64748B' };
  if (daysLeft < 0) return { text: 'ปิดรับแล้ว', color: '#64748B' };
  if (daysLeft === 0) return { text: '🔥 ปิดรับวันนี้!', color: '#DC2626' };
  if (daysLeft <= 7) return { text: `⏰ เหลือ ${daysLeft} วัน`, color: '#EA580C' };
  return { text: `🗓 เหลือ ${daysLeft} วัน`, color: '#059669' };
}

const row = (icon, text) => ({
  type: 'box', layout: 'baseline', spacing: 'sm',
  contents: [{ type: 'text', text: icon, size: 'sm', flex: 0 }, { type: 'text', text: clip(text, 60) || '-', size: 'sm', color: '#334155', wrap: true, flex: 1 }],
});

/** One job as a Flex bubble with a brand-gradient header. */
export function jobBubble(job) {
  const url = encodeURI(`${config.appUrl}${job.url}`);
  const dl = deadline(job.days_left);
  const salary = job.salary_min || job.salary_max
    ? `${job.salary_min ? thb(job.salary_min) : ''}${job.salary_max && job.salary_max !== job.salary_min ? `${job.salary_min ? ' – ' : ''}${thb(job.salary_max)}` : ''} บาท`
    : null;
  return {
    type: 'bubble', size: 'kilo',
    header: {
      type: 'box', layout: 'vertical', paddingAll: '16px', spacing: 'xs',
      background: { type: 'linearGradient', angle: '135deg', startColor: '#4338CA', endColor: '#DB2777', centerColor: '#7C3AED' },
      contents: [
        { type: 'text', text: clip(job.job_type_label || 'งานราชการ', 24), size: 'xxs', color: '#FFFFFFCC', weight: 'bold' },
        { type: 'text', text: clip(job.position || job.title, 70), size: 'lg', color: '#FFFFFF', weight: 'bold', wrap: true, maxLines: 3 },
      ],
    },
    body: {
      type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: '16px',
      contents: [
        row('🏛', job.agency),
        row('📍', job.province_name || job.location_text || 'หลายพื้นที่'),
        ...(salary ? [row('💰', salary)] : []),
        ...(job.vacancies ? [row('👥', `${thb(job.vacancies)} อัตรา`)] : []),
        { type: 'separator', margin: 'md' },
        {
          type: 'box', layout: 'horizontal', margin: 'md', alignItems: 'center',
          contents: [
            { type: 'text', text: dl.text, size: 'sm', weight: 'bold', color: dl.color, flex: 1 },
            ...(job.apply_end ? [{ type: 'text', text: thaiDate(job.apply_end), size: 'xs', color: '#94A3B8', align: 'end', flex: 0 }] : []),
          ],
        },
      ],
    },
    footer: {
      type: 'box', layout: 'vertical', paddingAll: '12px',
      contents: [{ type: 'button', style: 'primary', color: BRAND, height: 'sm', action: { type: 'uri', label: 'ดูประกาศ ✦ AI สรุป', uri: url } }],
    },
  };
}

/** Carousel of job cards plus a "see all" card. */
export function jobsCarousel(jobs, { query } = {}) {
  const all = encodeURI(`${config.appUrl}/jobs.html${query ? `?q=${encodeURIComponent(query)}` : ''}`);
  const more = {
    type: 'bubble', size: 'kilo',
    body: {
      type: 'box', layout: 'vertical', justifyContent: 'center', alignItems: 'center', spacing: 'md', paddingAll: '24px',
      background: { type: 'linearGradient', angle: '160deg', startColor: '#EEF2FF', endColor: '#FCE7F3' },
      contents: [
        { type: 'text', text: '🔎', size: '3xl', align: 'center' },
        { type: 'text', text: 'ดูงานทั้งหมด', weight: 'bold', size: 'lg', color: BRAND, align: 'center' },
        { type: 'text', text: 'ค้นตามจังหวัด วุฒิ หรือใกล้บ้าน', size: 'xs', color: '#64748B', wrap: true, align: 'center' },
        { type: 'button', style: 'primary', color: BRAND, height: 'sm', margin: 'lg', action: { type: 'uri', label: 'เปิดหน้าค้นหางาน', uri: all } },
      ],
    },
  };
  return {
    type: 'flex',
    altText: `น้องติดเจองาน ${jobs.length} ตำแหน่ง: ${jobs.map((j) => j.position || j.title).slice(0, 3).join(', ')}`.slice(0, 390),
    contents: { type: 'carousel', contents: [...jobs.slice(0, 9).map(jobBubble), more] },
  };
}

/** Chips under the reply: one tap sends the question. */
export function quickReply() {
  const msg = (label, text) => ({ type: 'action', action: { type: 'message', label, text } });
  return {
    items: [
      msg('🔥 งานเปิดใหม่', 'มีงานราชการเปิดรับใหม่อะไรบ้าง'),
      msg('⏰ ใกล้ปิดรับ', 'งานไหนใกล้ปิดรับสมัครบ้าง'),
      msg('🎓 วุฒิ ปวส.', 'มีงานราชการวุฒิ ปวส. ไหม'),
      msg('📝 เตรียมสอบ ภาค ก.', 'สอบภาค ก. ต้องอ่านอะไรบ้าง'),
      { type: 'action', action: { type: 'uri', label: '🧠 ฝึกข้อสอบ', uri: `${config.appUrl}/exam.html` } },
      msg('🙋 คุยกับเจ้าหน้าที่', 'คุยกับเจ้าหน้าที่'),
      msg('✨ เริ่มคุยใหม่', 'เริ่มใหม่'),
    ],
  };
}

/** Turn a handler result (string or { text, jobs, query }) into LINE messages. */
export function toLineMessages(reply) {
  if (!reply) return [];
  const r = typeof reply === 'string' ? { text: reply } : reply;
  const messages = [{ type: 'text', text: String(r.text).slice(0, 4900) }];
  if (r.jobs?.length) messages.push(jobsCarousel(r.jobs, { query: r.query }));
  if (r.chips !== false) messages[messages.length - 1].quickReply = quickReply();
  return messages;
}
