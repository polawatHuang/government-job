// แนวข้อสอบ v2 สำหรับปี 2567–2569: โครงสร้างแต่ละชุดมาจากการอ่านข้อสอบที่ผู้สอบจำมาของปีนั้นทีละข้อ (ระดับปริญญาตรี)
//   - เงื่อนไขสัญลักษณ์ 2 บรรทัด มีตัวคูณ/ผลบวก ใช้ 1 เงื่อนไขต่อ 5 ข้อ ตอบ 4 แบบ (ทั้งสองจริง/ไม่จริง/ไม่แน่ชัด/ไม่ซ้ำกัน)
//   - เงื่อนไขภาษาเป็นโจทย์จัดลำดับ/จับคู่ 1 สถานการณ์ต่อ 5 ข้อ ตอบ 4 แบบเดียวกัน
//   - อุปมาอุปไมยแบบเลือกคู่ (A : B :: ? : ?) อนุกรมและโจทย์คณิตแบบที่ออกช่วงหลัง
//   - อังกฤษ: บทสนทนาเติมคำ 5 + เติมประโยค 10 + บทอ่าน 2 เรื่อง (อีเมล/ประกาศ และบทความ) เรื่องละ 5
//   - ข้าราชการที่ดี: ลงรายละเอียดตัวบท (ผู้รักษาราชการแทน การตั้งยุบจังหวัด/อำเภอ มาตรฐานทางจริยธรรม 2562 ฯลฯ)
import * as G from './generators.js';
import * as V from './generators-v2.js';
import { ANALOGY_GROUPS, SPELLING, VOCAB, VOCAB_CLUSTERS } from './banks.js';
import { LAWS } from './civil.js';
import { CIVIL_V2 } from './civil-v2.js';
import { DIALOGUES, NOTICES } from './english-v2.js';
import { dealBanks, PAPER_SETS } from './index.js';

// What each year's paper looked like (counts per part, ป.ตรี) — from reading the recollected papers.
export const BLUEPRINTS_V2 = [
  { year: 2567, round: 'e-Exam ชุดที่ 1', level: 2.6, parts: { series: 10, math: 10, symbol: 2, puzzle: 1, analogy: 5, thaiPassages: 2, thaiUsage: 4 } },
  { year: 2567, round: 'e-Exam ชุดที่ 2', level: 2.6, parts: { series: 10, math: 10, symbol: 2, puzzle: 1, analogy: 5, thaiPassages: 2, thaiUsage: 4 } },
  { year: 2567, round: 'Paper & Pencil', level: 2.7, parts: { series: 10, math: 10, symbol: 2, puzzle: 1, analogy: 5, thaiPassages: 2, thaiUsage: 4 } },
  { year: 2568, round: 'Paper & Pencil', level: 2.8, parts: { series: 10, math: 10, symbol: 1, puzzle: 2, analogy: 5, thaiPassages: 2, thaiUsage: 4 } },
  { year: 2569, round: 'Paper & Pencil', level: 2.9, parts: { series: 10, math: 10, symbol: 2, puzzle: 2, analogy: 5, thaiPassages: 1, thaiUsage: 2 } },
];
export const PAPER_NOTE_V2 = (year) => `แนวข้อสอบที่ทีมสอบติด.ไทยแต่งใหม่ตามรูปแบบข้อสอบ ก.พ. ปี ${year} รุ่นปรับปรุงจากการวิเคราะห์ข้อสอบปีนั้น (ไม่ใช่ข้อสอบจริงของสำนักงาน ก.พ.)`;
const ORDER = ['number-series', 'math-problems', 'symbol-logic', 'language-logic', 'analogy', 'thai-reading', 'thai-usage',
  'eng-conversation', 'eng-grammar', 'eng-vocab', 'eng-reading', 'civil-admin-law', 'civil-good-governance', 'civil-admin-procedure', 'civil-tort', 'civil-ethics'];

/** Build the 5 v2 sets. `taken` must contain every hash already in the bank (including the retired v1 rows). */
export function buildPastPapersV2({ hash, taken = new Set() } = {}) {
  const dealt = dealBanks();
  const seen = new Set(taken);
  const all = [];
  const civilNew = Object.fromEntries(LAWS.map((l) => [l.slug, CIVIL_V2.filter((q) => q[0] === l.slug)]));
  const perSet = { 'civil-admin-law': 4, 'civil-good-governance': 3, 'civil-admin-procedure': 1, 'civil-tort': 0, 'civil-ethics': 2 };

  BLUEPRINTS_V2.forEach((bp, b) => {
    const k = PAPER_SETS.findIndex((s) => s.year === bp.year && s.round === bp.round); // the v1 slot this set replaces
    const R = G.rng(`v2-${bp.year}-${bp.round}`);
    const lv = () => Math.max(2, Math.min(3, Math.round(bp.level + (R.next() - 0.5))));
    const items = [];
    const push = (q) => { const h = hash(q.stem, q.choices); if (seen.has(h)) return false; seen.add(h); items.push(q); return true; };
    // Hand-written items reused from the retired v1 slot get a new choice order so their hash differs.
    const pushHand = (slug, [difficulty, stem, choices, answer, explanation]) => {
      for (let t = 0; t < 30; t++) {
        const sh = R.shuffle(choices);
        if (push({ slug, difficulty: Math.max(difficulty, 2), stem, choices: sh, answer_index: sh.indexOf(choices[answer]), explanation })) return;
      }
      throw new Error(`could not place ${stem.slice(0, 40)}`);
    };
    const gen = (n, make) => { let made = 0; for (let t = 0; made < n; t++) { if (t > n * 80) throw new Error(`unique ${bp.year}`); if (push(make())) made++; } };
    const genGroup = (make) => { for (let t = 0; t < 40; t++) { const g = make(); if (g.every((q) => !seen.has(hash(q.stem, q.choices)))) { g.forEach(push); return; } } throw new Error('group'); };
    const p = bp.parts;

    // ---- คิดวิเคราะห์ 50 ----
    gen(Math.round(p.series * 0.6), () => V.series2(R, lv()));
    gen(p.series - Math.round(p.series * 0.6), () => ({ ...G.series(R, 3), difficulty: 3 }));
    gen(Math.round(p.math * 0.7), () => V.math2(R, lv()));
    gen(p.math - Math.round(p.math * 0.7), () => G.mathProblem(R, 3));
    for (let i = 0; i < p.symbol; i++) genGroup(() => V.symbolGroup(R, 3));
    for (let i = 0; i < p.puzzle; i++) genGroup(() => V.puzzleGroup(R, 3));
    gen(p.analogy, () => V.analogyPair(R, lv(), ANALOGY_GROUPS));
    for (const ps of dealt.thaiReading[k].slice(0, p.thaiPassages)) {
      for (const [q, choices, ans, why] of ps.qs) pushHand('thai-reading', [ps.lv, `อ่านข้อความต่อไปนี้แล้วตอบคำถาม\n\n${ps.passage}\n\n${q}`, choices, ans, why]);
    }
    const usage = dealt.thaiUsage[k].slice(0, Math.min(3, p.thaiUsage));
    for (const q of usage) pushHand('thai-usage', q);
    gen(p.thaiUsage - usage.length, () => G.spelling(R, 3, SPELLING));
    // ---- ภาษาอังกฤษ 25 ----
    const dlg = DIALOGUES[b];
    dlg.blanks.forEach(([choices, ans, why], i) => pushHand('eng-conversation', [dlg.lv, `Choose the best option to complete blank (${i + 1}).\n\n${dlg.lines}`, choices, ans, why]));
    for (const q of dealt.grammar[k].slice(0, 8)) pushHand('eng-grammar', q);
    gen(2, () => G.vocab(R, 3, VOCAB, VOCAB_CLUSTERS));
    const notice = NOTICES[b];
    for (const [q, choices, ans, why] of notice.qs) pushHand('eng-reading', [notice.lv, `Read the text and answer the question.\n\n${notice.passage}\n\n${q}`, choices, ans, why]);
    for (const ps of dealt.reading[k]) for (const [q, choices, ans, why] of ps.qs) pushHand('eng-reading', [ps.lv, `Read the passage and answer the question.\n\n${ps.passage}\n\n${q}`, choices, ans, why]);
    // ---- ข้าราชการที่ดี 25 ----
    for (const law of LAWS) {
      for (const q of dealt.civil[law.slug][k]) pushHand(law.slug, q.slice(1));
      gen(1, () => G.civilStatement(R, 3, law));
      for (const q of civilNew[law.slug].slice(b * perSet[law.slug], (b + 1) * perSet[law.slug])) pushHand(law.slug, q.slice(1));
    }

    const counts = { analytic: 0, english: 0, civil: 0 };
    for (const q of items) counts[q.slug.startsWith('eng-') ? 'english' : q.slug.startsWith('civil-') ? 'civil' : 'analytic']++;
    if (counts.analytic !== 50 || counts.english !== 25 || counts.civil !== 25) throw new Error(`v2 ${bp.year} ${bp.round}: ${JSON.stringify(counts)}`);
    items.sort((a, c) => ORDER.indexOf(a.slug) - ORDER.indexOf(c.slug));
    items.forEach((q, i) => { const { group, ...rest } = q; void group; all.push({ ...rest, exam_year: bp.year, exam_round: bp.round, exam_order: i + 1 }); });
  });
  return all;
}

// ================================================================ ปี 2559–2566: ข้อเงื่อนไขรูปแบบข้อสอบจริง
// The papers of these years used the same four fixed answers (ทั้งสองจริง/ไม่จริง/ไม่แน่ชัด/ไม่ซ้ำกัน) with one
// condition (or scenario) per 5 questions. Each set's 10 old-format condition questions are replaced in place.
export const PAPER_NOTE_COND = (year) => `แนวข้อสอบที่ทีมสอบติด.ไทยแต่งใหม่ตามรูปแบบข้อสอบ ก.พ. ปี ${year} ข้อเงื่อนไขปรับเป็นรูปแบบข้อสอบจริง (ไม่ใช่ข้อสอบจริงของสำนักงาน ก.พ.)`;
export const CONDITION_SLUGS = ['symbol-logic', 'language-logic'];
export const CONDITION_FIX_SETS = PAPER_SETS.filter((s) => !BLUEPRINTS_V2.some((b) => b.year === s.year && b.round === s.round));

/** New condition questions for 2559–2566, taking the exam_order slots of the v1 condition questions they replace. */
export function buildConditionFixes({ hash, taken = new Set(), v1Rows }) {
  const seen = new Set(taken);
  const out = [];
  for (const s of CONDITION_FIX_SETS) {
    const slots = v1Rows.filter((r) => r.exam_year === s.year && r.exam_round === s.round && CONDITION_SLUGS.includes(r.slug)).map((r) => r.exam_order).sort((a, b) => a - b);
    if (slots.length !== 10) throw new Error(`${s.year} ${s.round}: expected 10 condition slots, got ${slots.length}`);
    const R = G.rng(`cond-${s.year}-${s.round || 'main'}`);
    const level = Math.max(1, Math.min(3, Math.round(s.level)));
    const fresh = (make) => { for (let t = 0; t < 40; t++) { const g = make(); if (g.every((q) => !seen.has(hash(q.stem, q.choices)))) { g.forEach((q) => seen.add(hash(q.stem, q.choices))); return g; } } throw new Error('condition group'); };
    const qs = [...fresh(() => V.symbolGroup(R, level)), ...fresh(() => V.puzzleGroup(R, level))];
    qs.forEach((q, i) => { const { group, ...rest } = q; void group; out.push({ ...rest, difficulty: Math.max(1, Math.min(3, q.difficulty)), exam_year: s.year, exam_round: s.round, exam_order: slots[i] }); });
  }
  return out;
}
