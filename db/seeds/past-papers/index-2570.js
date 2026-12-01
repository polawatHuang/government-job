// แนวข้อสอบปี 2570 ตามโครงสร้างใหม่ (ระดับปริญญาตรี) 1 ชุด 100 ข้อ
// คิดวิเคราะห์ 50: อนุกรม 5 · คณิตพื้นฐาน 5 · ตาราง 5 · โอเปอเรต 5 · เงื่อนไขสัญลักษณ์ 10 · เงื่อนไขภาษา 5 · อุปมาอุปไมย 5 · เรียงลำดับข้อความ 5 · อ่านจับใจความ 5
// อังกฤษ 25: Conversation 5 · Vocabulary 5 · Grammar 5 · Reading 10 (อีเมล 5 + บทความ 5)
// ข้าราชการที่ดี 25: ระเบียบบริหารฯ 6 · บ้านเมืองที่ดี 5 · วิธีปฏิบัติฯ 4 · ประมวลกฎหมายอาญา 4 · ละเมิด 3 · มาตรฐานจริยธรรม 3
import * as G from './generators.js';
import * as V from './generators-v2.js';
import { ANALOGY_GROUPS, VOCAB, VOCAB_CLUSTERS } from './banks.js';
import { CRIMINAL_QUESTIONS, CRIMINAL_SLUG } from './criminal.js';
import { CIVIL_2570, DIALOGUE_2570, ENGLISH_TEXTS_2570, GRAMMAR_2570, ORDERING, THAI_PASSAGES_2570 } from './y2570.js';

export const SET_2570 = { year: 2570, round: 'โครงสร้างใหม่', level: 3 };
export const PAPER_NOTE_2570 = 'แนวข้อสอบที่ทีมสอบติด.ไทยแต่งใหม่ตามโครงสร้างข้อสอบ ก.พ. ภาค ก. ปี 2570 ที่ประมาณการจากแนวโน้มปี 2568–2569 (ไม่ใช่ข้อสอบจริงของสำนักงาน ก.พ.)';
/** The last 4 criminal-law questions go into the 2570 paper; the rest are the practice bank of the new category. */
export const CRIMINAL_FOR_2570 = 4;
export const criminalPractice = () => CRIMINAL_QUESTIONS.slice(0, CRIMINAL_QUESTIONS.length - CRIMINAL_FOR_2570);
const ORDER = ['number-series', 'math-problems', 'data-tables', 'symbol-logic', 'language-logic', 'analogy', 'thai-usage', 'thai-reading',
  'eng-conversation', 'eng-vocab', 'eng-grammar', 'eng-reading', 'civil-admin-law', 'civil-good-governance', 'civil-admin-procedure', CRIMINAL_SLUG, 'civil-tort', 'civil-ethics'];

export function buildPaper2570({ hash, taken = new Set() }) {
  const R = G.rng('paper-2570');
  const seen = new Set(taken);
  const items = [];
  const push = (q, part) => { const h = hash(q.stem, q.choices); if (seen.has(h)) return false; seen.add(h); items.push({ ...q, part }); return true; };
  const gen = (n, make, part) => { let made = 0; for (let t = 0; made < n; t++) { if (t > n * 80) throw new Error(`2570 ${part}`); if (push(make(), part)) made++; } };
  const group = (make, part) => { for (let t = 0; t < 40; t++) { const g = make(); if (g.every((q) => !seen.has(hash(q.stem, q.choices)))) { g.forEach((q) => { const { group: _g, ...rest } = q; push(rest, part); }); return; } } throw new Error(part); };
  const hand = (slug, [difficulty, stem, choices, answer, explanation], part) => {
    for (let t = 0; t < 30; t++) { const sh = R.shuffle(choices); if (push({ slug, difficulty, stem, choices: sh, answer_index: sh.indexOf(choices[answer]), explanation }, part)) return; }
    throw new Error(`hand ${stem.slice(0, 30)}`);
  };
  const lv = () => R.pick([2, 3, 3]);
  // ---- คิดวิเคราะห์ 50 ----
  gen(3, () => V.series2(R, 3), 'series');
  gen(2, () => ({ ...G.series(R, 3), difficulty: 3 }), 'series');
  gen(5, () => { for (;;) { const q = V.math2(R, 3); if (!/A\*B|A#B/.test(q.stem)) return q; } }, 'math');
  for (let t = 0; ; t++) { const tbl = G.dataTableSet(R, 3, SET_2570.year); if (tbl.every((q) => !seen.has(hash(q.stem, q.choices)))) { tbl.forEach((q) => push(q, 'table')); break; } if (t > 30) throw new Error('table'); }
  gen(5, () => V.operation(R, 3), 'operation');
  group(() => V.symbolGroup(R, 3), 'symbol');
  group(() => V.symbolGroup(R, 3), 'symbol');
  group(() => V.puzzleGroup(R, 3), 'puzzle');
  gen(5, () => V.analogyPair(R, lv(), ANALOGY_GROUPS), 'analogy');
  for (const it of ORDERING) { for (let t = 0; ; t++) { if (push(V.ordering(R, it), 'ordering')) break; if (t > 20) throw new Error('ordering'); } }
  for (const ps of THAI_PASSAGES_2570) for (const [q, c, a, w] of ps.qs) hand('thai-reading', [ps.lv, `อ่านข้อความต่อไปนี้แล้วตอบคำถาม\n\n${ps.passage}\n\n${q}`, c, a, w], 'reading');
  // ---- อังกฤษ 25 ----
  DIALOGUE_2570.blanks.forEach(([c, a, w], i) => hand('eng-conversation', [3, `Choose the best option to complete blank (${i + 1}).\n\n${DIALOGUE_2570.lines}`, c, a, w], 'conversation'));
  gen(5, () => G.vocab(R, 3, VOCAB, VOCAB_CLUSTERS), 'vocab');
  for (const q of GRAMMAR_2570) hand('eng-grammar', q, 'grammar');
  for (const t of ENGLISH_TEXTS_2570) for (const [q, c, a, w] of t.qs) hand('eng-reading', [t.lv, `Read the text and answer the question.\n\n${t.passage}\n\n${q}`, c, a, w], 'eng-reading');
  // ---- ข้าราชการที่ดี 25 ----
  for (const q of CIVIL_2570) hand(q[0], q.slice(1), 'civil');
  for (const q of CRIMINAL_QUESTIONS.slice(-CRIMINAL_FOR_2570)) hand(CRIMINAL_SLUG, q, 'criminal');

  const n = (pred) => items.filter(pred).length;
  const counts = { analytic: n((q) => !q.slug.startsWith('eng-') && !q.slug.startsWith('civil-')), english: n((q) => q.slug.startsWith('eng-')), civil: n((q) => q.slug.startsWith('civil-')) };
  if (counts.analytic !== 50 || counts.english !== 25 || counts.civil !== 25) throw new Error(`2570: ${JSON.stringify(counts)}`);
  items.sort((a, b) => ORDER.indexOf(a.slug) - ORDER.indexOf(b.slug));
  return items.map(({ part, ...q }, i) => ({ ...q, part, exam_year: SET_2570.year, exam_round: SET_2570.round, exam_order: i + 1 }));
}
