/** Tiers: subscriptions paid by bank transfer, verified with Slip2Go; per-day feature quotas. */
export async function up(knex) {
  await knex.schema.createTable('payments', (t) => {
    t.increments('id');
    t.integer('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE');
    t.string('plan', 30).notNullable();
    t.decimal('amount', 10, 2).notNullable();
    t.string('status', 20).notNullable().defaultTo('pending'); // pending | paid | failed | expired
    t.string('trans_ref', 64).unique(); // bank transaction ref from the slip (blocks slip reuse)
    t.string('provider_ref', 64); // Slip2Go referenceId
    t.string('result_code', 10);
    t.string('error', 500);
    t.integer('attempts').notNullable().defaultTo(0);
    t.text('provider_data'); // trimmed JSON of the verification result (no slip image stored)
    t.timestamp('paid_at');
    t.timestamp('created_at').defaultTo(knex.fn.now());
    t.index(['user_id', 'status']);
  });

  await knex.schema.createTable('subscriptions', (t) => {
    t.increments('id');
    t.integer('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE');
    t.string('plan', 30).notNullable();
    t.timestamp('starts_at').notNullable();
    t.timestamp('expires_at').notNullable();
    t.integer('payment_id').unsigned().references('payments.id').onDelete('SET NULL');
    t.string('granted_by', 20).notNullable().defaultTo('payment'); // payment | admin
    t.timestamp('created_at').defaultTo(knex.fn.now());
    t.index(['user_id', 'expires_at']);
  });

  await knex.schema.createTable('usage_counters', (t) => {
    t.integer('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE');
    t.string('feature', 30).notNullable();
    t.date('day').notNullable(); // Asia/Bangkok date
    t.integer('count').notNullable().defaultTo(0);
    t.primary(['user_id', 'feature', 'day']);
  });
}

export async function down(knex) {
  for (const t of ['usage_counters', 'subscriptions', 'payments']) await knex.schema.dropTableIfExists(t);
}
