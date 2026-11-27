// Reminder checks run by jobs/notify.js. Each is idempotent thanks to notification dedupe keys.
import { db, now } from '../db.js';
import { parseJson, todayBangkok } from '../lib/util.js';
import { searchJobs } from './search.js';
import { notify } from './notify.js';

const thShort = (iso) => {
  const m = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const [y, mo, d] = String(iso).slice(0, 10).split('-').map(Number);
  return `${d} ${m[mo - 1]} ${y + 543}`;
};
const toTime = (v) => (v ? Date.parse(`${String(v).replace(' ', 'T')}${String(v).includes('Z') ? '' : 'Z'}`) : 0);

/** New postings that match each saved search since it was last checked. */
export async function checkSavedSearches() {
  let sent = 0;
  for (const s of await db('saved_searches')) {
    const since = Math.max(toTime(s.last_notified_at), toTime(s.created_at));
    const query = { ...parseJson(s.query, {}), status: 'active', sort: 'newest', per_page: 50, page: 1 };
    let fresh = [];
    try { fresh = (await searchJobs(query)).items.filter((p) => toTime(p.published_at) > since); } catch (e) { console.error('saved search', s.id, e.message); }
    if (fresh.length) {
      const first = fresh[0];
      const created = await notify(s.user_id, {
        type: 'new_match',
        title: fresh.length === 1 ? `ประกาศใหม่: ${first.position || first.title}` : `มี ${fresh.length} ประกาศใหม่ตรงกับ "${s.label}"`,
        body: fresh.length === 1 ? `${first.agency || ''} · รับสมัครถึง ${first.apply_end ? thShort(first.apply_end) : 'ตามประกาศ'}` : fresh.slice(0, 3).map((p) => p.position || p.title).join(', '),
        url: fresh.length === 1 ? first.url : `/jobs.html?${new URLSearchParams(Object.entries(parseJson(s.query, {})).filter(([, v]) => v !== '' && v != null))}`,
        dedupe: `match:${s.id}:${fresh.map((p) => p.id).sort().join(',')}`.slice(0, 120),
      });
      if (created) sent++;
    }
    await db('saved_searches').where({ id: s.id }).update({ last_notified_at: now() });
  }
  return sent;
}

/** Saved postings closing in 3 days / tomorrow, and exams in 7 days / tomorrow. */
export async function checkDeadlines() {
  let sent = 0;
  const d1 = todayBangkok(1);
  const d3 = todayBangkok(3);
  const d7 = todayBangkok(7);
  const rows = await db('saved_jobs as s').join('job_postings as j', 'j.id', 's.posting_id').where('j.status', 'published')
    .where((w) => w.whereIn('j.apply_end', [d1, d3]).orWhereIn('j.exam_date', [d1, d7]))
    .select('s.user_id', 'j.id', 'j.slug', 'j.title', 'j.position', 'j.apply_end', 'j.exam_date');
  for (const r of rows) {
    const url = `/jobs/${r.id}-${r.slug}.html`;
    const name = r.position || r.title;
    if (r.apply_end === d1 || r.apply_end === d3) {
      const days = r.apply_end === d1 ? 1 : 3;
      if (await notify(r.user_id, { type: 'closing_soon', title: days === 1 ? `⏰ พรุ่งนี้ปิดรับสมัคร: ${name}` : `⏰ อีก 3 วันปิดรับสมัคร: ${name}`, body: 'อย่าลืมเตรียมเอกสารและสมัครให้ทัน', url, dedupe: `closing:${r.id}:${days}` })) sent++;
    }
    if (r.exam_date === d1 || r.exam_date === d7) {
      const days = r.exam_date === d1 ? 1 : 7;
      if (await notify(r.user_id, { type: 'exam_soon', title: days === 1 ? `📝 พรุ่งนี้สอบแล้ว: ${name}` : `📝 อีก 7 วันสอบ: ${name}`, body: days === 1 ? 'พักผ่อนให้เพียงพอ เตรียมบัตรประชาชนและอุปกรณ์ให้พร้อม สู้ๆ!' : 'ลองทำข้อสอบเสมือนจริงเพื่อวัดความพร้อม', url: days === 1 ? url : '/exam.html', dedupe: `exam:${r.id}:${days}` })) sent++;
    }
  }
  // The user's own target exam date from onboarding.
  for (const p of await db('user_profiles').whereIn('goal_exam_date', [d1, d7]).select('user_id', 'goal_exam_date', 'goal_agency')) {
    const days = String(p.goal_exam_date).slice(0, 10) === d1 ? 1 : 7;
    if (await notify(p.user_id, { type: 'exam_soon', title: days === 1 ? '🎯 พรุ่งนี้วันสอบเป้าหมายของคุณ!' : '🎯 อีก 7 วันถึงวันสอบเป้าหมาย', body: days === 1 ? 'เชื่อมั่นในตัวเอง คุณเตรียมตัวมาดีแล้ว' : 'สัปดาห์สุดท้าย: ทำข้อสอบเสมือนจริงวันละชุด และทบทวนข้อที่เคยผิด', url: '/exam.html', dedupe: `goal-exam:${p.goal_exam_date}:${days}` })) sent++;
  }
  return sent;
}

/** Evening nudge for users whose streak (2+ days) will break if they skip today. */
export async function checkStreaks(hourBangkok) {
  if (hourBangkok < 18 || hourBangkok > 21) return 0;
  const today = todayBangkok();
  const yesterday = todayBangkok(-1);
  let sent = 0;
  for (const s of await db('user_streaks').where('current', '>=', 2).where('last_active_day', yesterday)) {
    if (await notify(s.user_id, { type: 'streak_risk', title: `🔥 streak ${s.current} วันของคุณกำลังจะขาด!`, body: 'ทำข้อสอบแค่ 1 ข้อก็รักษา streak ได้ ใช้เวลาไม่ถึงนาที', url: '/exam.html', dedupe: `streak:${today}` })) sent++;
  }
  return sent;
}
