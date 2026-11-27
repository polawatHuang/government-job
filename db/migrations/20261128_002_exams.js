/** Phase 2 schema: question bank, exam attempts, spaced-repetition stats, AI tutor. */
export async function up(knex) {
  const isMysql = knex.client.config.client === 'mysql2';

  await knex.schema.createTable('exam_categories', (t) => {
    t.increments('id');
    t.string('slug', 60).notNullable().unique();
    t.string('subject', 20).notNullable(); // analytic | english | civil
    t.string('name_th', 120).notNullable();
    t.string('description', 500);
    t.string('icon', 8);
    t.integer('sort').notNullable().defaultTo(0);
  });

  await knex.schema.createTable('questions', (t) => {
    t.increments('id');
    t.integer('category_id').unsigned().notNullable().references('exam_categories.id');
    t.integer('difficulty').notNullable().defaultTo(2); // 1 easy | 2 medium | 3 hard
    t.text('stem').notNullable();
    t.text('choices').notNullable(); // JSON array of 4 strings
    t.integer('answer_index').notNullable();
    t.text('explanation');
    t.string('source_type', 20).notNullable(); // ai_generated | public | manual
    t.string('source_note', 500); // where it came from (required for public)
    t.string('license', 191);
    t.string('status', 20).notNullable().defaultTo('needs_review'); // needs_review | approved | rejected
    t.boolean('ai_verified'); // independent AI solve matched the key
    t.string('verify_note', 500);
    t.string('content_hash', 64).notNullable().unique(); // dedupe
    t.integer('created_by').unsigned();
    t.timestamp('approved_at');
    t.timestamp('created_at').defaultTo(knex.fn.now());
    t.index(['status', 'category_id']);
  });

  await knex.schema.createTable('exam_attempts', (t) => {
    t.increments('id');
    t.integer('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE');
    t.string('mode', 20).notNullable(); // practice | category | mock | review
    t.integer('category_id').unsigned().references('exam_categories.id');
    t.string('title', 191).notNullable();
    t.text('items').notNullable(); // JSON [{qid, order:[...]}] — choice order shown to this user
    t.integer('time_limit_sec');
    t.timestamp('started_at').defaultTo(knex.fn.now());
    t.timestamp('deadline_at');
    t.timestamp('submitted_at');
    t.integer('score');
    t.integer('total');
    t.text('breakdown'); // JSON per subject/category
    t.index(['user_id', 'started_at']);
  });

  await knex.schema.createTable('attempt_answers', (t) => {
    t.integer('attempt_id').unsigned().notNullable().references('exam_attempts.id').onDelete('CASCADE');
    t.integer('question_id').unsigned().notNullable().references('questions.id').onDelete('CASCADE');
    t.integer('chosen_index'); // index in the ORIGINAL choices array
    t.boolean('is_correct');
    t.integer('time_ms');
    t.boolean('flagged').notNullable().defaultTo(false);
    t.timestamp('answered_at').defaultTo(knex.fn.now());
    t.primary(['attempt_id', 'question_id']);
  });

  // Leitner-box spaced repetition per user/question.
  await knex.schema.createTable('user_question_stats', (t) => {
    t.integer('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE');
    t.integer('question_id').unsigned().notNullable().references('questions.id').onDelete('CASCADE');
    t.integer('correct_count').notNullable().defaultTo(0);
    t.integer('wrong_count').notNullable().defaultTo(0);
    t.integer('box').notNullable().defaultTo(0);
    t.timestamp('last_seen_at');
    t.timestamp('next_review_at');
    t.primary(['user_id', 'question_id']);
    t.index(['user_id', 'next_review_at']);
  });

  await knex.schema.createTable('tutor_conversations', (t) => {
    t.increments('id');
    t.integer('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE');
    t.integer('question_id').unsigned().references('questions.id').onDelete('SET NULL');
    t.string('title', 191).notNullable();
    t.timestamp('created_at').defaultTo(knex.fn.now());
    t.timestamp('updated_at').defaultTo(knex.fn.now());
  });

  await knex.schema.createTable('tutor_messages', (t) => {
    t.increments('id');
    t.integer('conversation_id').unsigned().notNullable().references('tutor_conversations.id').onDelete('CASCADE');
    t.string('role', 12).notNullable(); // user | assistant
    isMysql ? t.specificType('content', 'MEDIUMTEXT').notNullable() : t.text('content').notNullable();
    t.timestamp('created_at').defaultTo(knex.fn.now());
    t.index(['conversation_id', 'id']);
  });
}

export async function down(knex) {
  for (const t of ['tutor_messages', 'tutor_conversations', 'user_question_stats', 'attempt_answers', 'exam_attempts', 'questions', 'exam_categories']) {
    await knex.schema.dropTableIfExists(t);
  }
}
