/** ภาค ข. question sets built from real postings, and AI mock interviews (ภาค ค.). */
export async function up(knex) {
  await knex.schema.alterTable('exam_categories', (t) => {
    // Set for ภาค ข. sets. No FK on purpose: SQLite would rebuild the table; cleanup is done in code.
    t.integer('posting_id').unsigned().index();
  });
  await knex.schema.alterTable('questions', (t) => {
    t.integer('report_count').notNullable().defaultTo(0);
  });

  await knex.schema.createTable('interview_sessions', (t) => {
    t.increments('id');
    t.integer('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE');
    t.integer('posting_id').unsigned().references('job_postings.id').onDelete('SET NULL');
    t.string('position', 191).notNullable();
    t.string('agency', 191);
    t.string('mode', 12).notNullable().defaultTo('coach'); // coach: feedback every answer | real: report at the end
    t.integer('total_questions').notNullable().defaultTo(5);
    t.string('status', 12).notNullable().defaultTo('active'); // active | finished
    t.float('overall_score');
    t.text('report'); // JSON
    t.timestamp('created_at').defaultTo(knex.fn.now());
    t.timestamp('finished_at');
    t.index(['user_id', 'id']);
  });

  await knex.schema.createTable('interview_turns', (t) => {
    t.increments('id');
    t.integer('session_id').unsigned().notNullable().references('interview_sessions.id').onDelete('CASCADE');
    t.integer('idx').notNullable(); // question number, 1-based
    t.text('question').notNullable();
    t.string('focus', 60); // what the question probes (motivation, situational, ...)
    t.text('answer');
    t.text('feedback'); // JSON: scores + tips
    t.timestamp('created_at').defaultTo(knex.fn.now());
    t.unique(['session_id', 'idx']);
  });
}

export async function down(knex) {
  await knex.schema.dropTableIfExists('interview_turns');
  await knex.schema.dropTableIfExists('interview_sessions');
  await knex.schema.alterTable('questions', (t) => t.dropColumn('report_count'));
  await knex.schema.alterTable('exam_categories', (t) => t.dropColumn('posting_id'));
}
