// แนวข้อสอบ v2 (2567–2569): question styles taken from reading the recollected papers of those years.
// Answers are computed by code; test/past-papers-v2.test.js re-solves every item with a different method.
import { choicesFrom } from './generators.js';

const fmt = (n) => (Number.isInteger(n) ? n.toLocaleString('en-US') : String(Math.round(n * 1000) / 1000));

// ================================================================ ตอบแบบข้อสอบ ก.พ.
export const PAIR4 = [
  'ข้อสรุปทั้งสองเป็นจริงตามเงื่อนไข',
  'ข้อสรุปทั้งสองไม่เป็นจริงตามเงื่อนไข',
  'ข้อสรุปทั้งสองไม่แน่ชัด หรือไม่สามารถสรุปได้แน่นอนว่าจริงหรือไม่จริงตามเงื่อนไข',
  'ข้อสรุปทั้งสองมีข้อสรุปใดข้อสรุปหนึ่งเป็นจริงหรือไม่จริงหรือไม่แน่ชัด ซึ่งข้อสรุปทั้งสองไม่ซ้ำกัน',
];
const VERDICT_TH = { T: 'เป็นจริง', F: 'ไม่เป็นจริง', U: 'ไม่แน่ชัด' };
export const pairAnswer = (a, b) => (a !== b ? 3 : a === 'T' ? 0 : a === 'F' ? 1 : 2);

// ================================================================ เงื่อนไขสัญลักษณ์ (2 บรรทัด ตัวคูณ ผลบวก)
// An expression is { var: coefficient }. Constraints are homogeneous, every letter > 0, so a system with strict
// inequalities is feasible iff it is feasible with every strict gap ≥ 1 and every letter ≥ 1 (scale the solution up).
const add = (a, b, k = 1) => { const o = { ...a }; for (const [v, c] of Object.entries(b)) o[v] = (o[v] || 0) + k * c; return o; };

/** Phase-1 simplex: is there x ≥ 0 with every row  sum(a·x) ≥ b  (b ≥ 0)? */
function feasible(rows, vars) {
  const m = rows.length; const n = vars.length;
  // columns: x (n), surplus s (m), artificial r (m); rhs
  const W = n + 2 * m + 1;
  const T = rows.map((row, i) => { const t = Array(W).fill(0); vars.forEach((v, j) => { t[j] = row.a[v] || 0; }); t[n + i] = -1; t[n + m + i] = 1; t[W - 1] = row.b; return t; });
  const basis = rows.map((_, i) => n + m + i);
  const cost = Array(W).fill(0);
  for (let i = 0; i < m; i++) for (let j = 0; j < W; j++) cost[j] -= T[i][j];
  for (let i = 0; i < m; i++) cost[n + m + i] += 1;
  for (let iter = 0; iter < 500; iter++) {
    let enter = -1;
    for (let j = 0; j < W - 1; j++) if (cost[j] < -1e-9) { enter = j; break; } // Bland
    if (enter < 0) break;
    let leave = -1; let best = Infinity;
    for (let i = 0; i < m; i++) if (T[i][enter] > 1e-9) { const r = T[i][W - 1] / T[i][enter]; if (r < best - 1e-12 || (Math.abs(r - best) < 1e-12 && basis[i] < basis[leave])) { best = r; leave = i; } }
    if (leave < 0) return true; // unbounded phase-1 cannot happen; treat as feasible
    const p = T[leave][enter];
    for (let j = 0; j < W; j++) T[leave][j] /= p;
    for (let i = 0; i < m; i++) if (i !== leave && Math.abs(T[i][enter]) > 1e-12) { const f = T[i][enter]; for (let j = 0; j < W; j++) T[i][j] -= f * T[leave][j]; }
    const f = cost[enter]; for (let j = 0; j < W; j++) cost[j] -= f * T[leave][j];
    basis[leave] = enter;
  }
  return -cost[W - 1] < 1e-7;
}

const REL_ROWS = (L, op, R) => { // L op R  → rows of form a·x ≥ b
  const d = add(L, R, -1);
  const neg = add({}, d, -1);
  if (op === '>') return [{ a: d, b: 1 }];
  if (op === '≥') return [{ a: d, b: 0 }];
  if (op === '=') return [{ a: d, b: 0 }, { a: neg, b: 0 }];
  if (op === '<') return [{ a: neg, b: 1 }];
  return [{ a: neg, b: 0 }]; // ≤
};
const NEGATE = { '>': '≤', '≥': '<', '=': null, '<': '≥', '≤': '>' };

export function lineRows(lines, vars) {
  const rows = vars.map((v) => ({ a: { [v]: 1 }, b: 1 }));
  for (const { nodes, ops } of lines) ops.forEach((op, i) => rows.push(...REL_ROWS(nodes[i], op, nodes[i + 1])));
  return rows;
}
/** 'T' if the conclusion must hold, 'F' if it can never hold, 'U' otherwise. */
export function judgeRows(rows, vars, { L, op, R }) {
  const canHold = op === '=' ? feasible([...rows, ...REL_ROWS(L, '=', R)], vars) : feasible([...rows, ...REL_ROWS(L, op, R)], vars);
  const canFail = op === '='
    ? feasible([...rows, ...REL_ROWS(L, '>', R)], vars) || feasible([...rows, ...REL_ROWS(L, '<', R)], vars)
    : feasible([...rows, ...REL_ROWS(L, NEGATE[op], R)], vars);
  return canHold && !canFail ? 'T' : !canHold ? 'F' : 'U';
}

export const exprText = (e) => {
  const parts = Object.entries(e).filter(([, c]) => c).map(([v, c]) => `${c === 1 ? '' : c}${v}`);
  return parts.length > 1 ? `(${parts.join(' + ')})` : parts[0];
};
const bare = (s) => s.replace(/^\((.*)\)$/, '$1');
const lineText = ({ nodes, ops }) => nodes.map((n, i) => (i ? ` ${ops[i - 1]} ` : '') + exprText(n)).join('');

const LETTER_SETS = [['A', 'B', 'C', 'D', 'E', 'F', 'G'], ['P', 'Q', 'R', 'S', 'T', 'U', 'V'], ['ก', 'ข', 'ค', 'ง', 'จ', 'ฉ', 'ช'], ['K', 'L', 'M', 'N', 'O', 'W', 'X']];

/** One condition group (2 lines, ≤ 7 letters) and 5 paired-conclusion questions, exam style. */
export function symbolGroup(R, level) {
  for (let tries = 0; tries < 400; tries++) {
    const Ls = R.pick(LETTER_SETS);
    const node = (v) => {
      const roll = R.next();
      if (level >= 2 && roll < 0.22) return { [v]: R.pick([2, 3]) };
      return { [v]: 1 };
    };
    // line 1: 5 nodes over letters 0..4 (one node may be a sum of two letters)
    const n1 = [0, 1, 2, 3, 4].map((i) => node(Ls[i]));
    const sumAt = level >= 2 && R.next() < 0.7 ? R.int(1, 3) : -1;
    const used1 = Ls.slice(0, 5);
    if (sumAt >= 0) n1[sumAt] = add(n1[sumAt], { [Ls[5]]: R.pick([1, 1, 2]) });
    const ops1 = [0, 1, 2, 3].map(() => R.pick(['>', '>', '≥', '<', '<', '≤', '=']));
    // line 2: links one letter of line 1 with the remaining letters
    const fresh = Ls.slice(sumAt >= 0 ? 6 : 5);
    const link = R.pick(used1);
    const n2 = R.shuffle([{ [link]: R.pick([1, 1, 2]) }, ...fresh.map((v) => node(v)), node(R.pick(used1.filter((v) => v !== link)))]).slice(0, 3);
    if (!n2.some((n) => link in n)) n2[0] = { [link]: 1 };
    const ops2 = n2.slice(1).map(() => R.pick(['>', '≥', '<', '≤', '=']));
    const lines = [{ nodes: n1, ops: ops1 }, { nodes: n2, ops: ops2 }];
    const vars = [...new Set(lines.flatMap((l) => l.nodes.flatMap((n) => Object.keys(n))))];
    if (vars.length > 7) continue;
    const rows = lineRows(lines, vars);
    if (!feasible(rows, vars)) continue;
    // candidate conclusions: compare single letters, nodes, and small sums
    const atoms = [...vars.map((v) => ({ [v]: 1 })), ...lines.flatMap((l) => l.nodes).filter((n) => Object.keys(n).length > 1 || Object.values(n)[0] > 1)];
    const cands = [];
    for (let k = 0; k < 60; k++) {
      let A = R.pick(atoms); let B = R.pick(atoms);
      if (level >= 3 && R.next() < 0.25) { const extra = R.pick(atoms); if (!Object.keys(extra).some((v) => v in A)) A = add(A, extra); }
      if (Object.keys(add(A, B, -1)).every((v) => !add(A, B, -1)[v])) continue;
      if (Object.keys(A).some((v) => v in B)) continue;
      const op = R.pick(['>', '<', '≥', '≤', '>', '<', '=']);
      const c = { L: A, op, R: B };
      cands.push({ ...c, text: `${bare(exprText(A))} ${op} ${bare(exprText(B))}`, v: judgeRows(rows, vars, c) });
    }
    const uniq = [...new Map(cands.map((c) => [c.text, c])).values()];
    const byV = { T: uniq.filter((c) => c.v === 'T'), F: uniq.filter((c) => c.v === 'F'), U: uniq.filter((c) => c.v === 'U') };
    if (byV.T.length < 3 || byV.U.length < 3 || byV.F.length < 2) continue;
    const condText = `${lineText(lines[0])}\n${lineText(lines[1])} (ทุกตัวอักษรมีค่ามากกว่าศูนย์)`;
    const qs = [];
    const targets = R.shuffle([0, 1, 2, 3, R.int(0, 3)]);
    const usedTexts = new Set();
    for (const t of targets) {
      const want = t === 0 ? ['T', 'T'] : t === 1 ? ['F', 'F'] : t === 2 ? ['U', 'U'] : R.shuffle([R.pick(['T', 'F', 'U']), null]);
      if (t === 3) want[want.indexOf(null)] = R.pick(['T', 'F', 'U'].filter((x) => x !== want.find(Boolean)));
      const pick = (v) => R.shuffle(byV[v]).find((c) => !usedTexts.has(c.text));
      const c1 = pick(want[0]); if (!c1) break; usedTexts.add(c1.text);
      const c2 = pick(want[1]); if (!c2) break; usedTexts.add(c2.text);
      qs.push({
        slug: 'symbol-logic', difficulty: level,
        stem: `เงื่อนไข\n${condText}\nข้อสรุป 1) ${c1.text}\nข้อสรุป 2) ${c2.text}`,
        choices: [...PAIR4], answer_index: pairAnswer(c1.v, c2.v),
        explanation: `ต่อเงื่อนไขสองบรรทัดผ่านตัวอักษรที่ใช้ร่วมกัน แล้วพิจารณาทิศของเครื่องหมาย (ตัวคูณและผลบวกใช้ได้เพราะทุกตัวมากกว่าศูนย์): ข้อสรุป 1) ${c1.text} ${VERDICT_TH[c1.v]} · ข้อสรุป 2) ${c2.text} ${VERDICT_TH[c2.v]}`,
        group: condText,
      });
    }
    if (qs.length === 5) return qs;
  }
  throw new Error('symbol group generation failed');
}

// ================================================================ เงื่อนไขภาษา: จัดลำดับและจับคู่ (ตรวจด้วยการไล่ทุกกรณี)
const NAMES = [['ก้อง', 'ข้าว', 'เค้ก', 'ดาว', 'ต้น'], ['นิด', 'น้อย', 'แนน', 'นุ่น', 'นัท'], ['พลอย', 'ภูมิ', 'ฟ้า', 'เพชร', 'ปอนด์'], ['มานพ', 'มาลี', 'มีนา', 'เมษ', 'มด']];
const ATTRS = [
  { intro: 'ใส่เสื้อคนละสี', vals: ['แดง', 'เขียว', 'ขาว', 'ดำ', 'เหลือง'], say: (v) => `ใส่เสื้อสี${v}` },
  { intro: 'ดื่มเครื่องดื่มคนละอย่าง', vals: ['ชา', 'กาแฟ', 'นม', 'น้ำส้ม', 'โกโก้'], say: (v) => `ดื่ม${v}` },
  { intro: 'เล่นกีฬาคนละชนิด', vals: ['ฟุตบอล', 'แบดมินตัน', 'ว่ายน้ำ', 'วิ่ง', 'ปิงปอง'], say: (v) => `เล่น${v}` },
];
const SCENES = [
  { intro: (ps) => `${ps.join(' ')} มาถึงที่ทำงานคนละเวลา (ลำดับที่ 1 คือมาถึงก่อนสุด)`, pos: (k) => `มาถึงเป็นลำดับที่ ${k}`, before: 'มาถึงก่อน', after: 'มาถึงหลัง', adj: 'มาถึงติดกัน' },
  { intro: (ps) => `${ps.join(' ')} นั่งเก้าอี้ 5 ตัวเรียงเป็นแถวจากซ้ายไปขวา (ตัวที่ 1 อยู่ซ้ายสุด)`, pos: (k) => `นั่งตัวที่ ${k}`, before: 'นั่งทางซ้ายของ', after: 'นั่งทางขวาของ', adj: 'นั่งติดกัน' },
  { intro: (ps) => `${ps.join(' ')} สอบสัมภาษณ์ทีละคน (ลำดับที่ 1 เข้าห้องก่อน)`, pos: (k) => `เข้าสอบเป็นคนที่ ${k}`, before: 'เข้าสอบก่อน', after: 'เข้าสอบหลัง', adj: 'เข้าสอบต่อกัน' },
];
const perms = (a) => (a.length <= 1 ? [a] : a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map((p) => [x, ...p])));
const PERM5 = perms([0, 1, 2, 3, 4]);

/** One scenario and 5 paired-conclusion questions. World = (order of people, attribute of each person). */
export function puzzleGroup(R, level) {
  for (let tries = 0; tries < 300; tries++) {
    const people = R.pick(NAMES); const scene = R.pick(SCENES); const attr = R.pick(ATTRS);
    // world: pos[p] in 0..4, att[p] index into attr.vals
    const worlds = [];
    for (const pos of PERM5) for (const att of PERM5) worlds.push({ pos, att });
    const clauses = [];
    const P = () => R.int(0, 4);
    const makeClause = () => {
      const a = P(); let b = P(); while (b === a) b = P();
      const k = R.int(1, 5); const v = R.int(0, 4);
      return R.pick([
        { text: `${people[a]}${scene.before}${people[b]}`, f: (w) => w.pos[a] < w.pos[b] },
        { text: `${people[a]}${scene.pos(k)}`, f: (w) => w.pos[a] === k - 1 },
        { text: `${people[a]}ไม่ได้${scene.pos(k)}`, f: (w) => w.pos[a] !== k - 1 },
        { text: `${people[a]}และ${people[b]}${scene.adj}`, f: (w) => Math.abs(w.pos[a] - w.pos[b]) === 1 },
        { text: `${people[a]}${attr.say(attr.vals[v])}`, f: (w) => w.att[a] === v },
        { text: `คนที่${attr.say(attr.vals[v])} ${scene.before}${people[a]}`, f: (w) => { const p = w.att.indexOf(v); return p !== a && w.pos[p] < w.pos[a]; } },
        { text: `คนที่${scene.pos(k)} ${attr.say(attr.vals[v])}`, f: (w) => w.att[w.pos.indexOf(k - 1)] === v },
        { text: `${people[a]}ไม่ได้${attr.say(attr.vals[v])}`, f: (w) => w.att[a] !== v },
      ]);
    };
    let alive = worlds;
    for (let c = 0; c < 12 && alive.length > 6; c++) {
      const cl = makeClause();
      const next = alive.filter(cl.f);
      if (next.length === 0 || next.length === alive.length) continue;
      clauses.push(cl); alive = next;
    }
    if (alive.length < 2 || alive.length > 6 || clauses.length > 9) continue;
    const verdict = (cl) => { const n = alive.filter(cl.f).length; return n === alive.length ? 'T' : n === 0 ? 'F' : 'U'; };
    const cands = [...new Map([...Array(80)].map(() => makeClause()).filter((c) => !clauses.some((x) => x.text === c.text)).map((c) => [c.text, { ...c, v: verdict(c) }])).values()];
    const byV = { T: cands.filter((c) => c.v === 'T'), F: cands.filter((c) => c.v === 'F'), U: cands.filter((c) => c.v === 'U') };
    if (byV.T.length < 3 || byV.F.length < 3 || byV.U.length < 3) continue;
    const intro = `${scene.intro(people)} และ${attr.intro} ได้แก่ ${attr.vals.join(' ')} โดยมีเงื่อนไขดังนี้\n${clauses.map((c, i) => `${i + 1}. ${c.text}`).join('\n')}`;
    const qs = []; const used = new Set();
    for (const t of R.shuffle([0, 1, 2, 3, R.int(0, 3)])) {
      let want;
      if (t < 3) want = [['T', 'T'], ['F', 'F'], ['U', 'U']][t];
      else { const a = R.pick(['T', 'F', 'U']); want = R.shuffle([a, R.pick(['T', 'F', 'U'].filter((x) => x !== a))]); }
      const pick = (v) => R.shuffle(byV[v]).find((c) => !used.has(c.text));
      const c1 = pick(want[0]); if (!c1) break; used.add(c1.text);
      const c2 = pick(want[1]); if (!c2) break; used.add(c2.text);
      qs.push({
        slug: 'language-logic', difficulty: level,
        stem: `${intro}\nข้อสรุป 1) ${c1.text}\nข้อสรุป 2) ${c2.text}`,
        choices: [...PAIR4], answer_index: pairAnswer(c1.v, c2.v),
        explanation: `ไล่ทุกกรณีที่เป็นไปได้ตามเงื่อนไข (เหลือ ${alive.length} แบบ): ข้อสรุป 1) ${c1.text} ${VERDICT_TH[c1.v]} · ข้อสรุป 2) ${c2.text} ${VERDICT_TH[c2.v]} (จริง = ถูกทุกกรณี, ไม่จริง = ผิดทุกกรณี, ไม่แน่ชัด = บางกรณีถูกบางกรณีผิด)`,
        group: intro,
      });
    }
    if (qs.length === 5) return qs;
  }
  throw new Error('puzzle generation failed');
}

// ================================================================ อุปมาอุปไมยแบบเลือกคู่
export function analogyPair(R, level, GROUPS) {
  for (let t = 0; t < 100; t++) {
    const g = R.pick(GROUPS);
    if (g.pairs.length < 2) continue;
    const [p, q] = R.sample(g.pairs, 2);
    const others = GROUPS.filter((x) => x !== g && x.rel !== g.rel);
    const distract = R.sample(others, 3).map((o) => R.pick(o.pairs)).map((x) => `${x[0]} : ${x[1]}`);
    const { choices, answer_index } = choicesFrom(R, `${q[0]} : ${q[1]}`, distract);
    return { slug: 'analogy', difficulty: Math.max(level, g.lv || 1), stem: `${p[0]} : ${p[1]} :: ? : ?`, choices, answer_index, explanation: `${p[0]} ${g.rel} ${p[1]} คู่ที่มีความสัมพันธ์แบบเดียวกันคือ ${q[0]} ${g.rel} ${q[1]}` };
  }
  throw new Error('analogy pair failed');
}

// ================================================================ อนุกรมแบบข้อสอบช่วงหลัง
const SERIES2 = [
  (R) => { const a = R.pick([0.1, 0.2, 0.3, 0.5]); const r = R.pick([2, 3]); const t = [...Array(5)].map((_, i) => Math.round(a * r ** i * 1000) / 1000); return { t, next: Math.round(t[4] * r * 1000) / 1000, why: `คูณ ${r} ทุกครั้ง` }; },
  (R) => { const a = R.int(10, 40); const ups = R.pick([[7, 2, -3, -8], [9, 5, 1, -3], [6, 3, 0, -3], [10, 6, 2, -2]]); const t = [a]; for (const d of ups) t.push(t[t.length - 1] + d); const d5 = ups[3] - (ups[0] - ups[1]); return { t, next: t[4] + d5, why: `ผลต่าง ${ups.join(', ')} ลดลงทีละ ${ups[0] - ups[1]} ตัวถัดไปบวก ${d5}` }; },
  (R) => { const a = R.int(20, 40); const d1 = R.int(10, 16); const d2 = R.int(4, 8); const t = [a]; for (let i = 0; i < 5; i++) t.push(t[i] + (i % 2 === 0 ? -d1 : d2)); return { t, next: t[5] + d2, why: `ลบ ${d1} สลับกับบวก ${d2} ตัวถัดไปต้องบวก ${d2}` }; },
  (R) => { const x = -R.int(5, 9); const y = R.int(8, 12); const t = []; for (let i = 0; i < 4; i++) { t.push(x + 3 * i); t.push(y - 3 * i); } return { t: t.slice(0, 7), next: t[7], why: `แยกเป็นสองชุด ตำแหน่งคี่ ${x}, ${x + 3}, ... เพิ่มทีละ 3 ตำแหน่งคู่ ${y}, ${y - 3}, ... ลดทีละ 3` }; },
  (R) => { const a = R.int(2, 9); const t = [a]; for (const k of [2, 3, 4, 5]) t.push(t[t.length - 1] * k); return { t, next: t[4] * 6, why: 'คูณด้วย 2, 3, 4, 5 ตามลำดับ ตัวถัดไปคูณ 6' }; },
  (R) => { const a = R.int(60, 90); const d0 = R.int(3, 9); const t = [a]; for (let i = 0; i < 4; i++) t.push(t[i] + d0 + 8 * i); return { t, next: t[4] + d0 + 32, why: `ผลต่าง ${d0}, ${d0 + 8}, ${d0 + 16}, ${d0 + 24} เพิ่มทีละ 8 ตัวถัดไปบวก ${d0 + 32}` }; },
  (R) => { const a = R.int(2, 9); const b = R.int(10, 19); const t = [a, b]; for (let i = 2; i < 5; i++) t.push(t[i - 1] + t[i - 2]); return { t, next: t[3] + t[4], why: 'ตัวถัดไปคือผลบวกของสองตัวก่อนหน้า' }; },
  (R) => { const s = R.int(9, 15); const t = [...Array(5)].map((_, i) => (s + i) ** 2 - (s + i)); return { t, next: (s + 5) ** 2 - (s + 5), why: `n² − n เมื่อ n = ${s}, ${s + 1}, ... ตัวถัดไป n = ${s + 5}` }; },
  (R) => { const a = R.int(200, 240); const t = [a]; for (let i = 1; i <= 4; i++) t.push(t[i - 1] + (2 * i - 1) ** 2); return { t, next: t[4] + 81, why: 'ผลต่างเป็นกำลังสองของเลขคี่ 1, 9, 25, 49 ตัวถัดไปบวก 81' }; },
  (R) => { const a = R.int(5, 12); const b = R.int(15, 25); const t = []; for (let i = 0; i < 5; i++) { t.push(a + 3 * i); t.push(b + 6 * i); } return { t: t.slice(0, 9), next: t[9], why: `แยกตำแหน่งคี่ ${a}, ${a + 3}, ... เพิ่มทีละ 3 และตำแหน่งคู่ ${b}, ${b + 6}, ... เพิ่มทีละ 6` }; },
  (R) => { const a = R.int(1, 5); const b = R.int(20, 40); const t = [a, b, a + b]; t.push(t[1] + t[2]); t.push(t[2] + t[3]); return { t, next: t[3] + t[4], why: 'ตัวถัดไปคือผลบวกของสองตัวก่อนหน้า' }; },
];

export function series2(R, level) {
  for (let tries = 0; tries < 200; tries++) {
    const g = R.pick(SERIES2)(R);
    if (!g) continue;
    const { t, next, why } = g;
    if (t.some((x) => !Number.isFinite(x)) || !Number.isFinite(next)) continue;
    const isDec = !Number.isInteger(next);
    const spread = isDec ? next / 3 : Math.max(2, Math.round(Math.abs(next) * 0.04));
    const raw = isDec ? [next * 10, next / 10, next * 2, next * 3 / 2].map((x) => Math.round(x * 1000) / 1000) : [next + spread, next - spread, next + 2 * spread, next - 2 * spread, next + 1, next - 1];
    const { choices, answer_index } = choicesFrom(R, fmt(next), raw.filter((x) => x !== next).map(fmt));
    return { slug: 'number-series', difficulty: Math.max(2, level), stem: `${t.map(fmt).join(', ')}, ...\nตัวเลขถัดไปคือข้อใด`, choices, answer_index, explanation: `${why} ดังนั้นตัวถัดไปคือ ${fmt(next)}` };
  }
  throw new Error('series2 failed');
}

// ================================================================ โจทย์คณิตแบบข้อสอบช่วงหลัง
const MATH2 = [
  (R) => { const c = R.int(1, 3); const steps = []; let v = 1; for (const x of [2, 3, 4, 5]) { v = v + x - c; steps.push(v); } return { stem: `กำหนดให้ A*B = A + B − ${c} จงหาค่าของ 1*2*3*4*5 (คำนวณจากซ้ายไปขวา)`, ans: v, why: `1*2 = ${steps[0]}, *3 = ${steps[1]}, *4 = ${steps[2]}, *5 = ${steps[3]}` }; },
  (R) => { const k = R.int(2, 4); const a = R.int(2, 5); const b = R.int(2, 6); const c = R.int(2, 9); const ab = a * b; const v = k * ab - c; return { stem: `ถ้า A*B = ${k}A − B และ A#B = AB แล้ว (${a}#${b})*${c} มีค่าเท่ากับเท่าใด`, ans: v, why: `${a}#${b} = ${ab} แล้ว ${ab}*${c} = ${k}×${ab} − ${c} = ${v}` }; },
  (R) => { const tea = R.int(30, 60); const cof = R.int(25, 55); const both = R.int(5, 20); const none = R.int(3, 15); return { stem: `สำรวจพนักงานพบว่า มีผู้ชอบดื่มชา ${tea} คน ชอบดื่มกาแฟ ${cof} คน ชอบทั้งสองอย่าง ${both} คน และไม่ชอบทั้งสองอย่าง ${none} คน มีพนักงานทั้งหมดกี่คน`, ans: tea + cof - both + none, unit: ' คน', why: `${tea} + ${cof} − ${both} + ${none} = ${tea + cof - both + none} คน (หักคนที่นับซ้ำ)` }; },
  (R) => { const h = R.int(3, 9) * 10; const area = h * h; return { stem: `รูปสามเหลี่ยมมีฐานยาวเป็นสองเท่าของความสูง และมีพื้นที่ ${fmt(area)} ตารางเซนติเมตร ความสูงยาวกี่เซนติเมตร`, ans: h, unit: ' ซม.', why: `พื้นที่ = ½ × 2h × h = h² จึงได้ h = √${fmt(area)} = ${h} ซม.` }; },
  (R) => { const w = R.int(3, 6); const l = R.int(w + 1, 9); const h = R.int(3, 4); const ans = 2 * (w + l) * h; return { stem: `ห้องกว้าง ${w} เมตร ยาว ${l} เมตร สูง ${h} เมตร ต้องการทาสีผนังทั้ง 4 ด้าน (ไม่รวมพื้นและเพดาน ไม่หักประตูหน้าต่าง) ต้องทาสีพื้นที่กี่ตารางเมตร`, ans, unit: ' ตร.ม.', why: `2 × (${w} + ${l}) × ${h} = ${ans} ตร.ม.` }; },
  (R) => { const set = R.pick([[15, 30, 45, 60], [10, 15, 20, 30], [12, 18, 24, 36], [20, 30, 40, 60]]); const g = (a, b) => (b ? g(b, a % b) : a); const l = set.reduce((x, y) => (x * y) / g(x, y)); const hh = 9 + Math.floor(l / 60); const mm = l % 60; return { stem: `นาฬิกา 4 เรือนดังทุก ${set.join(', ')} นาทีตามลำดับ ถ้าดังพร้อมกันครั้งแรกเวลา 09.00 น. จะดังพร้อมกันอีกครั้งเวลาใด`, ansText: `${String(hh).padStart(2, '0')}.${String(mm).padStart(2, '0')} น.`, alt: [l + 30, l + 60, l / 2, l * 2].map((m) => `${String(9 + Math.floor(m / 60)).padStart(2, '0')}.${String(m % 60).padStart(2, '0')} น.`), why: `ค.ร.น. ของ ${set.join(', ')} คือ ${l} นาที จึงดังพร้อมกันอีกครั้งเวลา ${String(hh).padStart(2, '0')}.${String(mm).padStart(2, '0')} น.` }; },
  (R) => { const per = R.pick([30, 35, 40]); const rows = R.int(10, 18); const extra = R.int(2, 6) * 10; const newPer = R.pick([40, 45, 50, 60, 70].filter((x) => x > per)); const total = per * rows + extra; return total % newPer === 0 ? { stem: `จัดนักกีฬาเป็นแถว แถวละ ${per} คน ได้ ${rows} แถวพอดี ต่อมามีนักกีฬาเพิ่มอีก ${extra} คน ถ้าจัดใหม่แถวละ ${newPer} คน จะได้กี่แถว`, ans: total / newPer, unit: ' แถว', why: `นักกีฬาทั้งหมด ${per}×${rows} + ${extra} = ${total} คน ÷ ${newPer} = ${total / newPer} แถว` } : null; },
  (R) => { const buy = R.int(10, 40) * 10000; const pct = R.pick([2, 4, 5, 8, 10, 12, 15]); const loss = R.next() < 0.5; const sell = buy * (100 + (loss ? -pct : pct)) / 100; return { stem: `ซื้อทองราคา ${fmt(buy)} บาท ขายไปในราคา ${fmt(sell)} บาท ${loss ? 'ขาดทุน' : 'กำไร'}กี่เปอร์เซ็นต์`, ans: pct, unit: '%', why: `${loss ? 'ขาดทุน' : 'กำไร'} ${fmt(Math.abs(sell - buy))} ÷ ${fmt(buy)} × 100 = ${pct}%` }; },
  (R) => { const cost = R.pick([200, 400, 600, 800, 1000]); const p = R.pick([50, 100, 150, 200]); return { stem: `ร้านค้าซื้อโต๊ะมาราคา ${fmt(cost)} บาท ต้องการกำไร ${p}% ต้องขายราคาเท่าใด`, ans: cost * (100 + p) / 100, unit: ' บาท', why: `${fmt(cost)} × ${(100 + p) / 100} = ${fmt(cost * (100 + p) / 100)} บาท` }; },
  (R) => { const L = R.pick([300, 400, 600]); const a = R.pick([3, 4, 5]); const b = R.pick([1, 2, 3].filter((x) => x < a)); const t = L / (a + b); return Number.isInteger(t) ? { stem: `สองคนวิ่งรอบสนามวงกลมยาว ${L} เมตร ออกจากจุดเดียวกันพร้อมกันแต่วิ่งสวนทางกัน คนหนึ่งวิ่ง ${a} เมตร/วินาที อีกคน ${b} เมตร/วินาที จะพบกันครั้งแรกเมื่อเวลาผ่านไปกี่วินาที`, ans: t, unit: ' วินาที', why: `วิ่งสวนทาง ความเร็วรวม ${a + b} ม./วินาที ระยะ ${L} ม. ใช้เวลา ${L} ÷ ${a + b} = ${t} วินาที` } : null; },
  (R) => { const price = R.int(10, 40) * 1000; const d1 = R.pick([5, 10]); const d2 = R.pick([2, 3, 5]); const v = price * (100 - d1) / 100 * (100 - d2) / 100; return Number.isInteger(v) ? { stem: `ร้านติดป้ายราคาโทรศัพท์ ${fmt(price)} บาท ซื้อเงินสดลด ${d1}% และถ้าเป็นสมาชิกลดเพิ่มอีก ${d2}% จากราคาหลังลด สมาชิกที่ซื้อเงินสดจ่ายกี่บาท`, ans: v, unit: ' บาท', why: `${fmt(price)} × ${(100 - d1) / 100} × ${(100 - d2) / 100} = ${fmt(v)} บาท` } : null; },
  (R) => { const d = R.int(2, 9); const s = R.int(d + 4, 40); return (s + d) % 2 === 0 ? { stem: `m และ n เป็นจำนวนเต็มบวก m > n ผลต่างของสองจำนวนเท่ากับ ${d} และผลบวกเท่ากับ ${s} ค่าของ m × n เท่ากับเท่าใด`, ans: ((s + d) / 2) * ((s - d) / 2), why: `m = (${s} + ${d}) ÷ 2 = ${(s + d) / 2}, n = ${(s - d) / 2} ดังนั้น m × n = ${((s + d) / 2) * ((s - d) / 2)}` } : null; },
  (R) => { const sq = R.int(4, 9); const w = R.int(2, 6); const l = R.int(w + 2, 16); const g = (a, b) => (b ? g(b, a % b) : a); const A = sq * sq; const B = w * l; const k = g(A, B); return { stem: `สี่เหลี่ยมจัตุรัสยาวด้านละ ${sq} ซม. และสี่เหลี่ยมผืนผ้ากว้าง ${w} ซม. ยาว ${l} ซม. อัตราส่วนพื้นที่สี่เหลี่ยมจัตุรัสต่อพื้นที่สี่เหลี่ยมผืนผ้าเท่ากับเท่าใด`, ansText: `${A / k} : ${B / k}`, alt: [`${B / k} : ${A / k}`, `${sq} : ${w + l}`, `${A / k + 1} : ${B / k}`, `${A / k} : ${B / k + 1}`], why: `พื้นที่ ${A} : ${B} ตัดทอนด้วย ${k} ได้ ${A / k} : ${B / k}` }; },
];

export function math2(R, level) {
  for (let tries = 0; tries < 300; tries++) {
    const q = R.pick(MATH2)(R);
    if (!q) continue;
    if (q.ansText) {
      const { choices, answer_index } = choicesFrom(R, q.ansText, q.alt.filter((x) => x !== q.ansText));
      return { slug: 'math-problems', difficulty: Math.max(2, level), stem: q.stem, choices, answer_index, explanation: q.why };
    }
    if (!Number.isInteger(q.ans) || q.ans < 3) continue;
    const unit = q.unit || '';
    const sp = unit === '%' ? 2 : Math.max(1, Math.round(q.ans * 0.08));
    const alt = [q.ans + sp, q.ans - sp, q.ans + 2 * sp, q.ans - 2 * sp, q.ans + 1, q.ans - 1].filter((x) => x > 0 && x !== q.ans);
    const { choices, answer_index } = choicesFrom(R, `${fmt(q.ans)}${unit}`, alt.map((x) => `${fmt(x)}${unit}`));
    return { slug: 'math-problems', difficulty: Math.max(2, level), stem: q.stem, choices, answer_index, explanation: q.why };
  }
  throw new Error('math2 failed');
}

// ================================================================ โอเปอเรต (ปี 2570: ข้อสอบชุด 5 ข้อ)
const OPS2570 = [
  (R) => { const a = R.int(2, 3); const x = R.int(2, 6); const y = R.int(2, 6); const z = R.int(2, 6); const inner = a * x + y; const ans = a * inner + z; return { stem: `กำหนดให้ A*B = ${a}A + B จงหาค่าของ (${x}*${y})*${z}`, ans, why: `${x}*${y} = ${a}×${x} + ${y} = ${inner} แล้ว ${inner}*${z} = ${a}×${inner} + ${z} = ${ans}` }; },
  (R) => { const x = R.int(3, 9); const y = R.int(1, 20); const ans = x * x - y; return ans > 0 ? { stem: `กำหนดให้ A#B = A² − B จงหาค่าของ ${x}#${y}`, ans, why: `${x}² − ${y} = ${x * x} − ${y} = ${ans}` } : null; },
  (R) => { const x = 2 * R.int(1, 8); const y = 2 * R.int(1, 8); const z = 2 * R.int(1, 8); const m = (x + y) / 2; const ans = (m + z) / 2; return Number.isInteger(ans) ? { stem: `กำหนดให้ A⊕B = (A + B) ÷ 2 จงหาค่าของ (${x}⊕${y})⊕${z}`, ans, why: `${x}⊕${y} = ${m} แล้ว ${m}⊕${z} = (${m} + ${z}) ÷ 2 = ${ans}` } : null; },
  (R) => { const b = R.int(2, 5); const x = R.int(4, 12); const rhs = x * b - x - b; return rhs > 0 ? { stem: `กำหนดให้ A*B = AB − A − B ถ้า x*${b} = ${rhs} แล้ว x มีค่าเท่าใด`, ans: x, why: `x*${b} = ${b}x − x − ${b} = ${b - 1}x − ${b} = ${rhs} จึงได้ x = (${rhs} + ${b}) ÷ ${b - 1} = ${x}` } : null; },
  (R) => { const x = R.int(2, 6); const y = R.int(1, 5); const z = R.int(1, 9); const d = x + 2 * y; const ans = 2 * d - z; return ans > 0 ? { stem: `กำหนดให้ a∆b = a + 2b และ a∇b = 2a − b จงหาค่าของ (${x}∆${y})∇${z}`, ans, why: `${x}∆${y} = ${x} + 2×${y} = ${d} แล้ว ${d}∇${z} = 2×${d} − ${z} = ${ans}` } : null; },
  (R) => { const x = R.int(2, 3); const y = R.int(2, 3); const z = 2; const inner = x ** y; const ans = inner ** z; return { stem: `กำหนดให้ A*B = A^B (A ยกกำลัง B) จงหาค่าของ (${x}*${y})*${z}`, ans, why: `${x}*${y} = ${x}^${y} = ${inner} แล้ว ${inner}*${z} = ${inner}^${z} = ${ans}` }; },
  (R) => { const k = R.int(2, 5); const x = R.int(3, 9); const y = R.int(2, 8); const ans = k * (x + y) - x * y; return ans > 0 ? { stem: `กำหนดให้ A◇B = ${k}(A + B) − AB จงหาค่าของ ${x}◇${y}`, ans, why: `${k}(${x} + ${y}) − ${x}×${y} = ${k * (x + y)} − ${x * y} = ${ans}` } : null; },
];
export function operation(R, level) {
  for (let t = 0; t < 300; t++) {
    const q = R.pick(OPS2570)(R);
    if (!q || !Number.isInteger(q.ans) || q.ans < 2) continue;
    const sp = Math.max(1, Math.round(q.ans * 0.1));
    const alt = [q.ans + sp, q.ans - sp, q.ans + 2 * sp, q.ans - 2 * sp, q.ans + 1, q.ans - 1].filter((x) => x > 0 && x !== q.ans);
    const { choices, answer_index } = choicesFrom(R, fmt(q.ans), alt.map(fmt));
    return { slug: 'math-problems', difficulty: Math.max(2, level), stem: q.stem, choices, answer_index, explanation: q.why };
  }
  throw new Error('operation failed');
}

// ================================================================ เรียงลำดับข้อความ (ปี 2570)
const TH_LABELS = ['ก', 'ข', 'ค', 'ง'];
/** `parts` are written in the correct order; labels are shuffled and the key is the label sequence of that order. */
export function ordering(R, item) {
  const labelOf = R.shuffle([0, 1, 2, 3]); // labelOf[i] = label index shown for part i
  const shown = [0, 1, 2, 3].map((l) => item.parts[labelOf.indexOf(l)]);
  const key = [0, 1, 2, 3].map((i) => TH_LABELS[labelOf[i]]).join(' ');
  const perms = [];
  const all = (a, p = []) => (a.length ? a.forEach((x, i) => all([...a.slice(0, i), ...a.slice(i + 1)], [...p, x])) : perms.push(p.join(' ')));
  all(TH_LABELS);
  const { choices, answer_index } = choicesFrom(R, key, perms.filter((p) => p !== key));
  return {
    slug: 'thai-usage', difficulty: item.lv,
    stem: `ข้อใดเรียงลำดับข้อความต่อไปนี้ได้ถูกต้องและสัมพันธ์กันที่สุด\n${shown.map((s, i) => `${TH_LABELS[i]}. ${s}`).join('\n')}`,
    choices, answer_index, explanation: `ลำดับที่ถูกคือ ${key}: ${item.why}`,
  };
}
