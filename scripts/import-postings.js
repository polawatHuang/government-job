// Load hand-checked recruitment notices (db/seeds/samutprakan-postings.js) as published postings.
//   npm run seed:postings            -> writes to the database in .env
//   npm run seed:postings -- --sql   -> prints MySQL statements for phpMyAdmin instead
// Re-running updates the same notices (matched by the source URL).
import { SAMUT_PRAKAN_POSTINGS } from '../db/seeds/samutprakan-postings.js';
import { sha256, slugify } from '../server/lib/util.js';

const JSON_FIELDS = ['education_levels', 'majors', 'documents_required', 'exam_subjects', 'highlights'];
const rows = SAMUT_PRAKAN_POSTINGS.map((p) => {
  const { source_site, ...r } = p;
  for (const f of JSON_FIELDS) r[f] = JSON.stringify(r[f] || []);
  return { ...r, source_site, source_hash: sha256(p.source_url), slug: slugify(p.position || p.title), status: 'published', ai_confidence: 1 };
});

if (process.argv.includes('--sql')) {
  const q = (v) => (v == null ? 'NULL' : typeof v === 'number' ? String(v) : typeof v === 'boolean' ? (v ? '1' : '0') : `'${String(v).replace(/\\/g, '\\\\').replace(/'/g, "''")}'`);
  const out = [`-- ประกาศรับสมัครที่ตรวจด้วยมือ ${rows.length} รายการ (จังหวัดสมุทรปราการ) รันซ้ำได้: อัปเดตรายการเดิมตามลิงก์ต้นฉบับ`, 'SET NAMES utf8mb4;'];
  for (const r of rows) {
    const { source_site, ...cols } = r;
    const keys = Object.keys(cols);
    out.push(`INSERT INTO job_postings (source_id, ${keys.join(', ')}, published_at, created_at, updated_at)
VALUES ((SELECT id FROM sources WHERE url = ${q(source_site)} LIMIT 1), ${keys.map((k) => q(cols[k])).join(', ')}, NOW(), NOW(), NOW())
ON DUPLICATE KEY UPDATE ${keys.filter((k) => k !== 'source_hash').map((k) => `${k} = VALUES(${k})`).join(', ')}, updated_at = NOW();`);
  }
  console.log(out.join('\n'));
} else {
  const { db, now } = await import('../server/db.js');
  let added = 0, updated = 0;
  for (const r of rows) {
    const { source_site, ...cols } = r;
    const src = await db('sources').where({ url: source_site }).first('id');
    const existing = await db('job_postings').where({ source_hash: cols.source_hash }).first('id');
    const data = { ...cols, source_id: src?.id ?? null, updated_at: now() };
    if (existing) { await db('job_postings').where({ id: existing.id }).update(data); updated++; }
    else { await db('job_postings').insert({ ...data, published_at: now() }); added++; }
  }
  console.log(`ประกาศ: เพิ่มใหม่ ${added} · อัปเดต ${updated}`);
  await db.destroy();
}
