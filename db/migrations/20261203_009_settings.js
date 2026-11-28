/** Admin-editable service settings (API keys etc.), encrypted at rest. */
export async function up(knex) {
  await knex.schema.createTable('app_settings', (t) => {
    t.string('key', 64).primary();
    t.text('value_enc').notNullable(); // AES-256-GCM: iv.tag.ciphertext (base64url)
    t.integer('updated_by').unsigned();
    t.timestamp('updated_at').defaultTo(knex.fn.now());
  });
}
export async function down(knex) { await knex.schema.dropTableIfExists('app_settings'); }
