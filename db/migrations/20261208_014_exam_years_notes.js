/**
 * Exams by year: questions can carry the ก.พ. exam year/round they come from, so learners can sit
 * one year's paper. Study notes: our own summaries per topic (seeded from db/seeds/study-notes.js).
 */
import { STUDY_NOTES } from '../seeds/study-notes.js';

export async function up(knex) {
  const isMysql = knex.client.config.client === 'mysql2';
  if (!(await knex.schema.hasColumn('questions', 'exam_year'))) {
    await knex.schema.alterTable('questions', (t) => {
      t.integer('exam_year'); // พ.ศ., e.g. 2569
      t.string('exam_round', 40); // e.g. "Paper & Pencil", "e-Exam ชุดที่ 1"
      t.integer('exam_order'); // question number in that paper, keeps the original order
      t.index(['exam_year', 'exam_round'], 'questions_exam_year_idx');
    });
  }
  if (!(await knex.schema.hasTable('study_notes'))) {
    await knex.schema.createTable('study_notes', (t) => {
      t.increments('id');
      t.string('slug', 80).notNullable().unique();
      t.string('category_slug', 60); // exam_categories.slug, null = whole subject
      t.string('subject', 20).notNullable(); // analytic | english | civil
      t.string('title', 191).notNullable();
      t.string('summary', 500);
      isMysql ? t.specificType('body', 'MEDIUMTEXT').notNullable() : t.text('body').notNullable();
      t.integer('sort').notNullable().defaultTo(0);
      t.string('status', 20).notNullable().defaultTo('published'); // published | draft
      t.timestamp('updated_at').defaultTo(knex.fn.now());
    });
  }
  let sort = 0;
  for (const [slug, category_slug, subject, title, summary, body] of STUDY_NOTES) {
    await knex('study_notes').insert({ slug, category_slug, subject, title, summary, body, sort: sort++ }).onConflict('slug').ignore();
  }
}

export async function down(knex) {
  await knex.schema.dropTableIfExists('study_notes');
  if (await knex.schema.hasColumn('questions', 'exam_year')) {
    await knex.schema.alterTable('questions', (t) => {
      t.dropIndex(['exam_year', 'exam_round'], 'questions_exam_year_idx');
      t.dropColumn('exam_year'); t.dropColumn('exam_round'); t.dropColumn('exam_order');
    });
  }
}
