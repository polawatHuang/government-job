/**
 * แนวข้อสอบ ปี 2567–2569 รุ่นปรับปรุง (v2): โครงสร้างแต่ละชุดมาจากการวิเคราะห์ข้อสอบที่ผู้สอบจำมาของปีนั้น
 * (เงื่อนไขสัญลักษณ์ 2 บรรทัด ตอบ 4 แบบ, โจทย์จัดลำดับ, อุปมาอุปไมยแบบเลือกคู่, อังกฤษแบบบทสนทนาและอีเมล,
 * กฎหมายเชิงลึก) ชุดเดิม (v1) ของปีเหล่านี้ถูกตั้งสถานะ retired ไว้ เพื่อให้ประวัติการสอบเดิมยังเปิดดูได้
 * ตรวจเฉลยด้วย test/past-papers-v2.test.js  ต้องมีหมวดข้อสอบแล้ว (ไม่มีจะข้าม แล้ว npm run seed จะเติมให้)
 */
import { importPastPapersV2 } from '../seeds/past-papers/rows.js';
import { BLUEPRINTS_V2, PAPER_NOTE_V2 } from '../seeds/past-papers/index-v2.js';
import { PAPER_LICENSE } from '../seeds/past-papers/index.js';

export async function up(knex) {
  const r = await importPastPapersV2(knex);
  console.log(r.skipped ? `past papers v2: skipped (${r.skipped})` : `past papers v2: ${r.added} added, ${r.retired} v1 questions retired`);
}

export async function down(knex) {
  for (const bp of BLUEPRINTS_V2) {
    const ids = await knex('questions').where({ exam_year: bp.year, exam_round: bp.round, source_note: PAPER_NOTE_V2(bp.year) }).pluck('id');
    for (let i = 0; i < ids.length; i += 200) {
      const chunk = ids.slice(i, i + 200);
      await knex('attempt_answers').whereIn('question_id', chunk).del();
      await knex('user_question_stats').whereIn('question_id', chunk).del();
      await knex('questions').whereIn('id', chunk).del();
    }
    await knex('questions').where({ exam_year: bp.year, exam_round: bp.round, license: PAPER_LICENSE, status: 'retired' }).update({ status: 'approved' });
  }
}
