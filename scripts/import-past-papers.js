// แนวข้อสอบ ก.พ. ตามปี (15 ชุด × 100 ข้อ) — ตรวจความถูกต้องแล้วนำเข้า (รันซ้ำได้ ข้อที่มีแล้วจะถูกข้าม)
//   npm run seed:papers             -> เขียนลงฐานข้อมูลใน .env
//   npm run seed:papers -- --sql    -> พิมพ์ SQL สำหรับ phpMyAdmin (MySQL/MariaDB)
//   npm run seed:papers -- --check  -> ตรวจอย่างเดียว แสดงสถิติ ไม่แตะฐานข้อมูล
import { pastPaperRows } from '../db/seeds/past-papers/rows.js';
import { PAPER_LICENSE, PAPER_NOTE } from '../db/seeds/past-papers/index.js';

const rows = pastPaperRows();

if (process.argv.includes('--check')) {
  const sets = new Map();
  for (const r of rows) {
    const key = `${r.exam_year} ${r.exam_round || '(ชุดหลัก)'}`;
    if (!sets.has(key)) sets.set(key, { n: 0, ans: [0, 0, 0, 0], diff: [0, 0, 0] });
    const s = sets.get(key); s.n++; s.ans[r.answer_index]++; s.diff[r.difficulty - 1]++;
  }
  for (const [k, s] of sets) console.log(`${k.padEnd(28)} ${s.n} ข้อ · เฉลย ก/ข/ค/ง ${s.ans.join('/')} · ง่าย/กลาง/ยาก ${s.diff.join('/')}`);
  console.log(`รวม ${rows.length} ข้อ ผ่านการตรวจทั้งหมด`);
} else if (process.argv.includes('--sql')) {
  const q = (v) => (v == null ? 'NULL' : `'${String(v).replace(/\\/g, '\\\\').replace(/'/g, "''")}'`);
  const out = [
    `-- แนวข้อสอบ ก.พ. ตามปี ${rows.length} ข้อ (15 ชุด ชุดละ 100 ข้อ) แต่งใหม่โดยทีมสอบติด.ไทย ไม่ใช่ข้อสอบจริงของสำนักงาน ก.พ.`,
    '-- วางใน phpMyAdmin → SQL แล้วกด Go (ต้องรัน migration 014 และมีหมวดข้อสอบแล้ว) รันซ้ำได้ ข้อที่มีแล้วจะถูกข้าม',
    'SET NAMES utf8mb4;',
  ];
  for (const r of rows) {
    out.push(`INSERT IGNORE INTO questions (category_id, difficulty, stem, choices, answer_index, explanation, source_type, source_note, license, status, content_hash, exam_year, exam_round, exam_order, approved_at, created_at)
SELECT id, ${r.difficulty}, ${q(r.stem)}, ${q(JSON.stringify(r.choices))}, ${r.answer_index}, ${q(r.explanation)}, 'manual', ${q(PAPER_NOTE(r.exam_year))}, ${q(PAPER_LICENSE)}, 'approved', ${q(r.content_hash)}, ${r.exam_year}, ${q(r.exam_round)}, ${r.exam_order}, NOW(), NOW() FROM exam_categories WHERE slug = ${q(r.slug)};`);
  }
  console.log(out.join('\n'));
} else {
  const { db } = await import('../server/db.js');
  const { importPastPapers } = await import('../db/seeds/past-papers/rows.js');
  const r = await importPastPapers(db);
  console.log(r.skipped ? `ข้าม: ${r.skipped}` : `เพิ่มแนวข้อสอบตามปี ${r.added} ข้อ (มีอยู่แล้ว ${rows.length - r.added} ข้อ)`);
  await db.destroy();
}
