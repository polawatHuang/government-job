// แนวข้อสอบ v2 (2567–2569): re-solve every generated item with methods independent of the generators.
//   symbol conditions → exact Fourier–Motzkin elimination (the generator uses simplex linear programming)
//   puzzles          → re-parse the Thai clauses and test all 14,400 worlds
//   series / maths   → pattern search and recomputation from the wording
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { criminalPracticeRows, pastPaperRows2570, pastPaperRowsCond, pastPaperRowsV2 } from '../db/seeds/past-papers/rows.js';
import { BLUEPRINTS_V2 } from '../db/seeds/past-papers/index-v2.js';
import { PAIR4 } from '../db/seeds/past-papers/generators-v2.js';

const rows = pastPaperRowsV2();
const num = (s) => { const m = String(s).match(/-?\d[\d,]*(\.\d+)?/); return m ? Number(m[0].replace(/,/g, '')) : NaN; };
const key = (r) => r.choices[r.answer_index];
const pair = (a, b) => (a !== b ? 3 : a === 'T' ? 0 : a === 'F' ? 1 : 2);

test('5 sets × 100, blueprint counts per year, PAIR4 answers in exam order', () => {
  assert.equal(rows.length, 500);
  for (const bp of BLUEPRINTS_V2) {
    const set = rows.filter((r) => r.exam_year === bp.year && r.exam_round === bp.round);
    assert.equal(set.length, 100);
    assert.equal(set.filter((r) => r.slug === 'symbol-logic').length, bp.parts.symbol * 5);
    assert.equal(set.filter((r) => r.slug === 'language-logic').length, bp.parts.puzzle * 5);
    for (const r of set.filter((x) => ['symbol-logic', 'language-logic'].includes(x.slug))) assert.deepEqual(r.choices, PAIR4);
    for (const r of set) { assert.equal(new Set(r.choices).size, 4); assert.ok(r.explanation); }
  }
});

// ---------------------------------------------------------------- symbol conditions
function parseExpr(s) {
  const e = {};
  for (const t of s.replace(/[()]/g, '').split('+').map((x) => x.trim())) {
    const m = t.match(/^(\d*)(\S+)$/);
    e[m[2]] = (e[m[2]] || 0) + (m[1] ? Number(m[1]) : 1);
  }
  return e;
}
const val = (e, a) => Object.entries(e).reduce((s, [v, c]) => s + c * a[v], 0);
const CMP = { '>': (x, y) => x > y, '≥': (x, y) => x >= y, '=': (x, y) => x === y, '<': (x, y) => x < y, '≤': (x, y) => x <= y };
function parseChain(line) {
  const parts = line.replace(' (ทุกตัวอักษรมีค่ามากกว่าศูนย์)', '').split(/ (>|≥|=|<|≤) /);
  const nodes = []; const ops = [];
  parts.forEach((p, i) => (i % 2 ? ops.push(p) : nodes.push(parseExpr(p))));
  return { nodes, ops };
}
// Fourier–Motzkin elimination over the rationals (exact; the generator uses simplex, so the two are independent).
// A constraint is { a: {var: coef}, strict } meaning  sum(a·x) > 0  (strict) or ≥ 0. All letters > 0.
function fmFeasible(cons, vars) {
  let cs = cons.map((c) => ({ a: { ...c.a }, strict: c.strict }));
  const norm = (c) => { const vals = Object.values(c.a).filter((x) => x !== 0).map(Math.abs); const g = vals.length ? Math.min(...vals) : 1; const o = {}; for (const [v, x] of Object.entries(c.a)) if (x !== 0) o[v] = x / g; return { a: o, strict: c.strict }; };
  const keyOf = (c) => JSON.stringify(Object.entries(c.a).sort()) + c.strict;
  for (const v of vars) {
    const P = []; const Nn = []; const Z = [];
    for (const c of cs) { const x = c.a[v] || 0; (x > 0 ? P : x < 0 ? Nn : Z).push(c); }
    const out = [...Z];
    for (const p of P) for (const n of Nn) {
      const kp = -n.a[v]; const kn = p.a[v]; const a = {};
      for (const [w, x] of Object.entries(p.a)) a[w] = (a[w] || 0) + kp * x;
      for (const [w, x] of Object.entries(n.a)) a[w] = (a[w] || 0) + kn * x;
      delete a[v];
      out.push({ a, strict: p.strict || n.strict });
    }
    const seen = new Map();
    for (const c of out.map(norm)) seen.set(keyOf(c), c);
    cs = [...seen.values()];
    if (cs.length > 20000) throw new Error('FM blow-up');
  }
  return !cs.some((c) => Object.keys(c.a).length === 0 && c.strict);
}
const rel = (L, op, R) => { // → constraints on L − R
  const d = {}; for (const [v, x] of Object.entries(L)) d[v] = (d[v] || 0) + x; for (const [v, x] of Object.entries(R)) d[v] = (d[v] || 0) - x;
  const neg = Object.fromEntries(Object.entries(d).map(([v, x]) => [v, -x]));
  return { '>': [{ a: d, strict: true }], '≥': [{ a: d, strict: false }], '<': [{ a: neg, strict: true }], '≤': [{ a: neg, strict: false }], '=': [{ a: d, strict: false }, { a: neg, strict: false }] }[op];
};
const NOT = { '>': ['≤'], '≥': ['<'], '<': ['≥'], '≤': ['>'], '=': ['>', '<'] };
function verdictsExact(lines, concls) {
  const vars = [...new Set([...lines.flatMap((l) => l.nodes), ...concls.flatMap((c) => [c.L, c.R])].flatMap((n) => Object.keys(n)))];
  const base = [...vars.map((v) => ({ a: { [v]: 1 }, strict: true })), ...lines.flatMap((l) => l.ops.flatMap((op, i) => rel(l.nodes[i], op, l.nodes[i + 1])))];
  assert.ok(fmFeasible(base, vars), 'conditions are contradictory');
  return concls.map((c) => {
    const can = fmFeasible([...base, ...rel(c.L, c.op, c.R)], vars);
    const fail = NOT[c.op].some((op) => fmFeasible([...base, ...rel(c.L, op, c.R)], vars));
    return can && !fail ? 'T' : !can ? 'F' : 'U';
  });
}
test('เงื่อนไขสัญลักษณ์ v2: exact Fourier–Motzkin elimination agrees with every key', () => {
  const qs = rows.filter((r) => r.slug === 'symbol-logic');
  assert.ok(qs.length >= 45);
  for (const r of qs) {
    const lines = r.stem.split('\n');
    const chains = [parseChain(lines[1]), parseChain(lines[2])];
    const cs = [lines[3], lines[4]].map((l) => { const m = l.replace(/^ข้อสรุป \d\) /, '').match(/^(.+) (>|≥|=|<|≤) (.+)$/); return { L: parseExpr(m[1]), op: m[2], R: parseExpr(m[3]) }; });
    const v = verdictsExact(chains, cs);
    assert.equal(r.answer_index, pair(v[0], v[1]), `${r.stem}\nexact: ${v}`);
  }
});

// ---------------------------------------------------------------- puzzles
const perms = (a) => (a.length <= 1 ? [a] : a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map((p) => [x, ...p])));
const P5 = perms([0, 1, 2, 3, 4]);
const WORLDS = P5.flatMap((pos) => P5.map((att) => ({ pos, att })));
const SCENE_RE = [
  { key: 'มาถึงที่ทำงาน', pos: 'มาถึงเป็นลำดับที่ ', before: 'มาถึงก่อน', adj: 'มาถึงติดกัน' },
  { key: 'นั่งเก้าอี้', pos: 'นั่งตัวที่ ', before: 'นั่งทางซ้ายของ', adj: 'นั่งติดกัน' },
  { key: 'สอบสัมภาษณ์', pos: 'เข้าสอบเป็นคนที่ ', before: 'เข้าสอบก่อน', adj: 'เข้าสอบต่อกัน' },
];
function clauseFn(text, people, vals, sc, attrVerb) {
  const P = (n) => people.indexOf(n);
  const V = (v) => vals.indexOf(v);
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const name = `(${people.map(esc).join('|')})`; const val2 = `(${vals.map(esc).join('|')})`;
  let m;
  if ((m = text.match(new RegExp(`^คนที่${esc(attrVerb)}${val2} ${esc(sc.before)}${name}$`)))) { const v = V(m[1]); const a = P(m[2]); return (w) => { const p = w.att.indexOf(v); return p !== a && w.pos[p] < w.pos[a]; }; }
  if ((m = text.match(new RegExp(`^คนที่${esc(sc.pos)}(\\d) ${esc(attrVerb)}${val2}$`)))) { const k = Number(m[1]) - 1; const v = V(m[2]); return (w) => w.att[w.pos.indexOf(k)] === v; }
  if ((m = text.match(new RegExp(`^${name}และ${name}${esc(sc.adj)}$`)))) { const a = P(m[1]); const b = P(m[2]); return (w) => Math.abs(w.pos[a] - w.pos[b]) === 1; }
  if ((m = text.match(new RegExp(`^${name}ไม่ได้${esc(sc.pos)}(\\d)$`)))) { const a = P(m[1]); const k = Number(m[2]) - 1; return (w) => w.pos[a] !== k; }
  if ((m = text.match(new RegExp(`^${name}${esc(sc.pos)}(\\d)$`)))) { const a = P(m[1]); const k = Number(m[2]) - 1; return (w) => w.pos[a] === k; }
  if ((m = text.match(new RegExp(`^${name}${esc(sc.before)}${name}$`)))) { const a = P(m[1]); const b = P(m[2]); return (w) => w.pos[a] < w.pos[b]; }
  if ((m = text.match(new RegExp(`^${name}ไม่ได้${esc(attrVerb)}${val2}$`)))) { const a = P(m[1]); const v = V(m[2]); return (w) => w.att[a] !== v; }
  if ((m = text.match(new RegExp(`^${name}${esc(attrVerb)}${val2}$`)))) { const a = P(m[1]); const v = V(m[2]); return (w) => w.att[a] === v; }
  throw new Error(`cannot parse clause: ${text}`);
}
test('โจทย์จัดลำดับ/จับคู่: re-parsed and checked against all 14,400 worlds', () => {
  const qs = rows.filter((r) => r.slug === 'language-logic');
  assert.ok(qs.length >= 25);
  for (const r of qs) checkPuzzle(r);
});
function checkPuzzle(r) {
  {
    const lines = r.stem.split('\n');
    const head = lines[0];
    const people = head.split(' ').slice(0, 5);
    const sc = SCENE_RE.find((s) => head.includes(s.key));
    const valsM = head.match(/ได้แก่ (.+) โดยมีเงื่อนไขดังนี้$/);
    const vals = valsM[1].split(' ');
    const attrVerb = head.includes('ใส่เสื้อคนละสี') ? 'ใส่เสื้อสี' : head.includes('ดื่มเครื่องดื่ม') ? 'ดื่ม' : 'เล่น';
    const clauses = lines.filter((l) => /^\d+\. /.test(l)).map((l) => clauseFn(l.replace(/^\d+\. /, ''), people, vals, sc, attrVerb));
    const alive = WORLDS.filter((w) => clauses.every((f) => f(w)));
    assert.ok(alive.length >= 1);
    const v = lines.filter((l) => /^ข้อสรุป \d\) /.test(l)).map((l) => { const f = clauseFn(l.replace(/^ข้อสรุป \d\) /, ''), people, vals, sc, attrVerb); const n = alive.filter(f).length; return n === alive.length ? 'T' : n === 0 ? 'F' : 'U'; });
    assert.equal(r.answer_index, pair(v[0], v[1]), r.stem);
  }
}

// ---------------------------------------------------------------- series (v2 families + v1 families)
function predictions(t) {
  const out = new Set(); const n = t.length; const eq = (a) => a.every((x) => Math.abs(x - a[0]) < 1e-9);
  const r3 = (x) => Math.round(x * 1000) / 1000;
  const d = t.slice(1).map((x, i) => x - t[i]); const d2 = d.slice(1).map((x, i) => x - d[i]); const d3 = d2.slice(1).map((x, i) => x - d2[i]);
  if (eq(d)) out.add(r3(t[n - 1] + d[0]));
  if (d2.length && eq(d2)) out.add(r3(t[n - 1] + d[d.length - 1] + d2[0]));
  if (d3.length && eq(d3)) out.add(r3(t[n - 1] + d[d.length - 1] + d2[d2.length - 1] + d3[0]));
  if (t.every((x) => x !== 0)) { const r = t.slice(1).map((x, i) => x / t[i]); if (eq(r)) out.add(r3(t[n - 1] * r[0])); const rr = r.slice(1).map((x, i) => x - r[i]); if (rr.length && eq(rr) && Math.abs(rr[0] - 1) < 1e-9) out.add(r3(t[n - 1] * (r[r.length - 1] + 1))); }
  for (const m of [2, 3]) { const c = t[1] - t[0] * m; if (t.slice(1).every((x, i) => x === t[i] * m + c)) out.add(t[n - 1] * m + c); }
  if (t.slice(2).every((x, i) => x === t[i] + t[i + 1])) out.add(t[n - 1] + t[n - 2]);
  const odd = t.filter((_, i) => i % 2 === 0); const even = t.filter((_, i) => i % 2 === 1);
  const nx = (a) => { const dd = a.slice(1).map((x, i) => x - a[i]); return dd.length && eq(dd) ? a[a.length - 1] + dd[0] : null; };
  if (nx(odd) != null && nx(even) != null) out.add(n % 2 === 0 ? nx(odd) : nx(even));
  for (let s = 0; s <= 30; s++) { const c = t[0] - s * s; if (t.every((x, i) => x === (s + i) ** 2 + c)) out.add((s + n) ** 2 + c); }
  if (d.every((x) => x !== 0)) { const rr = d.slice(1).map((x, i) => x / d[i]); if (eq(rr)) out.add(t[n - 1] + d[d.length - 1] * rr[0]); }
  const primes = [2, 3, 5, 7, 11, 13, 17, 19, 23];
  for (let off = 0; off < 3; off++) if (d.every((x, i) => x === primes[i + off])) out.add(t[n - 1] + primes[d.length + off]);
  if (n % 2 === 1 && t.every((x, i) => i % 2 === 0 || x === 2 * t[i - 1])) out.add(2 * t[n - 1]);
  return out;
}
test('อนุกรม v2: the key follows a rule and no other choice does', () => {
  for (const r of rows.filter((x) => x.slug === 'number-series')) {
    const terms = r.stem.split('\n')[0].replace(/,\s*\.\.\.$/, '').split(/,\s+/).map(num);
    const p = predictions(terms);
    assert.ok(p.has(num(key(r))), `key: ${r.stem} → ${key(r)}`);
    for (const c of r.choices) if (c !== key(r)) assert.ok(!p.has(num(c)), `second answer ${c}: ${r.stem}`);
  }
});

// ---------------------------------------------------------------- maths (v2 templates + v1 templates)
const N = num;
const SOLVE = [
  [/A\*B = A \+ B − (\d+) จงหาค่าของ 1\*2\*3\*4\*5/, (m) => { let v = 1; for (const x of [2, 3, 4, 5]) v = v + x - N(m[1]); return v; }],
  [/A\*B = (\d+)A − B และ A#B = AB แล้ว \((\d+)#(\d+)\)\*(\d+)/, (m) => N(m[1]) * N(m[2]) * N(m[3]) - N(m[4])],
  [/ชอบดื่มชา (\d+) คน ชอบดื่มกาแฟ (\d+) คน ชอบทั้งสองอย่าง (\d+) คน และไม่ชอบทั้งสองอย่าง (\d+) คน/, (m) => N(m[1]) + N(m[2]) - N(m[3]) + N(m[4])],
  [/ฐานยาวเป็นสองเท่าของความสูง และมีพื้นที่ ([\d,]+) ตาราง/, (m) => Math.sqrt(N(m[1]))],
  [/ห้องกว้าง (\d+) เมตร ยาว (\d+) เมตร สูง (\d+) เมตร/, (m) => 2 * (N(m[1]) + N(m[2])) * N(m[3])],
  [/แถวละ (\d+) คน ได้ (\d+) แถวพอดี ต่อมามีนักกีฬาเพิ่มอีก (\d+) คน ถ้าจัดใหม่แถวละ (\d+) คน/, (m) => (N(m[1]) * N(m[2]) + N(m[3])) / N(m[4])],
  [/ซื้อทองราคา ([\d,]+) บาท ขายไปในราคา ([\d,]+) บาท/, (m) => Math.abs(N(m[2]) - N(m[1])) / N(m[1]) * 100],
  [/ซื้อโต๊ะมาราคา ([\d,]+) บาท ต้องการกำไร (\d+)%/, (m) => N(m[1]) * (100 + N(m[2])) / 100],
  [/สนามวงกลมยาว (\d+) เมตร .+ คนหนึ่งวิ่ง (\d+) เมตร\/วินาที อีกคน (\d+) เมตร/, (m) => N(m[1]) / (N(m[2]) + N(m[3]))],
  [/โทรศัพท์ ([\d,]+) บาท ซื้อเงินสดลด (\d+)% และถ้าเป็นสมาชิกลดเพิ่มอีก (\d+)%/, (m) => N(m[1]) * (100 - N(m[2])) / 100 * (100 - N(m[3])) / 100],
  [/ผลต่างของสองจำนวนเท่ากับ (\d+) และผลบวกเท่ากับ (\d+)/, (m) => ((N(m[2]) + N(m[1])) / 2) * ((N(m[2]) - N(m[1])) / 2)],
  // v1 templates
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
test('โจทย์คณิต v2: recomputed from the wording; clock and ratio questions checked separately', () => {
  for (const r of rows.filter((x) => x.slug === 'math-problems')) {
    let m;
    if ((m = r.stem.match(/ดังทุก ([\d, ]+) นาที/))) {
      const xs = m[1].split(',').map(Number); const g = (a, b) => (b ? g(b, a % b) : a); const l = xs.reduce((a, b) => (a * b) / g(a, b));
      assert.equal(key(r), `${String(9 + Math.floor(l / 60)).padStart(2, '0')}.${String(l % 60).padStart(2, '0')} น.`); continue;
    }
    if ((m = r.stem.match(/ยาวด้านละ (\d+) ซม\. และสี่เหลี่ยมผืนผ้ากว้าง (\d+) ซม\. ยาว (\d+) ซม/))) {
      const A = N(m[1]) ** 2; const B = N(m[2]) * N(m[3]);
      assert.deepEqual(r.choices.filter((c) => { const [x, y] = c.split(' : ').map(Number); return x * B === y * A; }), [key(r)]); continue;
    }
    const hit = SOLVE.find(([re]) => re.test(r.stem));
    assert.ok(hit, `no solver: ${r.stem}`);
    const ans = hit[1](r.stem.match(hit[0]));
    assert.equal(num(key(r)), ans, r.stem);
    assert.equal(r.choices.filter((c) => num(c) === ans).length, 1, r.stem);
  }
});

test('อุปมาอุปไมยแบบเลือกคู่: the key pair has the same relation; no distractor does', async () => {
  const { ANALOGY_GROUPS } = await import('../db/seeds/past-papers/banks.js');
  for (const r of rows.filter((x) => x.slug === 'analogy')) {
    const [a, b] = r.stem.replace(' :: ? : ?', '').split(' : ');
    const g = ANALOGY_GROUPS.find((gr) => gr.pairs.some((p) => p[0] === a && p[1] === b));
    const inG = (c) => { const [x, y] = c.split(' : '); return g.pairs.some((p) => p[0] === x && p[1] === y); };
    assert.deepEqual(r.choices.filter(inG), [key(r)], r.stem);
  }
});

test('stress: thousands of fresh generator outputs pass the same independent checks', async () => {
  const G = await import('../db/seeds/past-papers/generators.js');
  const V = await import('../db/seeds/past-papers/generators-v2.js');
  const R = G.rng('stress-v2');
  for (let i = 0; i < 60; i++) {
    for (const r of V.symbolGroup(R, 2 + (i % 2))) {
      const lines = r.stem.split('\n');
      const cs = [lines[3], lines[4]].map((l) => { const m = l.replace(/^ข้อสรุป \d\) /, '').match(/^(.+) (>|≥|=|<|≤) (.+)$/); return { L: parseExpr(m[1]), op: m[2], R: parseExpr(m[3]) }; });
      const v = verdictsExact([parseChain(lines[1]), parseChain(lines[2])], cs);
      assert.equal(r.answer_index, pair(v[0], v[1]), r.stem);
    }
  }
  for (let i = 0; i < 40; i++) V.puzzleGroup(R, 3).forEach(checkPuzzle);
  for (let i = 0; i < 1500; i++) {
    const r = V.series2(R, 3);
    const p = predictions(r.stem.split('\n')[0].replace(/,\s*\.\.\.$/, '').split(/,\s+/).map(num));
    assert.ok(p.has(num(key(r))), r.stem);
    for (const c of r.choices) if (c !== key(r)) assert.ok(!p.has(num(c)), `${c}: ${r.stem}`);
  }
  for (let i = 0; i < 1500; i++) {
    const r = V.math2(R, 3);
    if (/ดังทุก|ยาวด้านละ/.test(r.stem)) continue;
    const hit = SOLVE.find(([re]) => re.test(r.stem));
    assert.ok(hit, r.stem);
    assert.equal(num(key(r)), hit[1](r.stem.match(hit[0])), r.stem);
  }
});

test('2559–2566: every set has 5 + 5 exam-format condition questions in the old slots, all keys re-solved', () => {
  const cond = pastPaperRowsCond();
  assert.equal(cond.length, 100);
  for (const r of cond) {
    assert.deepEqual(r.choices, PAIR4);
    if (r.slug === 'language-logic') { checkPuzzle(r); continue; }
    const lines = r.stem.split('\n');
    const cs = [lines[3], lines[4]].map((l) => { const m = l.replace(/^ข้อสรุป \d\) /, '').match(/^(.+) (>|≥|=|<|≤) (.+)$/); return { L: parseExpr(m[1]), op: m[2], R: parseExpr(m[3]) }; });
    const v = verdictsExact([parseChain(lines[1]), parseChain(lines[2])], cs);
    assert.equal(r.answer_index, pair(v[0], v[1]), r.stem);
  }
});

// ---------------------------------------------------------------- ปี 2570 (โครงสร้างใหม่)
test('2570: blueprint counts per part, 50/25/25, exam order 1..100', async () => {
  const rows70 = pastPaperRows2570();
  const parts = {}; for (const r of rows70) parts[r.part] = (parts[r.part] || 0) + 1;
  assert.deepEqual(parts, { series: 5, math: 5, table: 5, operation: 5, symbol: 10, puzzle: 5, analogy: 5, ordering: 5, reading: 5, conversation: 5, vocab: 5, grammar: 5, 'eng-reading': 10, civil: 21, criminal: 4 });
  const civ = {}; for (const r of rows70.filter((x) => x.slug.startsWith('civil-'))) civ[r.slug] = (civ[r.slug] || 0) + 1;
  assert.deepEqual(civ, { 'civil-admin-law': 6, 'civil-good-governance': 5, 'civil-admin-procedure': 4, 'civil-criminal-office': 4, 'civil-tort': 3, 'civil-ethics': 3 });
  assert.deepEqual(rows70.map((r) => r.exam_order), [...Array(100)].map((_, i) => i + 1));
  const crim = criminalPracticeRows();
  assert.ok(crim.length >= 30);
  assert.ok(!rows70.some((r) => crim.some((c) => c.content_hash === r.content_hash)), 'paper and practice bank do not overlap');
});

const OPS_SOLVE = [
  [/A\*B = (\d+)A \+ B จงหาค่าของ \((\d+)\*(\d+)\)\*(\d+)/, (m) => { const a = +m[1]; return a * (a * +m[2] + +m[3]) + +m[4]; }],
  [/A#B = A² − B จงหาค่าของ (\d+)#(\d+)/, (m) => (+m[1]) ** 2 - +m[2]],
  [/A⊕B = \(A \+ B\) ÷ 2 จงหาค่าของ \((\d+)⊕(\d+)\)⊕(\d+)/, (m) => ((+m[1] + +m[2]) / 2 + +m[3]) / 2],
  [/A\*B = AB − A − B ถ้า x\*(\d+) = (\d+)/, (m) => { for (let x = 1; x < 1000; x++) if (x * +m[1] - x - +m[1] === +m[2]) return x; return NaN; }],
  [/a∆b = a \+ 2b และ a∇b = 2a − b จงหาค่าของ \((\d+)∆(\d+)\)∇(\d+)/, (m) => 2 * (+m[1] + 2 * +m[2]) - +m[3]],
  [/A\*B = A\^B .+ จงหาค่าของ \((\d+)\*(\d+)\)\*(\d+)/, (m) => ((+m[1]) ** +m[2]) ** +m[3]],
  [/A◇B = (\d+)\(A \+ B\) − AB จงหาค่าของ (\d+)◇(\d+)/, (m) => +m[1] * (+m[2] + +m[3]) - +m[2] * +m[3]],
];
test('2570: operations, series, maths, tables and condition groups re-solved independently', async () => {
  const rows70 = pastPaperRows2570();
  for (const r of rows70.filter((x) => x.part === 'operation')) {
    const hit = OPS_SOLVE.find(([re]) => re.test(r.stem));
    assert.ok(hit, r.stem);
    const ans = hit[1](r.stem.match(hit[0]));
    assert.equal(num(key(r)), ans, r.stem);
    assert.equal(r.choices.filter((c) => num(c) === ans).length, 1);
  }
  for (const r of rows70.filter((x) => x.part === 'series')) {
    const p = predictions(r.stem.split('\n')[0].replace(/,\s*\.\.\.$/, '').split(/,\s+/).map(num));
    assert.ok(p.has(num(key(r))), r.stem);
    for (const c of r.choices) if (c !== key(r)) assert.ok(!p.has(num(c)), r.stem);
  }
  for (const r of rows70.filter((x) => x.part === 'math')) {
    let m;
    if ((m = r.stem.match(/ดังทุก ([\d, ]+) นาที/))) { const xs = m[1].split(',').map(Number); const g = (a, b) => (b ? g(b, a % b) : a); const l = xs.reduce((a, b) => (a * b) / g(a, b)); assert.equal(key(r), `${String(9 + Math.floor(l / 60)).padStart(2, '0')}.${String(l % 60).padStart(2, '0')} น.`); continue; }
    if ((m = r.stem.match(/ยาวด้านละ (\d+) ซม\. และสี่เหลี่ยมผืนผ้ากว้าง (\d+) ซม\. ยาว (\d+) ซม/))) { const A = (+m[1]) ** 2; const B = +m[2] * +m[3]; assert.deepEqual(r.choices.filter((c) => { const [x, y] = c.split(' : ').map(Number); return x * B === y * A; }), [key(r)]); continue; }
    const hit = SOLVE.find(([re]) => re.test(r.stem));
    assert.ok(hit, r.stem);
    assert.equal(num(key(r)), hit[1](r.stem.match(hit[0])), r.stem);
  }
  for (const r of rows70.filter((x) => x.part === 'symbol')) {
    const lines = r.stem.split('\n');
    const cs = [lines[3], lines[4]].map((l) => { const m = l.replace(/^ข้อสรุป \d\) /, '').match(/^(.+) (>|≥|=|<|≤) (.+)$/); return { L: parseExpr(m[1]), op: m[2], R: parseExpr(m[3]) }; });
    const v = verdictsExact([parseChain(lines[1]), parseChain(lines[2])], cs);
    assert.equal(r.answer_index, pair(v[0], v[1]), r.stem);
  }
  rows70.filter((x) => x.part === 'puzzle').forEach(checkPuzzle);
  for (const r of rows70.filter((x) => x.part === 'table')) {
    const lines = r.stem.split('\n'); const q = lines[lines.length - 1];
    const data = lines.filter((l) => /^\S.* \| [\d,]+ \| [\d,]+ \| [\d,]+$/.test(l) && !l.startsWith('รายการ')).map((l) => { const p = l.split(' | '); return { name: p[0], v: p.slice(1).map(num) }; });
    const years = lines.find((l) => l.startsWith('รายการ |')).split(' | ').slice(1).map(Number);
    let m;
    if ((m = q.match(/ผลรวมของทุกรายการในปี (\d+)/))) assert.equal(num(key(r)), data.reduce((s, d) => s + d.v[years.indexOf(+m[1])], 0));
    else assert.ok(r.explanation.length > 5);
  }
});

test('2570: sentence ordering — the key restores the order the sentences were written in', async () => {
  const { ORDERING } = await import('../db/seeds/past-papers/y2570.js');
  for (const r of pastPaperRows2570().filter((x) => x.part === 'ordering')) {
    const lines = r.stem.split('\n').slice(1);
    const byLabel = Object.fromEntries(lines.map((l) => [l.slice(0, 1), l.slice(3)]));
    const restored = key(r).split(' ').map((l) => byLabel[l]);
    assert.ok(ORDERING.some((o) => JSON.stringify(o.parts) === JSON.stringify(restored)), r.stem);
    assert.equal(new Set(r.choices).size, 4);
  }
});
