// Validated rows for the year sets, shared by the migration, the npm script and the SQL export.
import { QuestionInput, questionHash } from '../../../server/services/questions.js';
import { CATEGORIES } from '../exam-categories.js';
import { QUESTION_BANK } from '../question-bank.js';
import { DEMO_QUESTIONS } from '../demo-questions.js';
import { buildPastPapers, PAPER_LICENSE, PAPER_NOTE, PAPER_SETS } from './index.js';
import { buildConditionFixes, buildPastPapersV2, BLUEPRINTS_V2, CONDITION_FIX_SETS, CONDITION_SLUGS, PAPER_NOTE_COND, PAPER_NOTE_V2 } from './index-v2.js';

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

let cacheV2;
/** The v2 sets for 2567–2569 (replace the v1 sets of the same year/round), validated like v1. */
export function pastPaperRowsV2() {
  if (cacheV2) return cacheV2;
  const slugs = new Set(CATEGORIES.map(([slug]) => slug));
  const taken = new Set([...[...QUESTION_BANK, ...DEMO_QUESTIONS].map((q) => questionHash(q[2], q[3])), ...pastPaperRows().map((r) => r.content_hash)]);
  const rows = buildPastPapersV2({ hash: questionHash, taken }).map((q, i) => {
    if (!slugs.has(q.slug)) throw new Error(`v2 ข้อ ${i + 1}: ไม่รู้จักหมวด ${q.slug}`);
    const v = QuestionInput.parse({ stem: q.stem, choices: q.choices, answer_index: q.answer_index, explanation: q.explanation, difficulty: q.difficulty });
    if (!v.explanation) throw new Error(`v2 ข้อ ${i + 1}: ไม่มีคำอธิบายเฉลย`);
    return { ...q, ...v, content_hash: questionHash(v.stem, v.choices) };
  });
  if (new Set(rows.map((r) => r.content_hash)).size !== rows.length) throw new Error('v2 มีข้อสอบซ้ำ');
  if (rows.length !== BLUEPRINTS_V2.length * 100) throw new Error(`v2 ได้ ${rows.length} ข้อ`);
  cacheV2 = rows;
  return rows;
}

/** Retire the v1 rows of the years v2 replaces (kept so past attempts still show), then insert v2. */
export async function importPastPapersV2(knex) {
  const cats = Object.fromEntries((await knex('exam_categories').select('id', 'slug')).map((c) => [c.slug, c.id]));
  const rows = pastPaperRowsV2();
  const missing = [...new Set(rows.map((r) => r.slug))].filter((s) => !cats[s]);
  if (missing.length) return { skipped: `ยังไม่มีหมวด ${missing.join(', ')}` };
  let retired = 0;
  for (const bp of BLUEPRINTS_V2) {
    retired += await knex('questions').where({ exam_year: bp.year, exam_round: bp.round, license: PAPER_LICENSE, status: 'approved' })
      .whereNot('source_note', PAPER_NOTE_V2(bp.year)).update({ status: 'retired' });
  }
  const have = new Set(await knex('questions').whereNotNull('exam_year').pluck('content_hash'));
  const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
  const fresh = rows.filter((r) => !have.has(r.content_hash)).map((r) => ({
    category_id: cats[r.slug], difficulty: r.difficulty, stem: r.stem, choices: JSON.stringify(r.choices), answer_index: r.answer_index,
    explanation: r.explanation, source_type: 'manual', source_note: PAPER_NOTE_V2(r.exam_year), license: PAPER_LICENSE, status: 'approved',
    content_hash: r.content_hash, exam_year: r.exam_year, exam_round: r.exam_round, exam_order: r.exam_order, approved_at: now,
  }));
  for (let i = 0; i < fresh.length; i += 100) await knex('questions').insert(fresh.slice(i, i + 100)).onConflict('content_hash').ignore();
  return { added: fresh.length, retired };
}

let cacheCond;
/** 2559–2566: 100 condition questions in the real exam format, replacing the old-format ones in the same slots. */
export function pastPaperRowsCond() {
  if (cacheCond) return cacheCond;
  const v1 = pastPaperRows();
  const taken = new Set([...[...QUESTION_BANK, ...DEMO_QUESTIONS].map((q) => questionHash(q[2], q[3])), ...v1.map((r) => r.content_hash), ...pastPaperRowsV2().map((r) => r.content_hash)]);
  const rows = buildConditionFixes({ hash: questionHash, taken, v1Rows: v1 }).map((q) => {
    const v = QuestionInput.parse({ stem: q.stem, choices: q.choices, answer_index: q.answer_index, explanation: q.explanation, difficulty: q.difficulty });
    return { ...q, ...v, content_hash: questionHash(v.stem, v.choices) };
  });
  if (rows.length !== CONDITION_FIX_SETS.length * 10) throw new Error(`cond ได้ ${rows.length} ข้อ`);
  if (new Set(rows.map((r) => r.content_hash)).size !== rows.length) throw new Error('cond มีข้อซ้ำ');
  cacheCond = rows;
  return rows;
}

/** Retire the old-format condition questions of 2559–2566 (past attempts still open) and insert the new ones. */
export async function importConditionFixes(knex) {
  const cats = Object.fromEntries((await knex('exam_categories').select('id', 'slug')).map((c) => [c.slug, c.id]));
  if (!CONDITION_SLUGS.every((s) => cats[s])) return { skipped: 'ยังไม่มีหมวดเงื่อนไข' };
  const condIds = CONDITION_SLUGS.map((s) => cats[s]);
  let retired = 0;
  for (const s of CONDITION_FIX_SETS) {
    const q = knex('questions').where({ exam_year: s.year, license: PAPER_LICENSE, status: 'approved', source_note: PAPER_NOTE(s.year) }).whereIn('category_id', condIds);
    if (s.round) q.where('exam_round', s.round); else q.whereNull('exam_round');
    retired += await q.update({ status: 'retired' });
  }
  const have = new Set(await knex('questions').whereNotNull('exam_year').pluck('content_hash'));
  const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
  const fresh = pastPaperRowsCond().filter((r) => !have.has(r.content_hash)).map((r) => ({
    category_id: cats[r.slug], difficulty: r.difficulty, stem: r.stem, choices: JSON.stringify(r.choices), answer_index: r.answer_index,
    explanation: r.explanation, source_type: 'manual', source_note: PAPER_NOTE_COND(r.exam_year), license: PAPER_LICENSE, status: 'approved',
    content_hash: r.content_hash, exam_year: r.exam_year, exam_round: r.exam_round, exam_order: r.exam_order, approved_at: now,
  }));
  if (fresh.length) await knex('questions').insert(fresh).onConflict('content_hash').ignore();
  return { added: fresh.length, retired };
}

// ================================================================ ประมวลกฎหมายอาญา (หมวดใหม่) + แนวข้อสอบปี 2570
import { buildPaper2570, criminalPractice, PAPER_NOTE_2570, SET_2570 } from './index-2570.js';
import { CRIMINAL_CATEGORY, CRIMINAL_NOTE, CRIMINAL_SLUG } from './criminal.js';
export const CRIMINAL_BANK_NOTE = 'แนวข้อสอบต้นฉบับโดยทีมงานสอบติด.ไทย หมวดประมวลกฎหมายอาญา ความผิดต่อตำแหน่งหน้าที่ราชการ (ไม่ใช่ข้อสอบจริงของ ก.พ.)';

let cacheCrim;
export function criminalPracticeRows() {
  if (cacheCrim) return cacheCrim;
  cacheCrim = criminalPractice().map(([difficulty, stem, choices, answer_index, explanation]) => {
    const v = QuestionInput.parse({ stem, choices, answer_index, explanation, difficulty });
    return { slug: CRIMINAL_SLUG, ...v, content_hash: questionHash(v.stem, v.choices) };
  });
  return cacheCrim;
}

let cache2570;
export function pastPaperRows2570() {
  if (cache2570) return cache2570;
  const slugs = new Set(CATEGORIES.map(([slug]) => slug));
  const taken = new Set([
    ...[...QUESTION_BANK, ...DEMO_QUESTIONS].map((q) => questionHash(q[2], q[3])),
    ...pastPaperRows().map((r) => r.content_hash), ...pastPaperRowsV2().map((r) => r.content_hash),
    ...pastPaperRowsCond().map((r) => r.content_hash), ...criminalPracticeRows().map((r) => r.content_hash),
  ]);
  const rows = buildPaper2570({ hash: questionHash, taken }).map((q) => {
    if (!slugs.has(q.slug)) throw new Error(`2570: ไม่รู้จักหมวด ${q.slug}`);
    const v = QuestionInput.parse({ stem: q.stem, choices: q.choices, answer_index: q.answer_index, explanation: q.explanation, difficulty: q.difficulty });
    return { ...q, ...v, content_hash: questionHash(v.stem, v.choices) };
  });
  if (rows.length !== 100 || new Set(rows.map((r) => r.content_hash)).size !== 100) throw new Error('2570 ต้องมี 100 ข้อไม่ซ้ำ');
  cache2570 = rows;
  return rows;
}

/** Adds the criminal-law category (on a database that already has categories), its study note, practice questions and the 2570 paper. */
export async function importCriminalAnd2570(knex) {
  const existing = await knex('exam_categories').select('id', 'slug', 'sort');
  if (!existing.length) return { skipped: 'ยังไม่มีหมวดข้อสอบ (npm run seed จะเพิ่มให้)' };
  if (!existing.some((c) => c.slug === CRIMINAL_SLUG)) {
    const [slug, subject, name_th, icon, description] = CRIMINAL_CATEGORY;
    await knex('exam_categories').insert({ slug, subject, name_th, icon, description, sort: Math.max(...existing.map((c) => c.sort || 0)) + 1 }).onConflict('slug').ignore();
  }
  if (await knex.schema.hasTable('study_notes')) {
    const [slug, category_slug, subject, title, summary, body] = CRIMINAL_NOTE;
    const sort = Number((await knex('study_notes').max({ m: 'sort' }).first())?.m || 0) + 1;
    await knex('study_notes').insert({ slug, category_slug, subject, title, summary, body, sort }).onConflict('slug').ignore();
  }
  const cats = Object.fromEntries((await knex('exam_categories').select('id', 'slug')).map((c) => [c.slug, c.id]));
  const have = new Set(await knex('questions').pluck('content_hash'));
  const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
  const practice = criminalPracticeRows().filter((r) => !have.has(r.content_hash)).map((r) => ({
    category_id: cats[CRIMINAL_SLUG], difficulty: r.difficulty, stem: r.stem, choices: JSON.stringify(r.choices), answer_index: r.answer_index,
    explanation: r.explanation, source_type: 'manual', source_note: CRIMINAL_BANK_NOTE, license: PAPER_LICENSE, status: 'approved', content_hash: r.content_hash, approved_at: now,
  }));
  const paper = pastPaperRows2570().filter((r) => !have.has(r.content_hash)).map((r) => ({
    category_id: cats[r.slug], difficulty: r.difficulty, stem: r.stem, choices: JSON.stringify(r.choices), answer_index: r.answer_index,
    explanation: r.explanation, source_type: 'manual', source_note: PAPER_NOTE_2570, license: PAPER_LICENSE, status: 'approved',
    content_hash: r.content_hash, exam_year: r.exam_year, exam_round: r.exam_round, exam_order: r.exam_order, approved_at: now,
  }));
  for (const chunk of [practice, ...[0, 50].map((i) => paper.slice(i, i + 50))]) if (chunk.length) await knex('questions').insert(chunk).onConflict('content_hash').ignore();
  return { practice: practice.length, paper: paper.length };
}
export { SET_2570 };
