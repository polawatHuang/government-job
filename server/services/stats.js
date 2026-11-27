import { db } from '../db.js';
import { todayBangkok } from '../lib/util.js';
import { JOB_TYPES } from './postings.js';

const REGION_TH = { central: 'ภาคกลาง', north: 'ภาคเหนือ', northeast: 'ภาคอีสาน', east: 'ภาคตะวันออก', west: 'ภาคตะวันตก', south: 'ภาคใต้' };

/** Aggregate numbers for the public dashboard. */
export async function dashboardStats() {
  const today = todayBangkok();
  const in7 = todayBangkok(7);
  const weekAgo = todayBangkok(-7);
  const pub = () => db('job_postings as j').where('j.status', 'published');
  const active = () => pub().where((w) => w.where('j.apply_end', '>=', today).orWhereNull('j.apply_end'));
  const num = async (q, col = 'j.id', fn = 'count') => Number((await q[fn]({ v: col }).first())?.v || 0);

  const [openNow, closingWeek, vacancies, newThisWeek, upcoming, totalPublished] = await Promise.all([
    num(active().where((w) => w.where('j.apply_start', '<=', today).orWhereNull('j.apply_start'))),
    num(pub().whereBetween('j.apply_end', [today, in7])),
    num(active(), 'j.vacancies', 'sum'),
    num(pub().where('j.published_at', '>=', `${weekAgo} 00:00:00`)),
    num(pub().where('j.apply_start', '>', today)),
    num(pub()),
  ]);

  const byType = (await active().select('j.job_type').count({ n: 'j.id' }).groupBy('j.job_type'))
    .map((r) => ({ key: r.job_type || 'other', label: JOB_TYPES[r.job_type] || 'อื่นๆ', count: Number(r.n) }))
    .sort((a, b) => b.count - a.count);

  const byRegion = (await active().join('provinces as p', 'p.code', 'j.province_code').select('p.region').count({ n: 'j.id' }).groupBy('p.region'))
    .map((r) => ({ key: r.region, label: REGION_TH[r.region] || r.region, count: Number(r.n) }))
    .sort((a, b) => b.count - a.count);

  const topProvinces = (await active().join('provinces as p', 'p.code', 'j.province_code')
    .select('p.code', 'p.name_th').count({ n: 'j.id' }).sum({ v: 'j.vacancies' }).groupBy('p.code', 'p.name_th').orderBy('n', 'desc').limit(10))
    .map((r) => ({ code: r.code, label: r.name_th, count: Number(r.n), vacancies: Number(r.v || 0) }));

  const byProvince = (await active().whereNotNull('j.province_code').select('j.province_code').count({ n: 'j.id' }).groupBy('j.province_code'))
    .map((r) => ({ code: r.province_code, count: Number(r.n) }));

  const topMinistries = (await active().whereNotNull('j.ministry').select('j.ministry').count({ n: 'j.id' }).groupBy('j.ministry').orderBy('n', 'desc').limit(8))
    .map((r) => ({ label: r.ministry, count: Number(r.n) }));

  // Postings published per month over the last 6 months.
  const sixMonthsAgo = todayBangkok(-183).slice(0, 7);
  const months = await pub().whereNotNull('j.published_at').select('j.published_at');
  const monthly = {};
  for (const { published_at } of months) {
    const m = String(published_at).slice(0, 7);
    if (m >= sixMonthsAgo) monthly[m] = (monthly[m] || 0) + 1;
  }

  const upcomingExams = await pub().where('j.exam_date', '>=', today).orderBy('j.exam_date').limit(8)
    .select('j.id', 'j.slug', 'j.title', 'j.agency', 'j.exam_date');

  const closingSoon = await pub().whereBetween('j.apply_end', [today, in7]).orderBy('j.apply_end').limit(8)
    .select('j.id', 'j.slug', 'j.title', 'j.agency', 'j.apply_end', 'j.vacancies');

  return {
    generated_at: new Date().toISOString(),
    today,
    kpi: { open_now: openNow, closing_7d: closingWeek, vacancies, new_7d: newThisWeek, upcoming, total_published: totalPublished },
    by_type: byType,
    by_region: byRegion,
    top_provinces: topProvinces,
    by_province: byProvince,
    top_ministries: topMinistries,
    monthly: Object.entries(monthly).sort().map(([month, count]) => ({ month, count })),
    upcoming_exams: upcomingExams,
    closing_soon: closingSoon,
  };
}
