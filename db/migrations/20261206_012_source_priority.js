/** Sources get a crawl priority (higher first) and an optional home province (e.g. Samut Prakan). */
export async function up(knex) {
  const has = await knex.schema.hasColumn('sources', 'priority');
  if (has) return;
  await knex.schema.alterTable('sources', (t) => {
    t.integer('priority').notNullable().defaultTo(0);
    t.string('province_code', 2);
  });
}

export async function down(knex) {
  await knex.schema.alterTable('sources', (t) => {
    t.dropColumn('priority');
    t.dropColumn('province_code');
  });
}
