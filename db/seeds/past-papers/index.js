// แนวข้อสอบ ก.พ. ตามปี: 15 ชุด ชุดละ 100 ข้อ แต่งใหม่ทั้งหมดโดยทีมสอบติด.ไทย
// รูปแบบปัจจุบันของภาค ก.: คิดวิเคราะห์ 50 / ภาษาอังกฤษ 25 / ความรู้และลักษณะการเป็นข้าราชการที่ดี 25
// ระดับความยากไล่ตามปี (ปีหลังยากขึ้น) ข้อคำนวณ/อนุกรม/ตาราง/เงื่อนไข สร้างและคำนวณเฉลยด้วยโปรแกรม
// ข้อที่เขียนด้วยมือแจกให้แต่ละชุดไม่ซ้ำกัน ผลลัพธ์คงที่ทุกครั้งที่สร้าง (seeded)
import * as G from './generators.js';
import { ANALOGY_GROUPS, SPELLING, VOCAB, VOCAB_CLUSTERS } from './banks.js';
import { GRAMMAR } from './english-grammar.js';
import { CONVERSATION } from './english-conversation.js';
import { READING } from './english-reading.js';
import { THAI_READING, THAI_USAGE } from './thai.js';
import { LAWS } from './civil.js';
import { CIVIL_DIRECT } from './civil-direct.js';

export const PAPER_SETS = [
  { year: 2559, round: null, level: 1.5 }, { year: 2560, round: null, level: 1.6 }, { year: 2561, round: null, level: 1.7 },
  { year: 2562, round: null, level: 1.8 }, { year: 2563, round: null, level: 1.9 }, { year: 2564, round: null, level: 2.0 },
  { year: 2565, round: 'ชุดที่ 1', level: 2.0 }, { year: 2565, round: 'ชุดที่ 2', level: 2.1 },
  { year: 2566, round: 'ชุดที่ 1', level: 2.1 }, { year: 2566, round: 'ชุดที่ 2', level: 2.2 },
  { year: 2567, round: 'e-Exam ชุดที่ 1', level: 2.3 }, { year: 2567, round: 'e-Exam ชุดที่ 2', level: 2.3 }, { year: 2567, round: 'Paper & Pencil', level: 2.4 },
  { year: 2568, round: 'Paper & Pencil', level: 2.5 }, { year: 2569, round: 'Paper & Pencil', level: 2.6 },
];
export const PAPER_NOTE = (year) => `แนวข้อสอบที่ทีมสอบติด.ไทยแต่งใหม่ตามรูปแบบข้อสอบ ก.พ. ปี ${year} (ไม่ใช่ข้อสอบจริงของสำนักงาน ก.พ.)`;
export const PAPER_LICENSE = 'ลิขสิทธิ์ของสอบติด.ไทย';
const SUBJECT_ORDER = ['number-series', 'math-problems', 'data-tables', 'symbol-logic', 'language-logic', 'analogy', 'thai-reading', 'thai-usage',
  'eng-grammar', 'eng-vocab', 'eng-conversation', 'eng-reading', 'civil-admin-law', 'civil-good-governance', 'civil-admin-procedure', 'civil-tort', 'civil-ethics'];

const clampLevel = (x) => Math.max(1, Math.min(3, Math.round(x)));

/** Split a bank into one chunk per set: easier items go to earlier (easier) sets, shuffled inside each chunk. */
function deal(R, bank, perSet, diffOf) {
  const sorted = [...bank].map((x, i) => ({ x, i })).sort((a, b) => diffOf(a.x) - diffOf(b.x) || a.i - b.i).map((o) => o.x);
  const need = perSet * PAPER_SETS.length;
  if (sorted.length < need) throw new Error(`bank too small: need ${need}, have ${sorted.length}`);
  const order = PAPER_SETS.map((s, k) => ({ k, level: s.level })).sort((a, b) => a.level - b.level || a.k - b.k);
  const out = Array(PAPER_SETS.length);
  order.forEach(({ k }, rank) => { out[k] = R.shuffle(sorted.slice(rank * perSet, rank * perSet + perSet)); });
  return out;
}

function handItem(R, slug, [difficulty, stem, choices, answer, explanation]) {
  const correct = choices[answer];
  const shuffled = R.shuffle(choices);
  return { slug, difficulty, stem, choices: shuffled, answer_index: shuffled.indexOf(correct), explanation };
}

/**
 * Build every set. `taken` holds content hashes already in the bank (e.g. the starter questions) so nothing repeats.
 * hash(stem, choices) must match server/services/questions.js questionHash.
 */
/** How the hand-written banks are shared out among the 15 sets (deterministic; v2 reuses the slots of the sets it replaces). */
export function dealBanks() {
  const R0 = G.rng('past-papers-v1');
  return {
    grammar: deal(R0, GRAMMAR, 10, (x) => x[0]),
    conversation: deal(R0, CONVERSATION, 5, (x) => x[0]),
    reading: deal(R0, READING, 1, (x) => x.lv),
    thaiReading: deal(R0, THAI_READING, 2, (x) => x.lv),
    thaiUsage: deal(R0, THAI_USAGE, 3, (x) => x[0]),
    civil: Object.fromEntries(LAWS.map((l) => [l.slug, deal(R0, CIVIL_DIRECT.filter((q) => q[0] === l.slug), 2, (x) => x[1])])),
  };
}

export function buildPastPapers({ hash, taken = new Set() } = {}) {
  const dealt = dealBanks();
  const seen = new Set(taken);
  const all = [];

  PAPER_SETS.forEach((set, k) => {
    const R = G.rng(`set-${set.year}-${set.round || 'main'}`);
    const lv = () => clampLevel(set.level + (R.next() - 0.5) * 1.2);
    const items = [];
    const push = (q) => {
      const h = hash(q.stem, q.choices);
      if (seen.has(h)) return false;
      seen.add(h);
      items.push(q);
      return true;
    };
    const gen = (n, make) => { let made = 0; for (let tries = 0; made < n; tries++) { if (tries > n * 60) throw new Error(`could not make unique questions for ${set.year}`); if (push(make())) made++; } };

    // ---- คิดวิเคราะห์ 50 ----
    gen(10, () => G.series(R, lv()));
    gen(9, () => G.mathProblem(R, lv()));
    for (let tries = 0; ; tries++) { const t = G.dataTableSet(R, clampLevel(set.level), set.year); if (t.every((q) => !seen.has(hash(q.stem, q.choices)))) { t.forEach(push); break; } if (tries > 30) throw new Error('table'); }
    gen(5, () => G.symbolLogic(R, lv()));
    gen(5, () => G.languageLogic(R, lv()));
    gen(4, () => G.analogy(R, lv(), ANALOGY_GROUPS));
    for (const p of dealt.thaiReading[k]) {
      for (const [q, choices, ans, why] of p.qs) push(handItem(R, 'thai-reading', [p.lv, `อ่านข้อความต่อไปนี้แล้วตอบคำถาม\n\n${p.passage}\n\n${q}`, choices, ans, why]));
    }
    for (const q of dealt.thaiUsage[k]) push(handItem(R, 'thai-usage', q));
    gen(3, () => G.spelling(R, lv(), SPELLING));
    // ---- ภาษาอังกฤษ 25 ----
    for (const q of dealt.grammar[k]) push(handItem(R, 'eng-grammar', q));
    gen(5, () => G.vocab(R, lv(), VOCAB, VOCAB_CLUSTERS));
    for (const q of dealt.conversation[k]) push(handItem(R, 'eng-conversation', q));
    for (const p of dealt.reading[k]) {
      for (const [q, choices, ans, why] of p.qs) push(handItem(R, 'eng-reading', [p.lv, `Read the passage and answer the question.\n\n${p.passage}\n\n${q}`, choices, ans, why]));
    }
    // ---- ข้าราชการที่ดี 25 ----
    for (const law of LAWS) {
      gen(3, () => G.civilStatement(R, lv(), law));
      for (const q of dealt.civil[law.slug][k]) push(handItem(R, law.slug, q.slice(1)));
    }

    if (items.length !== 100) throw new Error(`set ${set.year} ${set.round || ''} has ${items.length} questions (hand-written duplicates?)`);
    items.sort((a, b) => SUBJECT_ORDER.indexOf(a.slug) - SUBJECT_ORDER.indexOf(b.slug));
    items.forEach((q, i) => all.push({ ...q, exam_year: set.year, exam_round: set.round, exam_order: i + 1 }));
  });
  return all;
}
