import { db } from '../server/db.js';
import { PROVINCES } from './seeds/provinces.js';
import { DEMO_POSTINGS } from './seeds/demo-postings.js';
import { CATEGORIES } from './seeds/exam-categories.js';
import { DEMO_QUESTIONS } from './seeds/demo-questions.js';
import { questionHash } from '../server/services/questions.js';
import { sha256, slugify, todayBangkok } from '../server/lib/util.js';

const demo = process.argv.includes('--demo');

for (const [code, name_th, name_en, region, lat, lng] of PROVINCES) {
  await db('provinces').insert({ code, name_th, name_en, region, lat, lng }).onConflict('code').merge();
}
console.log(`provinces: ${PROVINCES.length}`);

let sort = 0;
for (const [slug, subject, name_th, icon, description] of CATEGORIES) {
  await db('exam_categories').insert({ slug, subject, name_th, icon, description, sort: sort++ }).onConflict('slug').merge();
}
console.log(`exam categories: ${CATEGORIES.length}`);

// แนวข้อสอบตามปี (15 ชุด × 100 ข้อ): added here too, because migration 015 skips a database that had no categories yet.
{
  const { importPastPapers, importPastPapersV2, importConditionFixes, importCriminalAnd2570 } = await import('./seeds/past-papers/rows.js');
  const r = await importPastPapers(db);
  console.log(r.skipped ? `past papers: ${r.skipped}` : `past papers: ${r.added} new`);
  const r2 = await importPastPapersV2(db);
  console.log(r2.skipped ? `past papers v2: ${r2.skipped}` : `past papers v2: ${r2.added} new, ${r2.retired} retired`);
  const r3 = await importConditionFixes(db);
  console.log(r3.skipped ? `condition format: ${r3.skipped}` : `condition format: ${r3.added} new, ${r3.retired} retired`);
  const r4 = await importCriminalAnd2570(db);
  console.log(r4.skipped ? `criminal law + 2570: ${r4.skipped}` : `criminal law + 2570: ${r4.practice} practice, ${r4.paper} paper`);
}

if (!(await db('sources').where({ type: 'manual' }).first())) {
  await db('sources').insert({ name: 'เพิ่มโดยผู้ดูแลระบบ', type: 'manual', enabled: true });
  console.log('source: manual');
}

if (demo) {
  // Local-development sample data only. Every title is prefixed so it can never pass as a real notice.
  const source = await db('sources').where({ type: 'manual' }).first();
  let n = 0;
  for (const p of DEMO_POSTINGS) {
    const url = `https://example.test/demo/${n}`;
    const row = {
      ...p,
      title: `[ข้อมูลตัวอย่าง] ${p.title}`,
      slug: slugify(p.title),
      source_id: source.id,
      source_url: url,
      source_hash: sha256(url),
      status: 'published',
      apply_start: todayBangkok(p.apply_start),
      apply_end: todayBangkok(p.apply_end),
      exam_date: p.exam_date == null ? null : todayBangkok(p.exam_date),
      education_levels: JSON.stringify(p.education_levels),
      majors: JSON.stringify(p.majors),
      documents_required: JSON.stringify(p.documents_required),
      exam_subjects: JSON.stringify(p.exam_subjects),
      highlights: JSON.stringify(p.highlights),
      ai_confidence: 0.9,
      published_at: db.fn.now(),
    };
    await db('job_postings').insert(row).onConflict('source_hash').merge();
    n++;
  }
  console.log(`demo postings: ${n}`);

  const cats = Object.fromEntries((await db('exam_categories').select('id', 'slug')).map((c) => [c.slug, c.id]));
  for (const [slug, difficulty, stem, choices, answer_index, explanation] of DEMO_QUESTIONS) {
    await db('questions').insert({
      category_id: cats[slug], difficulty, stem, choices: JSON.stringify(choices), answer_index, explanation,
      source_type: 'manual', source_note: 'ตัวอย่างสำหรับพัฒนาระบบ', status: 'approved', ai_verified: null,
      content_hash: questionHash(stem, choices), approved_at: db.fn.now(),
    }).onConflict('content_hash').ignore();
  }
  console.log(`demo questions: ${DEMO_QUESTIONS.length}`);
}

await db.destroy();
