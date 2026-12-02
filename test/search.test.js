// Phase 1 search + dashboard on either DB (on MySQL this exercises the ngram FULLTEXT path).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { useTestDb } from './_testdb.js';

await useTestDb('search', { MINIMAX_API_KEY: '' });
const { db } = await import('../server/db.js');
const { searchJobs, resetSearchCache } = await import('../server/services/search.js');
const { isMysql } = await import('../server/db.js');
const { dashboardStats } = await import('../server/services/stats.js');
const { PROVINCES } = await import('../db/seeds/provinces.js');
const { DEMO_POSTINGS } = await import('../db/seeds/demo-postings.js');
const { sha256, slugify, todayBangkok } = await import('../server/lib/util.js');

before(async () => {
  await db.migrate.latest({ directory: path.resolve('db/migrations'), loadExtensions: ['.js'] });
  for (const [code, name_th, name_en, region, lat, lng] of PROVINCES) await db('provinces').insert({ code, name_th, name_en, region, lat, lng });
  let n = 0;
  for (const p of DEMO_POSTINGS) {
    const url = `https://example.test/${n++}`;
    await db('job_postings').insert({
      ...p, slug: slugify(p.title), source_url: url, source_hash: sha256(url), status: 'published',
      apply_start: todayBangkok(p.apply_start), apply_end: todayBangkok(p.apply_end), exam_date: p.exam_date == null ? null : todayBangkok(p.exam_date),
      education_levels: JSON.stringify(p.education_levels), majors: JSON.stringify(p.majors), documents_required: JSON.stringify(p.documents_required),
      exam_subjects: JSON.stringify(p.exam_subjects), highlights: JSON.stringify(p.highlights), published_at: db.fn.now(),
    });
  }
});
after(() => db.destroy());

test('Thai keyword search finds the right postings', async () => {
  const r = await searchJobs({ q: 'คอมพิวเตอร์', status: 'all' });
  assert.equal(r.total, 1);
  assert.match(r.items[0].position, /คอมพิวเตอร์/);
  const agency = await searchJobs({ q: 'สาธารณสุข', status: 'all' });
  assert.equal(agency.total, 2);
  const none = await searchJobs({ q: 'นักบินอวกาศ', status: 'all' });
  assert.equal(none.total, 0);
});

test('filters: status, kor, province, education, salary', async () => {
  const active = await searchJobs({});
  assert.ok(active.items.every((p) => p.open_status !== 'closed'));
  assert.equal((await searchJobs({ status: 'closed' })).total, 1);
  assert.ok((await searchJobs({ status: 'upcoming' })).items.every((p) => p.open_status === 'upcoming'));
  assert.ok((await searchJobs({ kor: 'no', status: 'all' })).items.every((p) => p.kor_required !== true));
  assert.ok((await searchJobs({ province: '50', status: 'all' })).items.every((p) => p.province_code === '50'));
  assert.ok((await searchJobs({ education: 'high_vocational', status: 'all' })).items.every((p) => p.education_levels.includes('high_vocational')));
  assert.ok((await searchJobs({ salary_min: 18000, status: 'all' })).items.every((p) => p.salary_max >= 18000));
});

test('near me sorts by distance', async () => {
  const r = await searchJobs({ lat: 18.79, lng: 98.98, status: 'all' }); // Chiang Mai
  assert.equal(r.items[0].province_code, '50');
  const d = r.items.map((p) => p.distance_km);
  assert.deepEqual(d, [...d].sort((a, b) => a - b));
});

test('dashboard aggregates', async () => {
  const s = await dashboardStats();
  assert.ok(s.kpi.open_now >= 1);
  assert.ok(s.kpi.vacancies > 0);
  assert.ok(s.by_type.length >= 2);
  assert.ok(s.by_region.length >= 3);
  assert.ok(s.top_provinces[0].count >= 1);
});

test('without the ngram index (as on MariaDB), Thai search falls back to LIKE', { skip: !isMysql }, async () => {
  // MySQL 8 has the index (drop it to simulate MariaDB); MariaDB never had it (no ngram parser).
  const [idx] = await db.raw("SHOW INDEX FROM job_postings WHERE Key_name = 'ft_job_search'");
  const had = idx.length > 0;
  if (had) await db.raw('ALTER TABLE job_postings DROP INDEX ft_job_search');
  resetSearchCache();
  try {
    const r = await searchJobs({ q: 'คอมพิวเตอร์', status: 'all' });
    assert.equal(r.total, 1);
    assert.equal((await searchJobs({ q: 'สาธารณสุข', status: 'all' })).total, 2);
  } finally {
    if (had) await db.raw('ALTER TABLE job_postings ADD FULLTEXT ft_job_search (title, agency, ministry, position, location_text) WITH PARSER ngram');
    resetSearchCache();
  }
});
