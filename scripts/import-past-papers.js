// แนวข้อสอบ ก.พ. ตามปี (15 ชุด × 100 ข้อ) — ตรวจความถูกต้องแล้วนำเข้า (รันซ้ำได้ ข้อที่มีแล้วจะถูกข้าม)
//   npm run seed:papers             -> เขียนลงฐานข้อมูลใน .env
//   npm run seed:papers -- --sql    -> พิมพ์ SQL สำหรับ phpMyAdmin (MySQL/MariaDB)
//   npm run seed:papers -- --check  -> ตรวจอย่างเดียว แสดงสถิติ ไม่แตะฐานข้อมูล
import { pastPaperRows, pastPaperRowsCond, pastPaperRowsV2 } from '../db/seeds/past-papers/rows.js';
import { PAPER_LICENSE, PAPER_NOTE } from '../db/seeds/past-papers/index.js';
import { BLUEPRINTS_V2, CONDITION_SLUGS, PAPER_NOTE_COND, PAPER_NOTE_V2 } from '../db/seeds/past-papers/index-v2.js';

const v1 = pastPaperRows();
const v2 = pastPaperRowsV2();
const isV2Slot = (r) => BLUEPRINTS_V2.some((b) => b.year === r.exam_year && b.round === r.exam_round);
// Rows a fresh site ends up with: v1 for 2559–2566, v2 for 2567–2569 (both are inserted; v1 of those years is retired).
const cond = pastPaperRowsCond();
// 2559–2566 also swap their 10 old-format condition questions for the exam-format ones (migration 017).
const rows = [...v1.filter((r) => !isV2Slot(r) && !CONDITION_SLUGS.includes(r.slug)), ...cond, ...v2]
  .sort((a, b) => a.exam_year - b.exam_year || String(a.exam_round).localeCompare(String(b.exam_round)) || a.exam_order - b.exam_order);
const noteOf = (r) => (v2.includes(r) ? PAPER_NOTE_V2(r.exam_year) : cond.includes(r) ? PAPER_NOTE_COND(r.exam_year) : PAPER_NOTE(r.exam_year));

if (process.argv.includes('--check')) {
  const sets = new Map();
  for (const r of rows) {
    const key = `${r.exam_year} ${r.exam_round || '(ชุดหลัก)'}`;
    if (!sets.has(key)) sets.set(key, { n: 0, ans: [0, 0, 0, 0], diff: [0, 0, 0] });
    const s = sets.get(key); s.n++; s.ans[r.answer_index]++; s.diff[r.difficulty - 1]++;
  }
  for (const [k, s] of sets) console.log(`${k.padEnd(28)} ${s.n} ข้อ · เฉลย ก/ข/ค/ง ${s.ans.join('/')} · ง่าย/กลาง/ยาก ${s.diff.join('/')}`);
  console.log(`ใช้งาน ${rows.length} ข้อ (ชุด 2567–2569 เป็นรุ่น v2, ข้อเงื่อนไขปี 2559–2566 เป็นรูปแบบข้อสอบจริง ${cond.length} ข้อ) · ผ่านการตรวจทั้งหมด`);
} else if (process.argv.includes('--sql')) {
  const q = (v) => (v == null ? 'NULL' : `'${String(v).replace(/\\/g, '\\\\').replace(/'/g, "''")}'`);
  const out = [
    `-- แนวข้อสอบ ก.พ. ตามปี ${rows.length} ข้อ (15 ชุด ชุดละ 100 ข้อ; ปี 2567–2569 เป็นรุ่นปรับปรุง v2) แต่งใหม่โดยทีมสอบติด.ไทย ไม่ใช่ข้อสอบจริงของสำนักงาน ก.พ.`,
    '-- วางใน phpMyAdmin → SQL แล้วกด Go (ต้องรัน migration 014 และมีหมวดข้อสอบแล้ว) รันซ้ำได้ ข้อที่มีแล้วจะถูกข้าม',
    'SET NAMES utf8mb4;',
    '-- ชุด v1 ของปี 2567–2569 (ถ้าเคยนำเข้าไว้) ถูกพักไว้ด้วยสถานะ retired เพื่อให้ประวัติการสอบเดิมยังเปิดได้',
    ...BLUEPRINTS_V2.map((b) => `UPDATE questions SET status = 'retired' WHERE exam_year = ${b.year} AND exam_round = ${q(b.round)} AND license = ${q(PAPER_LICENSE)} AND status = 'approved' AND source_note <> ${q(PAPER_NOTE_V2(b.year))};`),
    '-- ข้อเงื่อนไขรูปแบบเดิมของปี 2559–2566 ถูกพักไว้ (retired) และแทนด้วยรูปแบบข้อสอบจริง',
    `UPDATE questions q JOIN exam_categories c ON c.id = q.category_id SET q.status = 'retired' WHERE q.exam_year BETWEEN 2559 AND 2566 AND q.license = ${q(PAPER_LICENSE)} AND q.status = 'approved' AND c.slug IN (${CONDITION_SLUGS.map(q).join(', ')}) AND q.source_note NOT LIKE ${q('%ข้อเงื่อนไขปรับเป็นรูปแบบข้อสอบจริง%')};`,
  ];
  for (const r of rows) {
    out.push(`INSERT IGNORE INTO questions (category_id, difficulty, stem, choices, answer_index, explanation, source_type, source_note, license, status, content_hash, exam_year, exam_round, exam_order, approved_at, created_at)
SELECT id, ${r.difficulty}, ${q(r.stem)}, ${q(JSON.stringify(r.choices))}, ${r.answer_index}, ${q(r.explanation)}, 'manual', ${q(noteOf(r))}, ${q(PAPER_LICENSE)}, 'approved', ${q(r.content_hash)}, ${r.exam_year}, ${q(r.exam_round)}, ${r.exam_order}, NOW(), NOW() FROM exam_categories WHERE slug = ${q(r.slug)};`);
  }
  console.log(out.join('\n'));
} else {
  const { db } = await import('../server/db.js');
  const { importPastPapers, importPastPapersV2, importConditionFixes } = await import('../db/seeds/past-papers/rows.js');
  const r = await importPastPapers(db);
  const r2 = r.skipped ? r : await importPastPapersV2(db);
  const r3 = r.skipped ? r : await importConditionFixes(db);
  console.log(r.skipped ? `ข้าม: ${r.skipped}` : `เพิ่มแนวข้อสอบตามปี ${r.added + r2.added + r3.added} ข้อ (พักชุดเดิมปี 2567–2569 ${r2.retired} ข้อ และข้อเงื่อนไขรูปแบบเดิม ${r3.retired} ข้อ)`);
  await db.destroy();
}
