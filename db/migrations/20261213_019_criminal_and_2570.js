/**
 * หมวดใหม่ "ประมวลกฎหมายอาญา: ความผิดต่อตำแหน่งหน้าที่ราชการ (มาตรา 147–166)" พร้อมสรุปเนื้อหาและข้อสอบฝึก
 * และแนวข้อสอบปี 2570 ตามโครงสร้างใหม่ 1 ชุด 100 ข้อ (ตรวจเฉลยด้วย test/past-papers-v2.test.js)
 * ฐานข้อมูลใหม่ที่ยังไม่มีหมวดข้อสอบจะข้ามขั้นนี้ แล้ว npm run seed จะเพิ่มให้
 */
import { CRIMINAL_BANK_NOTE, importCriminalAnd2570 } from '../seeds/past-papers/rows.js';
import { PAPER_NOTE_2570 } from '../seeds/past-papers/index-2570.js';
import { CRIMINAL_NOTE, CRIMINAL_SLUG } from '../seeds/past-papers/criminal.js';

export async function up(knex) {
  const r = await importCriminalAnd2570(knex);
  console.log(r.skipped ? `criminal law + 2570: skipped (${r.skipped})` : `criminal law + 2570: ${r.practice} practice questions, ${r.paper} questions in the 2570 paper`);
}

export async function down(knex) {
  const ids = await knex('questions').whereIn('source_note', [PAPER_NOTE_2570, CRIMINAL_BANK_NOTE]).pluck('id');
  for (let i = 0; i < ids.length; i += 200) {
    const chunk = ids.slice(i, i + 200);
    await knex('attempt_answers').whereIn('question_id', chunk).del();
    await knex('user_question_stats').whereIn('question_id', chunk).del();
    await knex('questions').whereIn('id', chunk).del();
  }
  if (await knex.schema.hasTable('study_notes')) await knex('study_notes').where({ slug: CRIMINAL_NOTE[0] }).del();
  const cat = await knex('exam_categories').where({ slug: CRIMINAL_SLUG }).first('id');
  if (cat && !(await knex('questions').where({ category_id: cat.id }).first('id'))) await knex('exam_categories').where({ id: cat.id }).del();
}
