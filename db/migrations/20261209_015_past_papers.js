/**
 * แนวข้อสอบ ก.พ. ตามปี: 15 ชุด ชุดละ 100 ข้อ (2559–2569) แต่งใหม่โดยทีมสอบติด.ไทย และตรวจเฉลยด้วย test/past-papers.test.js
 * Needs the exam categories (npm run seed). On a fresh database without them this step is skipped;
 * `npm run seed` then adds the sets, or run `npm run seed:papers` by hand. Safe to re-run.
 */
import { importPastPapers } from '../seeds/past-papers/rows.js';
import { PAPER_LICENSE } from '../seeds/past-papers/index.js';

export async function up(knex) {
  const r = await importPastPapers(knex);
  console.log(r.skipped ? `past papers: skipped (${r.skipped})` : `past papers: ${r.added} questions added`);
}

export async function down(knex) {
  const ids = await knex('questions').whereNotNull('exam_year').where({ license: PAPER_LICENSE, source_type: 'manual' }).pluck('id');
  for (let i = 0; i < ids.length; i += 200) {
    const chunk = ids.slice(i, i + 200);
    await knex('attempt_answers').whereIn('question_id', chunk).del();
    await knex('user_question_stats').whereIn('question_id', chunk).del();
    await knex('questions').whereIn('id', chunk).del();
  }
}
