/** Phase 4: success stories community, reports, LINE OA linking. */
export async function up(knex) {
  await knex.schema.createTable('stories', (t) => {
    t.increments('id');
    t.integer('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE');
    t.string('agency', 191).notNullable();
    t.string('position', 191).notNullable();
    t.integer('exam_year'); // Buddhist-era year, as Thai users write it
    t.integer('prep_months');
    t.string('title', 191).notNullable();
    t.text('body').notNullable();
    t.text('tips'); // JSON array of strings
    t.text('features_used'); // JSON array of keys
    t.string('status', 20).notNullable().defaultTo('pending'); // pending | published | rejected | hidden
    t.string('moderation_note', 500);
    t.text('ai_flags'); // JSON
    t.string('verified', 20).notNullable().defaultTo('none'); // none | pending | verified | rejected
    t.string('proof_file', 120); // private; deleted after review
    t.integer('cheers').notNullable().defaultTo(0);
    t.timestamp('published_at');
    t.timestamp('created_at').defaultTo(knex.fn.now());
    t.timestamp('updated_at').defaultTo(knex.fn.now());
    t.index(['status', 'published_at']);
  });

  await knex.schema.createTable('story_images', (t) => {
    t.increments('id');
    t.integer('story_id').unsigned().notNullable().references('stories.id').onDelete('CASCADE');
    t.string('file', 120).notNullable();
    t.integer('width');
    t.integer('height');
    t.integer('sort').notNullable().defaultTo(0);
  });

  await knex.schema.createTable('story_reactions', (t) => {
    t.integer('story_id').unsigned().notNullable().references('stories.id').onDelete('CASCADE');
    t.integer('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE');
    t.timestamp('created_at').defaultTo(knex.fn.now());
    t.primary(['story_id', 'user_id']);
  });

  await knex.schema.createTable('comments', (t) => {
    t.increments('id');
    t.integer('story_id').unsigned().notNullable().references('stories.id').onDelete('CASCADE');
    t.integer('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE');
    t.text('body').notNullable();
    t.string('status', 20).notNullable().defaultTo('published'); // published | pending | hidden
    t.timestamp('created_at').defaultTo(knex.fn.now());
    t.index(['story_id', 'status']);
  });

  await knex.schema.createTable('reports', (t) => {
    t.increments('id');
    t.integer('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE');
    t.string('target_type', 20).notNullable(); // story | comment
    t.integer('target_id').unsigned().notNullable();
    t.string('reason', 500).notNullable();
    t.timestamp('resolved_at');
    t.string('resolution', 40);
    t.timestamp('created_at').defaultTo(knex.fn.now());
    t.unique(['user_id', 'target_type', 'target_id']);
  });

  await knex.schema.createTable('line_links', (t) => {
    t.integer('user_id').unsigned().primary().references('users.id').onDelete('CASCADE');
    t.string('line_user_id', 64).notNullable().unique();
    t.timestamp('linked_at').defaultTo(knex.fn.now());
  });

  await knex.schema.createTable('line_link_codes', (t) => {
    t.string('code', 12).primary();
    t.integer('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE');
    t.timestamp('expires_at').notNullable();
  });

  await knex.schema.alterTable('notification_prefs', (t) => {
    t.boolean('line_enabled').notNullable().defaultTo(true);
  });
  await knex.schema.alterTable('notifications', (t) => {
    t.timestamp('lined_at');
  });
}

export async function down(knex) {
  await knex.schema.alterTable('notifications', (t) => t.dropColumn('lined_at'));
  await knex.schema.alterTable('notification_prefs', (t) => t.dropColumn('line_enabled'));
  for (const t of ['line_link_codes', 'line_links', 'reports', 'comments', 'story_reactions', 'story_images', 'stories']) await knex.schema.dropTableIfExists(t);
}
