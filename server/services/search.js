import { z } from 'zod';
import { db, isMysql } from '../db.js';
import { haversineKm, todayBangkok } from '../lib/util.js';
import { serializePosting } from './postings.js';

const bool = z.enum(['yes', 'no']).optional();
export const SearchQuery = z.object({
  q: z.string().trim().max(100).optional(),
  province: z.string().regex(/^\d{2}$/).optional(),
  region: z.enum(['central', 'north', 'northeast', 'east', 'west', 'south']).optional(),
  job_type: z.string().max(30).optional(),
  education: z.string().max(20).optional(),
  kor: bool, // yes = requires ภาค ก., no = doesn't
  status: z.enum(['active', 'open', 'closing', 'upcoming', 'closed', 'all']).default('active'),
  salary_min: z.coerce.number().int().min(0).max(200000).optional(),
  lat: z.coerce.number().min(5).max(21).optional(),
  lng: z.coerce.number().min(97).max(106).optional(),
  radius: z.coerce.number().min(10).max(1500).optional(),
  sort: z.enum(['deadline', 'newest', 'salary', 'distance', 'relevance']).optional(),
  page: z.coerce.number().int().min(1).max(500).default(1),
  per_page: z.coerce.number().int().min(1).max(50).default(20),
});

// Whether the ngram FULLTEXT index exists (MySQL yes, MariaDB no). Checked once per process.
let fulltextReady;
async function hasFulltext() {
  if (!isMysql) return false;
  if (fulltextReady === undefined) {
    try {
      const [rows] = await db.raw("SELECT 1 FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'job_postings' AND index_name = 'ft_job_search' LIMIT 1");
      fulltextReady = rows.length > 0;
    } catch { fulltextReady = false; }
  }
  return fulltextReady;
}

function applyFilters(qb, f, today, useFulltext) {
  qb.where('j.status', 'published');
  if (f.province) qb.where('j.province_code', f.province);
  if (f.region) qb.where('p.region', f.region);
  if (f.job_type) qb.where('j.job_type', f.job_type);
  if (f.education) qb.where('j.education_levels', 'like', `%"${f.education.replace(/[^a-z_0-9]/g, '')}"%`);
  if (f.kor === 'yes') qb.where('j.kor_required', true);
  if (f.kor === 'no') qb.where((w) => w.where('j.kor_required', false).orWhereNull('j.kor_required'));
  if (f.salary_min) qb.where('j.salary_max', '>=', f.salary_min);

  const in3 = todayBangkok(3);
  switch (f.status) {
    case 'active': qb.where((w) => w.where('j.apply_end', '>=', today).orWhereNull('j.apply_end')); break;
    case 'open': qb.where((w) => w.where('j.apply_start', '<=', today).orWhereNull('j.apply_start')).where((w) => w.where('j.apply_end', '>', in3).orWhereNull('j.apply_end')); break;
    case 'closing': qb.whereBetween('j.apply_end', [today, in3]); break;
    case 'upcoming': qb.where('j.apply_start', '>', today); break;
    case 'closed': qb.where('j.apply_end', '<', today); break;
    default: break;
  }

  if (f.q) {
    const words = f.q.split(/\s+/).filter(Boolean).slice(0, 5);
    if (useFulltext && f.q.length >= 2) {
      qb.whereRaw('MATCH(j.title, j.agency, j.ministry, j.position, j.location_text) AGAINST (? IN BOOLEAN MODE)', [words.map((w) => `+"${w.replace(/["+\-<>()~*@]/g, '')}"`).join(' ')]);
    } else {
      for (const w of words) {
        const like = `%${w.replace(/[%_]/g, '')}%`;
        qb.where((x) => x.where('j.title', 'like', like).orWhere('j.agency', 'like', like).orWhere('j.ministry', 'like', like).orWhere('j.position', 'like', like).orWhere('j.location_text', 'like', like).orWhere('p.name_th', 'like', like));
      }
    }
  }
}

const LIST_COLUMNS = [
  'j.id', 'j.slug', 'j.title', 'j.agency', 'j.ministry', 'j.position', 'j.job_type', 'j.vacancies', 'j.salary_min', 'j.salary_max',
  'j.education_levels', 'j.majors', 'j.kor_required', 'j.province_code', 'j.location_text', 'j.apply_start', 'j.apply_end', 'j.exam_date',
  'j.fee', 'j.summary', 'j.highlights', 'j.published_at', 'j.district', 'j.geo_source', 'p.name_th as province_name',
  db.raw('COALESCE(j.lat, p.lat) as lat'), db.raw('COALESCE(j.lng, p.lng) as lng'),
];

export async function searchJobs(filters) {
  const f = SearchQuery.parse(filters);
  const today = todayBangkok();
  const base = db('job_postings as j').leftJoin('provinces as p', 'p.code', 'j.province_code');
  applyFilters(base, f, today, await hasFulltext());

  const near = f.lat != null && f.lng != null;
  if (near) {
    // Distance ranking in JS: posting count stays in the low thousands, and this works on MySQL and SQLite.
    const rows = await base.clone().select(LIST_COLUMNS).limit(3000);
    let items = rows
      .map((r) => ({ ...r, distance_km: r.lat == null ? null : Math.round(haversineKm(f.lat, f.lng, Number(r.lat), Number(r.lng))) }))
      .filter((r) => r.distance_km != null && (!f.radius || r.distance_km <= f.radius));
    items.sort((a, b) => a.distance_km - b.distance_km || String(a.apply_end).localeCompare(String(b.apply_end)));
    const total = items.length;
    items = items.slice((f.page - 1) * f.per_page, f.page * f.per_page);
    return { total, page: f.page, per_page: f.per_page, items: items.map((r) => serializePosting(r)) };
  }

  const [{ total }] = await base.clone().count({ total: 'j.id' });
  const q = base.clone().select(LIST_COLUMNS);
  const sort = f.sort || (f.status === 'closed' ? 'newest' : 'deadline');
  if (sort === 'deadline') q.orderByRaw('CASE WHEN j.apply_end IS NULL THEN 1 ELSE 0 END').orderBy('j.apply_end', 'asc');
  else if (sort === 'salary') q.orderBy('j.salary_max', 'desc');
  q.orderBy('j.published_at', 'desc').orderBy('j.id', 'desc');
  const rows = await q.limit(f.per_page).offset((f.page - 1) * f.per_page);
  return { total: Number(total), page: f.page, per_page: f.per_page, items: rows.map((r) => serializePosting(r)) };
}

/** Tests only: forget the cached FULLTEXT check. */
export function resetSearchCache() { fulltextReady = undefined; }
