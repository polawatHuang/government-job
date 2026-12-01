/**
 * แนวข้อสอบปี 2559–2566: ข้อเงื่อนไขสัญลักษณ์และเงื่อนไขภาษา (ชุดละ 10 ข้อ) เปลี่ยนเป็นรูปแบบข้อสอบจริง
 * 1 เงื่อนไข/สถานการณ์ต่อ 5 ข้อ ตอบ 4 แบบ (ทั้งสองจริง/ไม่จริง/ไม่แน่ชัด/ไม่ซ้ำกัน) แทนที่ในตำแหน่งเดิมของชุด
 * ข้อเดิมตั้งสถานะ retired (ประวัติการสอบเดิมยังเปิดได้) ตรวจเฉลยด้วย test/past-papers-v2.test.js
 */
import { importConditionFixes } from '../seeds/past-papers/rows.js';
import { CONDITION_FIX_SETS, CONDITION_SLUGS, PAPER_NOTE_COND } from '../seeds/past-papers/index-v2.js';
import { PAPER_LICENSE, PAPER_NOTE } from '../seeds/past-papers/index.js';

export async function up(knex) {
  const r = await importConditionFixes(knex);
  console.log(r.skipped ? `condition format: skipped (${r.skipped})` : `condition format: ${r.added} added, ${r.retired} old questions retired`);
}

export async function down(knex) {
  const condIds = await knex('exam_categories').whereIn('slug', CONDITION_SLUGS).pluck('id');
  for (const s of CONDITION_FIX_SETS) {
    const ids = await knex('questions').where({ exam_year: s.year, source_note: PAPER_NOTE_COND(s.year) }).pluck('id');
    if (ids.length) {
      await knex('attempt_answers').whereIn('question_id', ids).del();
      await knex('user_question_stats').whereIn('question_id', ids).del();
      await knex('questions').whereIn('id', ids).del();
    }
    const q = knex('questions').where({ exam_year: s.year, license: PAPER_LICENSE, status: 'retired', source_note: PAPER_NOTE(s.year) }).whereIn('category_id', condIds);
    if (s.round) q.where('exam_round', s.round); else q.whereNull('exam_round');
    await q.update({ status: 'approved' });
  }
}
