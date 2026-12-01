// Validated rows for the year sets, shared by the migration, the npm script and the SQL export.
import { QuestionInput, questionHash } from '../../../server/services/questions.js';
import { CATEGORIES } from '../exam-categories.js';
import { QUESTION_BANK } from '../question-bank.js';
import { DEMO_QUESTIONS } from '../demo-questions.js';
import { buildPastPapers, PAPER_LICENSE, PAPER_NOTE, PAPER_SETS } from './index.js';

let cache;
/** Every question validated: schema, 4 distinct choices, known category, unique across the whole bank. */
export function pastPaperRows() {
  if (cache) return cache;
  const slugs = new Set(CATEGORIES.map(([slug]) => slug));
  const taken = new Set([...QUESTION_BANK, ...DEMO_QUESTIONS].map((q) => questionHash(q[2], q[3])));
  const built = buildPastPapers({ hash: questionHash, taken });
  const rows = built.map((q, i) => {
    if (!slugs.has(q.slug)) throw new Error(`ข้อ ${i + 1}: ไม่รู้จักหมวด ${q.slug}`);
    const v = QuestionInput.parse({ stem: q.stem, choices: q.choices, answer_index: q.answer_index, explanation: q.explanation, difficulty: q.difficulty });
    if (!v.explanation) throw new Error(`ข้อ ${i + 1}: ไม่มีคำอธิบายเฉลย`);
    return { ...q, ...v, content_hash: questionHash(v.stem, v.choices) };
  });
  if (new Set(rows.map((r) => r.content_hash)).size !== rows.length) throw new Error('มีข้อสอบซ้ำกันในชุดข้อมูล');
  if (rows.length !== PAPER_SETS.length * 100) throw new Error(`ได้ ${rows.length} ข้อ ควรได้ ${PAPER_SETS.length * 100}`);
  cache = rows;
  return rows;
}

/** Insert the year sets (skips rows already there). Needs exam categories; returns { added } or { skipped: reason }. */
export async function importPastPapers(knex) {
  const cats = Object.fromEntries((await knex('exam_categories').select('id', 'slug')).map((c) => [c.slug, c.id]));
  const rows = pastPaperRows();
  const missing = [...new Set(rows.map((r) => r.slug))].filter((s) => !cats[s]);
  if (missing.length) return { skipped: `ยังไม่มีหมวด ${missing.join(', ')} (รัน npm run seed ก่อน แล้วรัน npm run seed:papers)` };
  const have = new Set(await knex('questions').whereNotNull('exam_year').pluck('content_hash'));
  const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
  const fresh = rows.filter((r) => !have.has(r.content_hash)).map((r) => ({
    category_id: cats[r.slug], difficulty: r.difficulty, stem: r.stem, choices: JSON.stringify(r.choices), answer_index: r.answer_index,
    explanation: r.explanation, source_type: 'manual', source_note: PAPER_NOTE(r.exam_year), license: PAPER_LICENSE, status: 'approved',
    content_hash: r.content_hash, exam_year: r.exam_year, exam_round: r.exam_round, exam_order: r.exam_order, approved_at: now,
  }));
  let added = 0;
  for (let i = 0; i < fresh.length; i += 100) {
    const chunk = fresh.slice(i, i + 100);
    await knex('questions').insert(chunk).onConflict('content_hash').ignore();
    added += chunk.length;
  }
  return { added };
}
