// Seeded generators for แนวข้อสอบตามปี: every answer is computed by code, never typed by hand.
// Each generator returns { slug, difficulty, stem, choices: [4], answer_index, explanation }.
// Same seed → same questions, so the migration and the SQL file always produce identical sets.

export function rng(seedText) {
  let h = 1779033703 ^ seedText.length;
  for (let i = 0; i < seedText.length; i++) { h = Math.imul(h ^ seedText.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  let a = h >>> 0;
  const next = () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const r = {
    next,
    int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)),
    pick: (arr) => arr[Math.floor(next() * arr.length)],
    shuffle: (arr) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; },
    sample: (arr, n) => r.shuffle(arr).slice(0, n),
  };
  return r;
}

const fmt = (n) => (Number.isInteger(n) ? n.toLocaleString('en-US') : String(Math.round(n * 100) / 100));

/** Correct answer + distractors → 4 unique shuffled choices. */
export function choicesFrom(R, correct, distractors) {
  const c = String(correct);
  const pool = [...new Set(distractors.map(String))].filter((d) => d !== c);
  if (pool.length < 3) throw new Error(`not enough distractors for ${c}`);
  const all = R.shuffle([c, ...R.sample(pool, 3)]);
  return { choices: all, answer_index: all.indexOf(c) };
}

const numericDistractors = (R, ans, spread) => {
  const out = new Set();
  const step = Math.max(1, Math.round(Math.abs(ans) * 0.05));
  for (const d of [1, 2, 3, -1, -2, -3]) out.add(ans + d * (spread || step));
  for (const d of [step * 2, -step * 2, step + 1, -(step + 1)]) out.add(ans + d);
  return R.shuffle([...out].filter((x) => x !== ans && x >= 0 || (ans < 0 && x !== ans))).map(fmt);
};

// ---------------------------------------------------------------- อนุกรม
const SERIES = [
  { lv: 1, make(R) { const a = R.int(2, 30); const d = R.pick([3, 4, 5, 6, 7, 8, 9, 11, 12, -3, -4, -6]); const t = [...Array(6)].map((_, i) => a + d * i + (d < 0 ? 60 : 0)); return { t, next: t[5] + d, why: `เพิ่มขึ้นทีละ ${d} คงที่ (อนุกรมเลขคณิต)`.replace('เพิ่มขึ้นทีละ -', 'ลดลงทีละ ') }; } },
  { lv: 1, make(R) { const a = R.int(1, 6); const r = R.pick([2, 3]); const t = [...Array(6)].map((_, i) => a * r ** i); return { t, next: t[5] * r, why: `แต่ละตัวคูณ ${r} (อนุกรมเรขาคณิต)` }; } },
  { lv: 1, make(R) { const a = R.int(1, 20); const d0 = R.int(1, 5); const k = R.int(1, 4); const t = [a]; for (let i = 0; i < 5; i++) t.push(t[i] + d0 + k * i); return { t, next: t[5] + d0 + k * 5, why: `ผลต่างเพิ่มขึ้นทีละ ${k}: ${[...Array(5)].map((_, i) => d0 + k * i).join(', ')} ตัวถัดไปบวก ${d0 + k * 5}` }; } },
  { lv: 2, make(R) { const m = R.pick([2, 3]); const c = R.pick([1, 2, 3, -1, -2]); let x = R.int(1, 5); const t = [x]; for (let i = 0; i < 5; i++) { x = x * m + c; t.push(x); } return { t, next: t[5] * m + c, why: `ตัวถัดไป = ตัวก่อนหน้า × ${m} ${c >= 0 ? '+' : '−'} ${Math.abs(c)}` }; } },
  { lv: 2, make(R) { const s = R.int(1, 6); const c = R.pick([0, 1, 2, -1, 3]); const t = [...Array(6)].map((_, i) => (s + i) ** 2 + c); return { t, next: (s + 6) ** 2 + c, why: `เป็นกำลังสองของ ${s}, ${s + 1}, ${s + 2}, ...${c ? ` ${c > 0 ? 'บวก' : 'ลบ'} ${Math.abs(c)}` : ''} ตัวถัดไปคือ ${s + 6}²${c ? (c > 0 ? ` + ${c}` : ` − ${-c}`) : ''}` }; } },
  { lv: 2, make(R) { const a = R.int(1, 5); const b = R.int(2, 7); const t = [a, b]; for (let i = 2; i < 7; i++) t.push(t[i - 1] + t[i - 2]); return { t, next: t[5] + t[6], why: 'ตัวถัดไปคือผลบวกของสองตัวก่อนหน้า', show: 7 }; } },
  { lv: 2, make(R) { const a = R.int(2, 20); const d1 = R.int(2, 6); const b = R.int(30, 60); const d2 = -R.int(2, 5); const t = []; for (let i = 0; i < 4; i++) { t.push(a + d1 * i, b + d2 * i); } return { t: t.slice(0, 7), next: t[7], why: `แยกตำแหน่งคี่: ${a}, ${a + d1}, ... เพิ่มทีละ ${d1} และตำแหน่งคู่: ${b}, ${b + d2}, ... ลดทีละ ${-d2} ตัวถัดไปอยู่ตำแหน่งคู่ = ${t[7]}`, show: 7 }; } },
  { lv: 3, make(R) { const a = R.int(1, 10); const d0 = R.int(1, 3); const r = 2; const t = [a]; let d = d0; for (let i = 0; i < 5; i++) { t.push(t[i] + d); d *= r; } return { t, next: t[5] + d, why: `ผลต่างคูณ 2 ทุกครั้ง: ${[...Array(5)].map((_, i) => d0 * 2 ** i).join(', ')} ตัวถัดไปบวก ${d}` }; } },
  { lv: 3, make(R) { const a = R.int(1, 3); const t = [a]; for (let i = 1; i < 6; i++) t.push(t[i - 1] * i); return { t, next: t[5] * 6, why: 'คูณด้วย 1, 2, 3, 4, 5 ตามลำดับ ตัวถัดไปคูณ 6' }; } },
  { lv: 3, make(R) { const primes = [2, 3, 5, 7, 11, 13, 17, 19]; const off = R.int(0, 1); const a = R.int(1, 15); const t = [a]; for (let i = 0; i < 5; i++) t.push(t[i] + primes[i + off]); return { t, next: t[5] + primes[5 + off], why: `ผลต่างเป็นจำนวนเฉพาะเรียงกัน: ${primes.slice(off, off + 5).join(', ')} ตัวถัดไปบวก ${primes[5 + off]}` }; } },
  { lv: 3, make(R) { const a = R.int(2, 9); const t = []; let x = a; for (let i = 0; i < 4; i++) { t.push(x); t.push(x * 2); x = x * 2 - R.int(1, 3); } return { t: t.slice(0, 7), next: t[6] * 2, why: 'เป็นคู่ (x, 2x) สลับกัน ตัวที่ 2, 4, 6 เท่ากับสองเท่าของตัวก่อนหน้า ตัวถัดไปจึงเท่ากับตัวที่ 7 × 2', show: 7 }; } },
];

export function series(R, level) {
  const pool = SERIES.filter((s) => s.lv <= level + 1 && s.lv >= level - 1);
  for (let tries = 0; tries < 50; tries++) {
    const g = R.pick(pool);
    const { t, next, why, show } = g.make(R);
    const terms = t.slice(0, show || 6);
    if (terms.some((x) => !Number.isFinite(x) || Math.abs(x) > 200000) || Math.abs(next) > 400000) continue;
    const { choices, answer_index } = choicesFrom(R, fmt(next), numericDistractors(R, next));
    return { slug: 'number-series', difficulty: g.lv, stem: `${terms.map(fmt).join(', ')}, ...\nตัวเลขถัดไปคือข้อใด`, choices, answer_index, explanation: `${why} ดังนั้นตัวถัดไปคือ ${fmt(next)}` };
  }
  throw new Error('series generation failed');
}

// ---------------------------------------------------------------- โจทย์คณิตศาสตร์
const PEOPLE = ['สมชาย', 'สมหญิง', 'วิภา', 'ธนา', 'มานี', 'ปิติ', 'ชูใจ', 'อารีย์', 'กมล', 'ประเสริฐ'];
const GOODS = ['พัดลม', 'หม้อหุงข้าว', 'โทรศัพท์', 'จักรยาน', 'โต๊ะทำงาน', 'เครื่องพิมพ์', 'กระเป๋า', 'นาฬิกา'];
const MATH = [
  (R) => { const cost = R.int(8, 60) * 50; const p = R.pick([10, 15, 20, 25, 30, 40]); const sell = cost * (100 + p) / 100; return { lv: 1, stem: `ร้านค้าซื้อ${R.pick(GOODS)}มาราคา ${fmt(cost)} บาท ต้องการกำไร ${p}% ต้องขายราคาเท่าใด`, ans: sell, unit: ' บาท', why: `ราคาขาย = ${fmt(cost)} × ${100 + p}/100 = ${fmt(sell)} บาท` }; },
  (R) => { const price = R.int(4, 40) * 100; const a = R.pick([10, 20, 25]); const b = R.pick([10, 20]); const final = price * (100 - a) / 100 * (100 - b) / 100; return { lv: 2, stem: `สินค้าติดป้ายราคา ${fmt(price)} บาท ลดราคา ${a}% แล้วลดอีก ${b}% จากราคาที่ลดแล้ว ราคาสุดท้ายเท่าใด`, ans: final, unit: ' บาท', why: `${fmt(price)} × ${(100 - a) / 100} × ${(100 - b) / 100} = ${fmt(final)} บาท (ลดสองต่อไม่เท่ากับลด ${a + b}%)` }; },
  (R) => { const x = R.int(3, 12); const y = R.int(x + 2, 24); const ok = (x * y) % (x + y) === 0; const ans = (x * y) / (x + y); return ok ? { lv: 2, stem: `${R.pick(PEOPLE)}ทำงานชิ้นหนึ่งเสร็จใน ${x} วัน ${R.pick(PEOPLE)}ทำงานเดียวกันเสร็จใน ${y} วัน ถ้าช่วยกันทำจะเสร็จในกี่วัน`, ans, unit: ' วัน', why: `ช่วยกันทำ = (${x} × ${y}) ÷ (${x} + ${y}) = ${fmt(ans)} วัน` } : null; },
  (R) => { const a = R.pick([40, 50, 60, 80]); const b = R.pick([40, 60, 80, 120].filter((v) => v !== a)); const avg = (2 * a * b) / (a + b); return Number.isInteger(avg) ? { lv: 3, stem: `ขับรถไปต่างจังหวัดด้วยความเร็ว ${a} กม./ชม. และขับกลับทางเดิมด้วยความเร็ว ${b} กม./ชม. ความเร็วเฉลี่ยตลอดการเดินทางเท่าใด`, ans: avg, unit: ' กม./ชม.', why: `ระยะทางไปและกลับเท่ากัน ความเร็วเฉลี่ย = 2ab/(a+b) = 2×${a}×${b}/(${a}+${b}) = ${avg} กม./ชม.` } : null; },
  (R) => { const n = R.int(4, 9); const avg = R.int(40, 80); const add = R.int(avg + 5, avg + 40); const ans = (n * avg + add) / (n + 1); return Number.isInteger(ans) ? { lv: 2, stem: `นักเรียน ${n} คน มีคะแนนเฉลี่ย ${avg} คะแนน เมื่อมีนักเรียนเพิ่มอีก 1 คน ได้ ${add} คะแนน คะแนนเฉลี่ยใหม่เท่าใด`, ans, unit: ' คะแนน', why: `ผลรวมใหม่ = ${n}×${avg} + ${add} = ${n * avg + add} หารด้วย ${n + 1} คน = ${ans}` } : null; },
  (R) => { const total = R.int(6, 30) * 1000; const a = R.int(1, 5); const b = R.int(1, 5); const c = R.int(1, 4); const s = a + b + c; return total % s === 0 ? { lv: 1, stem: `แบ่งเงิน ${fmt(total)} บาท ให้ ก ข ค ในอัตราส่วน ${a} : ${b} : ${c} ข ได้เงินเท่าใด`, ans: total * b / s, unit: ' บาท', why: `ข ได้ ${b} ส่วนจาก ${s} ส่วน = ${fmt(total)} × ${b}/${s} = ${fmt(total * b / s)} บาท` } : null; },
  (R) => { const p = R.int(2, 20) * 1000; const r = R.pick([2, 3, 4, 5, 6]); const t = R.int(2, 5); const i = p * r * t / 100; return { lv: 1, stem: `ฝากเงิน ${fmt(p)} บาท ได้ดอกเบี้ยเชิงเดียว ${r}% ต่อปี เป็นเวลา ${t} ปี จะได้ดอกเบี้ยทั้งหมดเท่าใด`, ans: i, unit: ' บาท', why: `ดอกเบี้ย = ${fmt(p)} × ${r}/100 × ${t} = ${fmt(i)} บาท` }; },
  (R) => { const old = R.int(10, 40) * 20; const p = R.pick([10, 20, 25, 30, 40, 50]); const up = R.next() < 0.5; const nw = old * (up ? 100 + p : 100 - p) / 100; return { lv: 1, stem: `ปีที่แล้วหน่วยงานมีผู้มาใช้บริการ ${fmt(old)} คน ปีนี้มี ${fmt(nw)} คน จำนวนผู้ใช้บริการ${up ? 'เพิ่มขึ้น' : 'ลดลง'}กี่เปอร์เซ็นต์`, ans: p, unit: '%', why: `การเปลี่ยนแปลง = ${fmt(Math.abs(nw - old))} ÷ ${fmt(old)} × 100 = ${p}%` }; },
  (R) => { const kid = R.int(5, 15); const k = R.pick([3, 4]); const yrs = R.int(3, 10); const parent = kid * k; return { lv: 2, stem: `ปัจจุบันพ่ออายุเป็น ${k} เท่าของลูก ซึ่งอายุ ${kid} ปี อีก ${yrs} ปีข้างหน้า ผลรวมอายุของทั้งสองคนเป็นเท่าใด`, ans: parent + kid + 2 * yrs, unit: ' ปี', why: `พ่ออายุ ${parent} ปี ลูก ${kid} ปี อีก ${yrs} ปีรวมกัน = ${parent + kid} + ${2 * yrs} = ${parent + kid + 2 * yrs} ปี` }; },
  (R) => { const v = R.pick([40, 50, 60, 72, 80, 90]); const mins = R.pick([20, 30, 45, 50, 75, 90]); const d = v * mins / 60; return Number.isInteger(d) ? { lv: 1, stem: `รถคันหนึ่งวิ่งด้วยความเร็ว ${v} กม./ชม. เป็นเวลา ${mins} นาที ได้ระยะทางกี่กิโลเมตร`, ans: d, unit: ' กม.', why: `ระยะทาง = ${v} × ${mins}/60 = ${d} กม.` } : null; },
  (R) => { const a = R.int(3, 9); const b = R.int(2, 8); const x = R.int(2, 9); const y = R.int(2, 9); const c1 = a * x + b * y; return { lv: 3, stem: `ซื้อปากกา ${a} ด้ามและดินสอ ${b} แท่ง จ่าย ${c1} บาท ถ้าปากกาด้ามละ ${x} บาท ดินสอราคาแท่งละเท่าใด`, ans: y, unit: ' บาท', why: `ค่าปากกา ${a}×${x} = ${a * x} บาท เหลือ ${c1 - a * x} บาทเป็นค่าดินสอ ${b} แท่ง = แท่งละ ${y} บาท` }; },
  (R) => { const total = R.int(30, 60); const pct = R.pick([20, 25, 40, 60, 75]); const n = total * pct / 100; return Number.isInteger(n) ? { lv: 1, stem: `ข้าราชการในกองหนึ่งมี ${total} คน เป็นผู้หญิง ${pct}% มีผู้ชายกี่คน`, ans: total - n, unit: ' คน', why: `ผู้หญิง ${total} × ${pct}/100 = ${n} คน ผู้ชาย = ${total} − ${n} = ${total - n} คน` } : null; },
];

export function mathProblem(R, level) {
  for (let tries = 0; tries < 200; tries++) {
    const q = R.pick(MATH)(R);
    // Every number in the question and the answer must be a whole number (no "962.5 คน").
    if (!q || Math.abs(q.lv - level) > 1 || !Number.isInteger(q.ans) || /\d\.\d/.test(q.stem)) continue;
    const spread = q.unit === '%' ? 5 : Math.max(1, Math.round(q.ans * 0.08));
    const distract = [q.ans + spread, q.ans - spread, q.ans + 2 * spread, q.ans - 2 * spread, Math.round(q.ans * 1.1), Math.round(q.ans * 0.9)].filter((x) => x > 0 && x !== q.ans);
    const { choices, answer_index } = choicesFrom(R, `${fmt(q.ans)}${q.unit}`, distract.map((x) => `${fmt(x)}${q.unit}`));
    return { slug: 'math-problems', difficulty: q.lv, stem: q.stem, choices, answer_index, explanation: q.why };
  }
  throw new Error('math generation failed');
}

// ---------------------------------------------------------------- ตาราง (5 ข้อต่อ 1 ตาราง)
const TABLE_TOPICS = [
  { title: 'จำนวนผู้ใช้บริการศูนย์บริการประชาชน (คน)', rows: ['เขต ก', 'เขต ข', 'เขต ค', 'เขต ง'] },
  { title: 'งบประมาณที่ได้รับจัดสรร (ล้านบาท)', rows: ['กองคลัง', 'กองช่าง', 'กองการศึกษา', 'กองสาธารณสุข'] },
  { title: 'จำนวนผู้สมัครสอบแยกตามวุฒิ (คน)', rows: ['ปวช.', 'ปวส.', 'ปริญญาตรี', 'ปริญญาโท'] },
  { title: 'ปริมาณขยะที่จัดเก็บได้ (ตัน)', rows: ['ตำบล ก', 'ตำบล ข', 'ตำบล ค', 'ตำบล ง'] },
  { title: 'จำนวนเรื่องร้องเรียนที่ได้รับ (เรื่อง)', rows: ['ด้านถนน', 'ด้านน้ำประปา', 'ด้านไฟฟ้า', 'ด้านความสะอาด'] },
];

export function dataTableSet(R, level, year) {
  const topic = R.pick(TABLE_TOPICS);
  const years = [year - 3, year - 2, year - 1];
  const base = level === 1 ? 10 : 20;
  const data = topic.rows.map(() => { const v0 = R.int(base / 2, base * 2) * 10; return [v0, v0 + R.int(-4, 8) * 10, v0 + R.int(-4, 12) * 10].map((v) => Math.max(10, v)); });
  const table = [`${topic.title}`, `รายการ | ${years.join(' | ')}`, ...topic.rows.map((r, i) => `${r} | ${data[i].map(fmt).join(' | ')}`)].join('\n');
  const head = `พิจารณาตารางต่อไปนี้\n${table}\n\n`;
  const out = [];
  const add = (stem, ans, distract, why, lv = level) => {
    const { choices, answer_index } = choicesFrom(R, ans, distract);
    out.push({ slug: 'data-tables', difficulty: lv, stem: head + stem, choices, answer_index, explanation: why });
  };
  // 1. total of a year
  const yi = R.int(0, 2);
  const total = data.reduce((s, r) => s + r[yi], 0);
  add(`ผลรวมของทุกรายการในปี ${years[yi]} เท่ากับเท่าใด`, fmt(total), [total + 10, total - 10, total + 20, total - 30].map(fmt), `รวม ${data.map((r) => fmt(r[yi])).join(' + ')} = ${fmt(total)}`, 1);
  // 2. biggest increase from first to last year (unique)
  const inc = data.map((r) => r[2] - r[0]);
  const maxInc = Math.max(...inc);
  if (inc.filter((v) => v === maxInc).length === 1) {
    const i = inc.indexOf(maxInc);
    add(`รายการใดเพิ่มขึ้นมากที่สุด (เป็นจำนวน) จากปี ${years[0]} ถึงปี ${years[2]}`, topic.rows[i], topic.rows, `ผลต่างปี ${years[2]} − ${years[0]}: ${topic.rows.map((r, k) => `${r} ${inc[k] >= 0 ? '+' : ''}${fmt(inc[k])}`).join(', ')} มากที่สุดคือ ${topic.rows[i]}`);
  } else {
    const i = R.int(0, 3);
    add(`${topic.rows[i]} ในปี ${years[2]} เปลี่ยนแปลงจากปี ${years[0]} เท่าใด`, `${inc[i] >= 0 ? 'เพิ่มขึ้น' : 'ลดลง'} ${fmt(Math.abs(inc[i]))}`, [`เพิ่มขึ้น ${fmt(Math.abs(inc[i]) + 10)}`, `ลดลง ${fmt(Math.abs(inc[i]) + 10)}`, `${inc[i] >= 0 ? 'ลดลง' : 'เพิ่มขึ้น'} ${fmt(Math.abs(inc[i]))}`, `เพิ่มขึ้น ${fmt(Math.abs(inc[i]) + 20)}`], `${fmt(data[i][2])} − ${fmt(data[i][0])} = ${fmt(inc[i])}`);
  }
  // 3. average of one row
  const ri = R.int(0, 3);
  const sum = data[ri].reduce((a, b) => a + b, 0);
  const avg = Math.round((sum / 3) * 100) / 100;
  add(`ค่าเฉลี่ย 3 ปีของ${topic.rows[ri]} ใกล้เคียงกับข้อใดมากที่สุด`, fmt(Math.round(avg)), [Math.round(avg) + 10, Math.round(avg) - 10, Math.round(avg) + 20, Math.round(avg) - 20].map(fmt), `(${data[ri].map(fmt).join(' + ')}) ÷ 3 = ${fmt(avg)} ≈ ${fmt(Math.round(avg))}`);
  // 4. percent share in a year (rounded)
  const si = R.int(0, 3);
  const yj = R.int(0, 2);
  const tot = data.reduce((s, r) => s + r[yj], 0);
  const share = Math.round((data[si][yj] / tot) * 100);
  add(`ในปี ${years[yj]} ${topic.rows[si]} คิดเป็นประมาณร้อยละเท่าใดของทั้งหมด`, `${share}%`, [share + 5, share - 5, share + 10, Math.max(1, share - 10)].map((x) => `${x}%`), `${fmt(data[si][yj])} ÷ ${fmt(tot)} × 100 ≈ ${share}%`, Math.min(3, level + 1));
  // 5. ratio between two rows in last year (as simplified ratio)
  const g = (x, y) => (y ? g(y, x % y) : x);
  const pairs = [[0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3]].filter(([i, j]) => data[i][2] !== data[j][2]);
  const [a, b] = R.next() < 0.5 ? R.pick(pairs) : [...R.pick(pairs)].reverse();
  const gg = g(data[a][2], data[b][2]);
  const x = data[a][2] / gg; const y = data[b][2] / gg;
  const ratio = `${x} : ${y}`;
  add(`อัตราส่วนของ${topic.rows[a]} ต่อ${topic.rows[b]} ในปี ${years[2]} เท่ากับข้อใด`, ratio, [`${y} : ${x}`, `${x + 1} : ${y}`, `${x} : ${y + 1}`, `${x + 2} : ${y + 1}`, `${x + 1} : ${y + 2}`], `${fmt(data[a][2])} : ${fmt(data[b][2])} ตัดทอนด้วย ${gg} ได้ ${ratio}`);
  return out;
}

// ---------------------------------------------------------------- เงื่อนไขสัญลักษณ์
const LOGIC_CHOICES = ['ข้อสรุปที่ 1 ถูกเท่านั้น', 'ข้อสรุปที่ 2 ถูกเท่านั้น', 'ข้อสรุปทั้งสองข้อถูก', 'ข้อสรุปทั้งสองข้อไม่ถูก หรือสรุปไม่ได้'];
const SYM = { gt: '>', ge: '≥', eq: '=', lt: '<', le: '≤' };
const FLIP = { gt: 'lt', ge: 'le', eq: 'eq', lt: 'gt', le: 'ge' };

/** Strongest relation that must hold between chain positions i < j, or null. */
function chainRelation(rels, i, j) {
  let dir = 0; let strict = false;
  for (let k = i; k < j; k++) {
    const r = rels[k];
    if (r === 'eq') continue;
    const d = r === 'gt' || r === 'ge' ? 1 : -1;
    if (dir && d !== dir) return null;
    dir = d;
    if (r === 'gt' || r === 'lt') strict = true;
  }
  if (!dir) return 'eq';
  return dir === 1 ? (strict ? 'gt' : 'ge') : (strict ? 'lt' : 'le');
}
const implies = (have, want) => have === want || (have === 'gt' && want === 'ge') || (have === 'lt' && want === 'le') || (have === 'eq' && (want === 'ge' || want === 'le'));

export function symbolLogic(R, level) {
  const letters = R.pick([['A', 'B', 'C', 'D', 'E'], ['ก', 'ข', 'ค', 'ง', 'จ'], ['P', 'Q', 'R', 'S', 'T'], ['K', 'L', 'M', 'N', 'O']]);
  const n = level >= 3 ? 5 : 4;
  for (let tries = 0; tries < 200; tries++) {
    const target = R.int(0, 3);
    const rels = [...Array(n - 1)].map(() => R.pick(['gt', 'ge', 'eq', 'lt', 'le', 'gt', 'lt']));
    const v = letters.slice(0, n);
    const cond = v.map((x, k) => (k < n - 1 ? `${x} ${SYM[rels[k]]} ` : x)).join('');
    const mk = () => {
      const [i, j] = R.sample([...Array(n).keys()], 2).sort((a, b) => a - b);
      const real = chainRelation(rels, i, j);
      let op = R.pick(['gt', 'ge', 'eq', 'lt', 'le']);
      if (R.next() < 0.5 && real) op = real; // keep a fair share of true conclusions
      const swap = R.next() < 0.5;
      const text = swap ? `${v[j]} ${SYM[FLIP[op]]} ${v[i]}` : `${v[i]} ${SYM[op]} ${v[j]}`;
      return { text, ok: Boolean(real) && implies(real, op) };
    };
    const c1 = mk(); const c2 = mk();
    if (c1.text === c2.text) continue;
    const ans = c1.ok && c2.ok ? 2 : c1.ok ? 0 : c2.ok ? 1 : 3;
    if (ans !== target) continue;
    const verdict = (c) => (c.ok ? 'ถูก' : 'สรุปไม่ได้หรือผิด');
    return {
      slug: 'symbol-logic', difficulty: level, stem: `เงื่อนไข: ${cond}\nข้อสรุปที่ 1: ${c1.text}\nข้อสรุปที่ 2: ${c2.text}`,
      choices: [...LOGIC_CHOICES], answer_index: ans,
      explanation: `เรียงเงื่อนไขเป็นสายเดียวแล้วดูทิศของเครื่องหมายระหว่างสองตัวที่ถาม ถ้าทิศเดียวกันสรุปได้ ถ้าสวนทางสรุปไม่ได้ ข้อสรุปที่ 1 (${c1.text}) ${verdict(c1)} ข้อสรุปที่ 2 (${c2.text}) ${verdict(c2)}`,
    };
  }
  throw new Error('symbol logic generation failed');
}

// ---------------------------------------------------------------- เงื่อนไขภาษา (ตรวจด้วยแผนภาพเวนน์ทุกกรณี)
const TERMS = [
  ['นักวิ่ง', 'คนตื่นเช้า', 'คนชอบดนตรี'], ['ข้าราชการ', 'คนขยัน', 'คนใส่แว่น'], ['ครู', 'คนอ่านหนังสือ', 'คนปลูกต้นไม้'],
  ['ตำรวจ', 'นักว่ายน้ำ', 'คนขับรถ'], ['นักศึกษา', 'คนใช้จักรยาน', 'คนเล่นกีตาร์'], ['พยาบาล', 'คนทำอาหาร', 'คนเลี้ยงแมว'],
  ['ช่างไม้', 'คนตกปลา', 'คนชอบกาแฟ'], ['เกษตรกร', 'คนร้องเพลง', 'คนเดินป่า'], ['ทหาร', 'นักปั่นจักรยาน', 'คนวาดภาพ'],
  ['ผลไม้สีแดง', 'ผลไม้รสหวาน', 'ผลไม้ราคาแพง'], ['รถยนต์สีขาว', 'รถยนต์ไฟฟ้า', 'รถยนต์คันใหม่'], ['นกในสวน', 'นกที่ร้องเพลง', 'นกขนาดเล็ก'],
];
// Regions of 3 sets X,Y,Z as bits (x,y,z); a model = set of non-empty regions.
const REGIONS = [...Array(8).keys()].filter((r) => r !== 0);
const has = (r, k) => Boolean(r & (1 << k));
function holds(model, p) {
  const { type, a, b } = p; // a,b are set indexes 0..2
  const inA = model.filter((r) => has(r, a));
  if (type === 'A') return inA.every((r) => has(r, b));
  if (type === 'E') return inA.every((r) => !has(r, b));
  if (type === 'I') return inA.some((r) => has(r, b));
  return inA.some((r) => !has(r, b)); // O
}
const MODELS = (() => { const out = []; for (let m = 1; m < 1 << REGIONS.length; m++) { const regs = REGIONS.filter((_, i) => m & (1 << i)); if ([0, 1, 2].every((k) => regs.some((r) => has(r, k)))) out.push(regs); } return out; })();
const follows = (premises, c) => { const ms = MODELS.filter((m) => premises.every((p) => holds(m, p))); return ms.length > 0 && ms.every((m) => holds(m, c)); };
const sentence = ({ type, a, b }, t) => ({ A: `${t[a]}ทุกคนเป็น${t[b]}`, E: `ไม่มี${t[a]}คนใดเป็น${t[b]}`, I: `${t[a]}บางคนเป็น${t[b]}`, O: `${t[a]}บางคนไม่ได้เป็น${t[b]}` })[type];
const thing = (t) => /ผลไม้|รถยนต์|นก/.test(t[0]);
const sentenceThing = ({ type, a, b }, t) => ({ A: `${t[a]}ทุกชนิดเป็น${t[b]}`, E: `ไม่มี${t[a]}ใดเป็น${t[b]}`, I: `${t[a]}บางส่วนเป็น${t[b]}`, O: `${t[a]}บางส่วนไม่ได้เป็น${t[b]}` })[type];

export function languageLogic(R, level) {
  for (let tries = 0; tries < 500; tries++) {
    const t = R.pick(TERMS);
    const say = (p) => (thing(t) ? sentenceThing(p, t) : sentence(p, t));
    const target = R.int(0, 3);
    const types = level >= 3 ? ['A', 'E', 'I', 'O'] : ['A', 'E', 'I'];
    const p1 = { type: R.pick(types), a: 0, b: 1 };
    const p2 = { type: R.pick(types), a: R.pick([1, 2]), b: 0 };
    if (p2.a === 1) p2.b = 2; else p2.b = R.pick([1, 0]) === 0 ? 1 : 1;
    if (p2.a === p2.b) continue;
    const c1 = { type: R.pick(['A', 'E', 'I', 'O']), a: R.pick([0, 2]), b: 0 }; c1.b = c1.a === 0 ? 2 : 0;
    const c2 = { type: R.pick(['A', 'E', 'I', 'O']), a: R.pick([0, 1, 2]), b: 0 }; c2.b = (c2.a + R.int(1, 2)) % 3;
    const ok1 = follows([p1, p2], c1); const ok2 = follows([p1, p2], c2);
    const ans = ok1 && ok2 ? 2 : ok1 ? 0 : ok2 ? 1 : 3;
    if (ans !== target || say(c1) === say(c2)) continue;
    const verdict = (ok) => (ok ? 'สรุปได้แน่นอน' : 'สรุปไม่ได้แน่นอน');
    return {
      slug: 'language-logic', difficulty: level,
      stem: `เงื่อนไข: ${say(p1)} และ${say(p2)}\nข้อสรุปที่ 1: ${say(c1)}\nข้อสรุปที่ 2: ${say(c2)}`,
      choices: [...LOGIC_CHOICES], answer_index: ans,
      explanation: `วาดแผนภาพเวนน์ของ ${t.join(', ')} ตามเงื่อนไขแล้วตรวจทุกกรณีที่เป็นไปได้: ข้อสรุปที่ 1 ${verdict(ok1)} ข้อสรุปที่ 2 ${verdict(ok2)} (ใช้เฉพาะข้อมูลในโจทย์ ไม่ใช้ความรู้นอกโจทย์)`,
    };
  }
  throw new Error('language logic generation failed');
}

// ---------------------------------------------------------------- อุปมาอุปไมย (จากคลังคู่คำ)
export function analogy(R, level, ANALOGY_GROUPS) {
  for (let tries = 0; tries < 100; tries++) {
    const g = R.pick(ANALOGY_GROUPS);
    if (g.pairs.length < 2) continue;
    const [p, q] = R.sample(g.pairs, 2);
    const others = ANALOGY_GROUPS.filter((x) => x !== g).flatMap((x) => x.pairs.map((pp) => pp[1]));
    const { choices, answer_index } = choicesFrom(R, q[1], others.filter((w) => !g.pairs.some((pp) => pp[1] === w)));
    return { slug: 'analogy', difficulty: g.lv || level, stem: `${p[0]} : ${p[1]} เทียบได้กับ ${q[0]} : ?`, choices, answer_index, explanation: `ความสัมพันธ์คือ "${g.rel}" ${p[0]} ${g.rel} ${p[1]} เช่นเดียวกับ ${q[0]} ${g.rel} ${q[1]}` };
  }
  throw new Error('analogy generation failed');
}

// ---------------------------------------------------------------- คำศัพท์อังกฤษ (จากคลังคำ)
export function vocab(R, level, VOCAB, CLUSTERS = []) {
  const pool = VOCAB.filter((w) => Math.abs(w[3] - level) <= 1);
  const w = R.pick(pool);
  const [word, syn, ant, lv, example] = w;
  const useAnt = ant && R.next() < 0.3;
  const near = new Set(CLUSTERS.filter((c) => c.includes(word)).flat());
  const others = VOCAB.filter((x) => x !== w && !near.has(x[0])).map((x) => x[1]);
  const { choices, answer_index } = choicesFrom(R, useAnt ? ant : syn, others);
  const stem = useAnt ? `Choose the word that is OPPOSITE in meaning to "${word}".` : example ? `${example}\nThe word "${word}" is closest in meaning to ___.` : `The word "${word}" is closest in meaning to ___.`;
  return { slug: 'eng-vocab', difficulty: lv, stem, choices, answer_index, explanation: useAnt ? `${word} มีความหมายตรงข้ามกับ ${ant}` : `${word} มีความหมายใกล้เคียงกับ ${syn}` };
}

// ---------------------------------------------------------------- การสะกดคำ (จากคลังคำถูก/ผิด)
export function spelling(R, level, SPELLING) {
  const askWrong = R.next() < 0.5;
  const groups = R.sample(SPELLING, 12);
  if (!askWrong) {
    // ข้อใดเขียนถูกทุกคำ: one choice all-correct, others carry one wrong spelling each
    const choiceWords = [0, 1, 2, 3].map((k) => groups.slice(k * 3, k * 3 + 3));
    const correct = choiceWords[0].map((g) => g[0]).join(' ');
    const wrong = choiceWords.slice(1).map((ws) => { const bad = R.int(0, 2); return ws.map((g, i) => (i === bad ? g[1] : g[0])).join(' '); });
    const { choices, answer_index } = choicesFrom(R, correct, wrong);
    return { slug: 'thai-usage', difficulty: level, stem: 'ข้อใดเขียนถูกต้องทุกคำ', choices, answer_index, explanation: `ข้อ "${correct}" เขียนถูกทุกคำ ข้ออื่นมีคำผิด: ${choiceWords.slice(1).map((ws, k) => { const w2 = wrong[k].split(' '); const i = ws.findIndex((g, j) => g[0] !== w2[j]); return `${w2[i]} ที่ถูกคือ ${ws[i][0]}`; }).join(', ')}` };
  }
  const bad = groups[0];
  const fine = groups.slice(1, 4).map((g) => g[0]);
  const { choices, answer_index } = choicesFrom(R, bad[1], fine);
  return { slug: 'thai-usage', difficulty: level, stem: 'คำในข้อใดเขียนผิด', choices, answer_index, explanation: `"${bad[1]}" เขียนผิด ที่ถูกคือ "${bad[0]}" คำอื่นเขียนถูกแล้ว` };
}

// ---------------------------------------------------------------- กฎหมาย: ข้อใดถูก/ไม่ถูก จากคลังข้อความจริง/เท็จ
export function civilStatement(R, level, law) {
  const askFalse = R.next() < 0.45;
  if (askFalse) {
    const f = R.pick(law.false);
    const t = R.sample(law.true, 3);
    const { choices, answer_index } = choicesFrom(R, f[0], t.map((x) => x[0]));
    return { slug: law.slug, difficulty: level, stem: `ข้อใดไม่ถูกต้องตาม${law.name}`, choices, answer_index, explanation: `"${f[0]}" ไม่ถูกต้อง เพราะ${f[1]}` };
  }
  const t = R.pick(law.true);
  const f = R.sample(law.false, 3);
  const { choices, answer_index } = choicesFrom(R, t[0], f.map((x) => x[0]));
  return { slug: law.slug, difficulty: level, stem: `ข้อใดถูกต้องตาม${law.name}`, choices, answer_index, explanation: `"${t[0]}" ถูกต้อง${t[1] ? ` (${t[1]})` : ''} ตัวเลือกอื่นผิด: ${f.map((x) => x[1]).join(' / ')}` };
}
