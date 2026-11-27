/** Include ministry in keyword search (MySQL FULLTEXT index; SQLite uses LIKE). */
export async function up(knex) {
  if (knex.client.config.client !== 'mysql2') return;
  await knex.raw('ALTER TABLE job_postings DROP INDEX ft_job_search');
  await knex.raw('ALTER TABLE job_postings ADD FULLTEXT ft_job_search (title, agency, ministry, position, location_text) WITH PARSER ngram');
}

export async function down(knex) {
  if (knex.client.config.client !== 'mysql2') return;
  await knex.raw('ALTER TABLE job_postings DROP INDEX ft_job_search');
  await knex.raw('ALTER TABLE job_postings ADD FULLTEXT ft_job_search (title, agency, position, location_text) WITH PARSER ngram');
}
