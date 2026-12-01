// แนวข้อสอบตามปี: re-solve every generated question with an independent method (not the generator's code)
// and check that exactly one choice is right. Hand-written items are checked for structure and uniqueness.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pastPaperRows } from '../db/seeds/past-papers/rows.js';
import { PAPER_SETS } from '../db/seeds/past-papers/index.js';

const rows = pastPaperRows();
const num = (s) => { const m = String(s).match(/-?\d[\d,]*(\.\d+)?/); return m ? Number(m[0].replace(/,/g, '')) : NaN; };
const correct = (r) => r.choices[r.answer_index];

test('15 sets × 100 questions, 50/25/25 per subject, ordered 1..100', () => {
  assert.equal(rows.length, 1500);
  for (const s of PAPER_SETS) {
    const set = rows.filter((r) => r.exam_year === s.year && r.exam_round === s.round);
    assert.equal(set.length, 100, `${s.year} ${s.round}`);
    assert.deepEqual(set.map((r) => r.exam_order), [...Array(100)].map((_, i) => i + 1));
    const eng = set.filter((r) => r.slug.startsWith('eng-')).length;
    const civ = set.filter((r) => r.slug.startsWith('civil-')).length;
    assert.deepEqual([100 - eng - civ, eng, civ], [50, 25, 25], `${s.year} ${s.round}`);
  }
});

test('every question has 4 distinct choices, a valid key and an explanation; no stem repeats inside a set', () => {
  for (const r of rows) {
    assert.equal(new Set(r.choices).size, 4, r.stem);
    assert.ok(r.answer_index >= 0 && r.answer_index <= 3);
    assert.ok(r.explanation && r.explanation.length > 5, r.stem);
  }
  for (const s of PAPER_SETS) {
    const stems = rows.filter((r) => r.exam_year === s.year && r.exam_round === s.round).map((r) => `${r.stem}|${r.choices.join('|')}`);
    assert.equal(new Set(stems).size, stems.length);
  }
});

// ---------------------------------------------------------------- อนุกรม: brute-force pattern families
function predictions(t) {
  const out = new Set();
  const n = t.length;
  const d = t.slice(1).map((x, i) => x - t[i]);
  const allEq = (a) => a.every((x) => x === a[0]);
  if (allEq(d)) out.add(t[n - 1] + d[0]);
  const d2 = d.slice(1).map((x, i) => x - d[i]);
  if (allEq(d2)) out.add(t[n - 1] + d[d.length - 1] + d2[0]);
  if (t.every((x) => x !== 0)) { const r = t.slice(1).map((x, i) => x / t[i]); if (allEq(r)) out.add(t[n - 1] * r[0]); }
  for (const m of [2, 3]) { const c = t[1] - t[0] * m; if (t.slice(1).every((x, i) => x === t[i] * m + c)) out.add(t[n - 1] * m + c); }
  if (t.slice(2).every((x, i) => x === t[i] + t[i + 1])) out.add(t[n - 1] + t[n - 2]);
  const odd = t.filter((_, i) => i % 2 === 0); const even = t.filter((_, i) => i % 2 === 1);
  const nextOf = (a) => { const dd = a.slice(1).map((x, i) => x - a[i]); return dd.length && dd.every((x) => x === dd[0]) ? a[a.length - 1] + dd[0] : null; };
  const nx = n % 2 === 0 ? nextOf(odd) : nextOf(even);
  if (nx != null && nextOf(odd) != null && nextOf(even) != null) out.add(nx);
  for (let s = 0; s <= 30; s++) { const c = t[0] - s * s; if (t.every((x, i) => x === (s + i) ** 2 + c)) out.add((s + n) ** 2 + c); }
  if (d.every((x) => x !== 0)) { const rr = d.slice(1).map((x, i) => x / d[i]); if (allEq(rr)) out.add(t[n - 1] + d[d.length - 1] * rr[0]); }
  if (t.every((x) => x !== 0) && t.slice(1).every((x, i) => x === t[i] * (i + 1))) out.add(t[n - 1] * n);
  const primes = [2, 3, 5, 7, 11, 13, 17, 19, 23];
  for (let off = 0; off < 3; off++) if (d.every((x, i) => x === primes[i + off])) out.add(t[n - 1] + primes[d.length + off]);
  if (n % 2 === 1 && t.every((x, i) => i % 2 === 0 || x === 2 * t[i - 1])) out.add(2 * t[n - 1]);
  return out;
}

test('อนุกรม: the key follows a rule, and no other choice does', () => {
  const qs = rows.filter((r) => r.slug === 'number-series');
  assert.equal(qs.length, 150);
  for (const r of qs) {
    const terms = r.stem.split('\n')[0].replace(/,\s*\.\.\.$/, '').split(/,\s+/).map(num);
    const p = predictions(terms);
    assert.ok(p.has(num(correct(r))), `key not predicted: ${r.stem} → ${correct(r)}`);
    for (const c of r.choices) if (c !== correct(r)) assert.ok(!p.has(num(c)), `second answer ${c}: ${r.stem}`);
  }
});

// ---------------------------------------------------------------- โจทย์คณิต: re-compute from the wording
const N = (s) => num(s);
const SOLVERS = [
  [/ซื้อ.+มาราคา ([\d,]+) บาท ต้องการกำไร (\d+)%/, (m) => N(m[1]) * (100 + N(m[2])) / 100],
  [/ราคา ([\d,]+) บาท ลดราคา (\d+)% แล้วลดอีก (\d+)%/, (m) => N(m[1]) * (100 - N(m[2])) / 100 * (100 - N(m[3])) / 100],
  [/เสร็จใน (\d+) วัน .+เสร็จใน (\d+) วัน/, (m) => (N(m[1]) * N(m[2])) / (N(m[1]) + N(m[2]))],
  [/ความเร็ว (\d+) กม\.\/ชม\. และขับกลับ.+ความเร็ว (\d+) กม/, (m) => (2 * N(m[1]) * N(m[2])) / (N(m[1]) + N(m[2]))],
  [/นักเรียน (\d+) คน มีคะแนนเฉลี่ย (\d+) .+ได้ (\d+) คะแนน/, (m) => (N(m[1]) * N(m[2]) + N(m[3])) / (N(m[1]) + 1)],
  [/แบ่งเงิน ([\d,]+) บาท .+อัตราส่วน (\d+) : (\d+) : (\d+)/, (m) => N(m[1]) * N(m[3]) / (N(m[2]) + N(m[3]) + N(m[4]))],
  [/ฝากเงิน ([\d,]+) บาท .+ (\d+)% ต่อปี เป็นเวลา (\d+) ปี/, (m) => N(m[1]) * N(m[2]) * N(m[3]) / 100],
  [/ปีที่แล้ว.+ ([\d,]+) คน ปีนี้มี ([\d,]+) คน/, (m) => Math.abs(N(m[2]) - N(m[1])) / N(m[1]) * 100],
  [/พ่ออายุเป็น (\d+) เท่าของลูก ซึ่งอายุ (\d+) ปี อีก (\d+) ปี/, (m) => N(m[1]) * N(m[2]) + N(m[2]) + 2 * N(m[3])],
  [/ความเร็ว (\d+) กม\.\/ชม\. เป็นเวลา (\d+) นาที/, (m) => N(m[1]) * N(m[2]) / 60],
  [/ปากกา (\d+) ด้ามและดินสอ (\d+) แท่ง จ่าย (\d+) บาท ถ้าปากกาด้ามละ (\d+) บาท/, (m) => (N(m[3]) - N(m[1]) * N(m[4])) / N(m[2])],
  [/มี (\d+) คน เป็นผู้หญิง (\d+)%/, (m) => N(m[1]) - N(m[1]) * N(m[2]) / 100],
];
test('โจทย์คณิต: recomputing from the question text gives the key, and only the key', () => {
  const qs = rows.filter((r) => r.slug === 'math-problems');
  assert.equal(qs.length, 135);
  for (const r of qs) {
    const hit = SOLVERS.find(([re]) => re.test(r.stem));
    assert.ok(hit, `no solver for: ${r.stem}`);
    const ans = hit[1](r.stem.match(hit[0]));
    assert.ok(Number.isInteger(Math.round(ans * 1000) / 1000));
    assert.equal(num(correct(r)), ans, r.stem);
    assert.equal(r.choices.filter((c) => num(c) === ans).length, 1, r.stem);
  }
});

// ---------------------------------------------------------------- ตาราง: re-read the table
test('ตาราง: answers recomputed from the printed table', () => {
  const qs = rows.filter((r) => r.slug === 'data-tables');
  assert.equal(qs.length, 75);
  for (const r of qs) {
    const lines = r.stem.split('\n');
    const header = lines.find((l) => l.startsWith('รายการ |')).split(' | ').slice(1).map(Number);
    const data = lines.filter((l) => /^\S.* \| [\d,]+ \| [\d,]+ \| [\d,]+$/.test(l) && !l.startsWith('รายการ')).map((l) => { const p = l.split(' | '); return { name: p[0], v: p.slice(1).map(num) }; });
    assert.equal(data.length, 4);
    const q = lines[lines.length - 1];
    const col = (y) => header.indexOf(y);
    let m;
    if ((m = q.match(/ผลรวมของทุกรายการในปี (\d+)/))) assert.equal(num(correct(r)), data.reduce((s, d) => s + d.v[col(+m[1])], 0));
    else if (/เพิ่มขึ้นมากที่สุด/.test(q)) { const inc = data.map((d) => d.v[2] - d.v[0]); assert.equal(correct(r), data[inc.indexOf(Math.max(...inc))].name); assert.equal(inc.filter((x) => x === Math.max(...inc)).length, 1); }
    else if ((m = q.match(/^(.+) ในปี (\d+) เปลี่ยนแปลงจากปี (\d+)/))) { const d = data.find((x) => x.name === m[1]); const diff = d.v[2] - d.v[0]; assert.equal(correct(r), `${diff >= 0 ? 'เพิ่มขึ้น' : 'ลดลง'} ${Math.abs(diff).toLocaleString('en-US')}`); }
    else if ((m = q.match(/ค่าเฉลี่ย 3 ปีของ(.+) ใกล้เคียง/))) { const d = data.find((x) => x.name === m[1]); const avg = d.v.reduce((a, b) => a + b, 0) / 3; const best = r.choices.map(num).reduce((a, b) => (Math.abs(b - avg) < Math.abs(a - avg) ? b : a)); assert.equal(num(correct(r)), best); }
    else if ((m = q.match(/ในปี (\d+) (.+) คิดเป็นประมาณร้อยละ/))) { const c = col(+m[1]); const d = data.find((x) => x.name === m[2]); const pct = d.v[c] / data.reduce((s, x) => s + x.v[c], 0) * 100; const best = r.choices.map(num).reduce((a, b) => (Math.abs(b - pct) < Math.abs(a - pct) ? b : a)); assert.equal(num(correct(r)), best); }
    else if ((m = q.match(/อัตราส่วนของ(.+) ต่อ(.+) ในปี (\d+)/))) { const a = data.find((x) => x.name === m[1]).v[2]; const b = data.find((x) => x.name === m[2]).v[2]; const ok = r.choices.filter((ch) => { const [x, y] = ch.split(' : ').map(Number); return x * b === y * a; }); assert.deepEqual(ok, [correct(r)]); }
    else assert.fail(`unknown table question: ${q}`);
  }
});

// ---------------------------------------------------------------- เงื่อนไขสัญลักษณ์: brute force over small integers
const OPS = { '>': (a, b) => a > b, '≥': (a, b) => a >= b, '=': (a, b) => a === b, '<': (a, b) => a < b, '≤': (a, b) => a <= b };
test('เงื่อนไขสัญลักษณ์: every assignment of 0..6 checked', () => {
  const qs = rows.filter((r) => r.slug === 'symbol-logic');
  assert.equal(qs.length, 75);
  for (const r of qs) {
    const [cond, c1, c2] = r.stem.split('\n').map((l) => l.split(': ')[1]);
    const tok = cond.split(' ');
    const vars = tok.filter((_, i) => i % 2 === 0);
    const parseC = (c) => { const [a, op, b] = c.split(' '); return { a, op, b }; };
    const cs = [parseC(c1), parseC(c2)];
    const ok = [true, true];
    let any = false;
    const vals = {};
    const rec = (i) => {
      if (i === vars.length) {
        for (let k = 1; k < tok.length; k += 2) if (!OPS[tok[k]](vals[tok[k - 1]], vals[tok[k + 1]])) return;
        any = true;
        cs.forEach((c, j) => { if (!OPS[c.op](vals[c.a], vals[c.b])) ok[j] = false; });
        return;
      }
      for (let v = 0; v <= 6; v++) { vals[vars[i]] = v; rec(i + 1); }
    };
    rec(0);
    assert.ok(any, cond);
    const expect = ok[0] && ok[1] ? 2 : ok[0] ? 0 : ok[1] ? 1 : 3;
    assert.equal(r.answer_index, expect, r.stem);
  }
});

// ---------------------------------------------------------------- เงื่อนไขภาษา: brute force over small worlds
test('เงื่อนไขภาษา: every world of up to 4 individuals checked', () => {
  const qs = rows.filter((r) => r.slug === 'language-logic');
  assert.equal(qs.length, 75);
  const pat = [
    [/^(.+?)ทุก(?:คน|ชนิด)เป็น(.+)$/, 'A'], [/^ไม่มี(.+?)(?:คนใด|ใด)เป็น(.+)$/, 'E'], [/^(.+?)บาง(?:คน|ส่วน)ไม่ได้เป็น(.+)$/, 'O'], [/^(.+?)บาง(?:คน|ส่วน)เป็น(.+)$/, 'I'],
  ];
  const parse = (s) => { for (const [re, type] of pat) { const m = s.match(re); if (m) return { type, a: m[1], b: m[2] }; } throw new Error(`cannot parse: ${s}`); };
  for (const r of qs) {
    const lines = r.stem.split('\n');
    const premText = lines[0].replace(/^เงื่อนไข: /, '');
    const [p1, p2] = premText.split(' และ').map((s) => s.trim());
    const prem = [parse(p1), parse(p2)];
    const concl = [parse(lines[1].split(': ')[1]), parse(lines[2].split(': ')[1])];
    const terms = [...new Set([...prem, ...concl].flatMap((p) => [p.a, p.b]))];
    assert.ok(terms.length <= 3, r.stem);
    const holds = (world, p) => {
      const A = world.filter((m) => m[terms.indexOf(p.a)]); const inB = (m) => m[terms.indexOf(p.b)];
      return { A: A.every(inB), E: A.every((m) => !inB(m)), I: A.some(inB), O: A.some((m) => !inB(m)) }[p.type];
    };
    const ok = [true, true];
    // Every world: up to 4 individuals, each a membership vector over the 3 terms; every term non-empty (as in the exam).
    const kinds = [...Array(8).keys()].map((k) => [0, 1, 2].map((b) => Boolean(k & (1 << b))));
    const rec = (world, start) => {
      if (world.length && terms.every((_, i) => world.some((m) => m[i])) && prem.every((p) => holds(world, p))) concl.forEach((c, j) => { if (!holds(world, c)) ok[j] = false; });
      if (world.length === 4) return;
      for (let k = start; k < 8; k++) rec([...world, kinds[k]], k);
    };
    rec([], 0);
    const expect = ok[0] && ok[1] ? 2 : ok[0] ? 0 : ok[1] ? 1 : 3;
    assert.equal(r.answer_index, expect, r.stem);
  }
});

test('อุปมาอุปไมย, คำศัพท์, การสะกดคำ, ข้อกฎหมายถูก/ผิด: the key comes from the bank entry the question was built from', async () => {
  const { ANALOGY_GROUPS, VOCAB, SPELLING, VOCAB_CLUSTERS } = await import('../db/seeds/past-papers/banks.js');
  const { LAWS } = await import('../db/seeds/past-papers/civil.js');
  for (const r of rows.filter((x) => x.slug === 'analogy')) {
    const m = r.stem.match(/^(.+) : (.+) เทียบได้กับ (.+) : \?$/);
    const g = ANALOGY_GROUPS.find((gr) => gr.pairs.some((p) => p[0] === m[1] && p[1] === m[2]));
    assert.ok(g, r.stem);
    assert.equal(correct(r), g.pairs.find((p) => p[0] === m[3])[1]);
    for (const c of r.choices) if (c !== correct(r)) assert.ok(!g.pairs.some((p) => p[1] === c), `distractor from same relation: ${c}`);
  }
  for (const r of rows.filter((x) => x.slug === 'eng-vocab' && /closest|OPPOSITE/.test(x.stem))) {
    const word = r.stem.match(/"([^"]+)"/)[1];
    const v = VOCAB.find((x) => x[0] === word);
    assert.equal(correct(r), /OPPOSITE/.test(r.stem) ? v[2] : v[1]);
    const near = new Set(VOCAB_CLUSTERS.filter((c) => c.includes(word)).flat());
    for (const c of r.choices) if (c !== correct(r)) assert.ok(!VOCAB.some((x) => x[1] === c && near.has(x[0])), `near-synonym distractor ${c} for ${word}`);
  }
  const good = new Set(SPELLING.map((s) => s[0])); const bad = new Set(SPELLING.map((s) => s[1]));
  for (const r of rows.filter((x) => x.slug === 'thai-usage' && /เขียนถูกต้องทุกคำ|เขียนผิด/.test(x.stem) && x.choices.every((c) => c.split(' ').every((w) => good.has(w) || bad.has(w))))) {
    if (r.stem === 'คำในข้อใดเขียนผิด') assert.deepEqual(r.choices.filter((c) => bad.has(c)), [correct(r)]);
    else assert.deepEqual(r.choices.filter((c) => c.split(' ').every((w) => good.has(w))), [correct(r)]);
  }
  for (const r of rows.filter((x) => x.slug.startsWith('civil-') && /^ข้อใด(ไม่)?ถูกต้องตาม/.test(x.stem))) {
    const law = LAWS.find((l) => r.stem.endsWith(l.name));
    const T = new Set(law.true.map((t) => t[0])); const F = new Set(law.false.map((f) => f[0]));
    const want = r.stem.startsWith('ข้อใดไม่ถูกต้อง') ? F : T;
    assert.deepEqual(r.choices.filter((c) => want.has(c)), [correct(r)], r.stem);
    assert.ok(r.choices.every((c) => T.has(c) || F.has(c)));
  }
});

test('later years are harder on average', () => {
  const avg = (y) => { const s = rows.filter((r) => r.exam_year === y); return s.reduce((a, r) => a + r.difficulty, 0) / s.length; };
  assert.ok(avg(2559) < avg(2564) && avg(2564) < avg(2569), `${avg(2559)} ${avg(2564)} ${avg(2569)}`);
});
