/** District geocoding, cached notice PDFs, reviewed legal references, per-purpose PDPA consent. */
export async function up(knex) {
  await knex.schema.alterTable('job_postings', (t) => {
    t.string('district', 120);
    t.decimal('lat', 9, 6);
    t.decimal('lng', 9, 6);
    t.string('geo_source', 20); // district | province
    t.string('pdf_file', 120); // cached copy in STORAGE_DIR/pdf
  });

  await knex.schema.createTable('geocode_cache', (t) => {
    t.string('query_hash', 64).primary();
    t.string('query', 255).notNullable();
    t.decimal('lat', 9, 6);
    t.decimal('lng', 9, 6);
    t.string('label', 255);
    t.timestamp('created_at').defaultTo(knex.fn.now());
  });

  await knex.schema.createTable('legal_refs', (t) => {
    t.increments('id');
    t.string('law_name', 255).notNullable();
    t.string('section', 60); // e.g. "มาตรา 5"
    t.string('title', 255).notNullable();
    t.text('content').notNullable();
    t.string('keywords', 500); // comma-separated terms used to match questions
    t.string('source_url', 500);
    t.string('status', 20).notNullable().defaultTo('draft'); // draft | approved
    t.integer('updated_by').unsigned();
    t.timestamp('approved_at');
    t.timestamp('updated_at').defaultTo(knex.fn.now());
    t.index(['status']);
  });

  await knex.schema.createTable('user_consents', (t) => {
    t.integer('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE');
    t.string('purpose', 30).notNullable(); // personalization | ai_processing | marketing
    t.boolean('granted').notNullable();
    t.string('version', 20).notNullable();
    t.timestamp('updated_at').defaultTo(knex.fn.now());
    t.primary(['user_id', 'purpose']);
  });

  // Users who signed up before this change ticked a box that included using their profile for recommendations.
  const users = await knex('users').select('id');
  if (users.length) {
    await knex('user_consents').insert(users.map((u) => ({ user_id: u.id, purpose: 'personalization', granted: true, version: 'v0-legacy' })));
  }
}

export async function down(knex) {
  await knex.schema.dropTableIfExists('user_consents');
  await knex.schema.dropTableIfExists('legal_refs');
  await knex.schema.dropTableIfExists('geocode_cache');
  await knex.schema.alterTable('job_postings', (t) => {
    for (const c of ['district', 'lat', 'lng', 'geo_source', 'pdf_file']) t.dropColumn(c);
  });
}
