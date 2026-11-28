/** Include ministry in keyword search (MySQL FULLTEXT index; SQLite uses LIKE). */
async function hasIndex(knex) {
  const [rows] = await knex.raw("SELECT 1 FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'job_postings' AND index_name = 'ft_job_search' LIMIT 1");
  return rows.length > 0;
}

export async function up(knex) {
  if (knex.client.config.client !== 'mysql2') return;
  if (await hasIndex(knex)) await knex.raw('ALTER TABLE job_postings DROP INDEX ft_job_search');
  try {
    await knex.raw('ALTER TABLE job_postings ADD FULLTEXT ft_job_search (title, agency, ministry, position, location_text) WITH PARSER ngram');
  } catch (e) {
    console.warn('ngram FULLTEXT not available (MariaDB?): keyword search will use LIKE.', e.message);
  }
}

export async function down(knex) {
  if (knex.client.config.client !== 'mysql2') return;
  if (await hasIndex(knex)) await knex.raw('ALTER TABLE job_postings DROP INDEX ft_job_search');
  await knex.raw('ALTER TABLE job_postings ADD FULLTEXT ft_job_search (title, agency, position, location_text) WITH PARSER ngram');
}
