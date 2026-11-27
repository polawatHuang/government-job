/** Phase 3: gamification (XP, streaks, missions, badges), study plans, notifications. */
export async function up(knex) {
  await knex.schema.createTable('xp_ledger', (t) => {
    t.increments('id');
    t.integer('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE');
    t.integer('amount').notNullable();
    t.string('reason', 40).notNullable(); // answer | mission | badge | streak
    t.string('ref', 80);
    t.date('day').notNullable(); // Asia/Bangkok
    t.timestamp('created_at').defaultTo(knex.fn.now());
    t.index(['user_id', 'day']);
    t.index(['day']);
  });

  await knex.schema.createTable('user_streaks', (t) => {
    t.integer('user_id').unsigned().primary().references('users.id').onDelete('CASCADE');
    t.integer('current').notNullable().defaultTo(0);
    t.integer('longest').notNullable().defaultTo(0);
    t.date('last_active_day');
    t.integer('freezes').notNullable().defaultTo(1); // streak savers left this week
    t.string('freeze_week', 10); // ISO week the freeze counter belongs to
  });

  await knex.schema.createTable('user_missions', (t) => {
    t.increments('id');
    t.integer('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE');
    t.date('day').notNullable();
    t.string('mission_key', 40).notNullable();
    t.string('title', 191).notNullable();
    t.text('params'); // JSON (e.g. category_id)
    t.integer('target').notNullable();
    t.integer('progress').notNullable().defaultTo(0);
    t.integer('xp').notNullable();
    t.timestamp('completed_at');
    t.unique(['user_id', 'day', 'mission_key']);
  });

  await knex.schema.createTable('user_badges', (t) => {
    t.integer('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE');
    t.string('badge_key', 40).notNullable();
    t.timestamp('earned_at').defaultTo(knex.fn.now());
    t.primary(['user_id', 'badge_key']);
  });

  await knex.schema.createTable('study_plans', (t) => {
    t.increments('id');
    t.integer('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE');
    t.text('plan').notNullable(); // JSON from AI
    t.integer('readiness').notNullable();
    t.date('exam_date');
    t.timestamp('created_at').defaultTo(knex.fn.now());
    t.index(['user_id', 'id']);
  });

  await knex.schema.createTable('notifications', (t) => {
    t.increments('id');
    t.integer('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE');
    t.string('type', 30).notNullable();
    t.string('title', 191).notNullable();
    t.string('body', 500);
    t.string('url', 500);
    t.string('dedupe_key', 120).notNullable();
    t.timestamp('read_at');
    t.timestamp('emailed_at');
    t.timestamp('pushed_at');
    t.timestamp('created_at').defaultTo(knex.fn.now());
    t.unique(['user_id', 'dedupe_key']);
    t.index(['user_id', 'read_at']);
  });

  await knex.schema.createTable('notification_prefs', (t) => {
    t.integer('user_id').unsigned().primary().references('users.id').onDelete('CASCADE');
    t.boolean('email_enabled').notNullable().defaultTo(true);
    t.boolean('push_enabled').notNullable().defaultTo(true);
    t.text('types'); // JSON { type: boolean }, missing = on
  });

  await knex.schema.createTable('push_subscriptions', (t) => {
    t.increments('id');
    t.integer('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE');
    t.string('endpoint', 700).notNullable();
    t.string('endpoint_hash', 64).notNullable().unique();
    t.string('p256dh', 200).notNullable();
    t.string('auth', 100).notNullable();
    t.timestamp('created_at').defaultTo(knex.fn.now());
  });

  await knex.schema.alterTable('users', (t) => {
    t.boolean('hide_from_leaderboard').notNullable().defaultTo(false);
  });
}

export async function down(knex) {
  await knex.schema.alterTable('users', (t) => t.dropColumn('hide_from_leaderboard'));
  for (const t of ['push_subscriptions', 'notification_prefs', 'notifications', 'study_plans', 'user_badges', 'user_missions', 'user_streaks', 'xp_ledger']) {
    await knex.schema.dropTableIfExists(t);
  }
}
