// Load the curated starter question bank into the database (safe to re-run: duplicates are skipped).
//   npm run seed:questions            -> writes to the database in .env
//   npm run seed:questions -- --sql   -> prints MySQL INSERTs for phpMyAdmin instead
import { QUESTION_BANK, BANK_NOTE } from '../db/seeds/question-bank.js';
import { CATEGORIES } from '../db/seeds/exam-categories.js';
import { QuestionInput, questionHash } from '../server/services/questions.js';

const slugs = new Set(CATEGORIES.map(([slug]) => slug));
const rows = QUESTION_BANK.map(([slug, difficulty, stem, choices, answer_index, explanation], i) => {
  if (!slugs.has(slug)) throw new Error(`ข้อ ${i + 1}: ไม่รู้จักหมวด ${slug}`);
  const q = QuestionInput.parse({ stem, choices, answer_index, explanation, difficulty });
  return { slug, ...q, content_hash: questionHash(q.stem, q.choices) };
});
const hashes = new Set(rows.map((r) => r.content_hash));
if (hashes.size !== rows.length) throw new Error('มีข้อสอบซ้ำกันในชุดข้อมูล');

if (process.argv.includes('--sql')) {
  const q = (v) => (v == null ? 'NULL' : `'${String(v).replace(/\\/g, '\\\\').replace(/'/g, "''")}'`);
  const out = [
    `-- คลังข้อสอบตั้งต้น ${rows.length} ข้อ: ${BANK_NOTE}`,
    '-- วางใน phpMyAdmin → SQL แล้วกด Go (MySQL/MariaDB) รันซ้ำได้ ข้อที่มีแล้วจะถูกข้าม',
    'SET NAMES utf8mb4;',
  ];
  for (const r of rows) {
    out.push(`INSERT IGNORE INTO questions (category_id, difficulty, stem, choices, answer_index, explanation, source_type, source_note, status, content_hash, approved_at, created_at)
SELECT id, ${r.difficulty}, ${q(r.stem)}, ${q(JSON.stringify(r.choices))}, ${r.answer_index}, ${q(r.explanation)}, 'manual', ${q(BANK_NOTE)}, 'approved', ${q(r.content_hash)}, NOW(), NOW() FROM exam_categories WHERE slug = ${q(r.slug)};`);
  }
  console.log(out.join('\n'));
} else {
  const { db, now } = await import('../server/db.js');
  const cats = Object.fromEntries((await db('exam_categories').select('id', 'slug')).map((c) => [c.slug, c.id]));
  const missing = [...new Set(rows.map((r) => r.slug))].filter((s) => !cats[s]);
  if (missing.length) { console.error(`ยังไม่มีหมวด ${missing.join(', ')} ในฐานข้อมูล รัน npm run seed ก่อน`); process.exit(1); }
  let added = 0;
  for (const r of rows) {
    const inserted = await db('questions').insert({
      category_id: cats[r.slug], difficulty: r.difficulty, stem: r.stem, choices: JSON.stringify(r.choices), answer_index: r.answer_index,
      explanation: r.explanation, source_type: 'manual', source_note: BANK_NOTE, status: 'approved', content_hash: r.content_hash, approved_at: now(),
    }).onConflict('content_hash').ignore();
    if (inserted?.length && inserted[0]) added++;
  }
  const [{ n }] = await db('questions').where({ status: 'approved' }).count({ n: '*' });
  console.log(`นำเข้าข้อสอบ: เพิ่มใหม่ ${added} ข้อ (ข้ามที่มีแล้ว) · ข้อสอบพร้อมใช้ทั้งหมด ${n} ข้อ`);
  await db.destroy();
}
