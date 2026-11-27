/** Accounts: email verification, password reset, and OAuth (Google) sign-in. */
export async function up(knex) {
  await knex.schema.alterTable('users', (t) => {
    t.timestamp('email_verified_at');
  });

  // Single-use tokens; only a SHA-256 of the token is stored.
  await knex.schema.createTable('auth_tokens', (t) => {
    t.string('token_hash', 64).primary();
    t.integer('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE');
    t.string('purpose', 20).notNullable(); // reset | verify
    t.timestamp('expires_at').notNullable();
    t.timestamp('used_at');
    t.timestamp('created_at').defaultTo(knex.fn.now());
    t.index(['user_id', 'purpose']);
  });

  await knex.schema.createTable('oauth_accounts', (t) => {
    t.increments('id');
    t.string('provider', 20).notNullable(); // google
    t.string('subject', 191).notNullable(); // provider's stable user id ("sub")
    t.integer('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE');
    t.string('email', 191);
    t.timestamp('created_at').defaultTo(knex.fn.now());
    t.unique(['provider', 'subject']);
  });
}

export async function down(knex) {
  await knex.schema.dropTableIfExists('oauth_accounts');
  await knex.schema.dropTableIfExists('auth_tokens');
  await knex.schema.alterTable('users', (t) => t.dropColumn('email_verified_at'));
}
