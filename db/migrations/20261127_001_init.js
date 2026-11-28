/** Phase 1 schema: users, profiles, sources, job postings, AI + cron bookkeeping. */
export async function up(knex) {
  const isMysql = knex.client.config.client === 'mysql2';
  // MySQL/MariaDB commit each CREATE TABLE immediately, so a failed first run can leave some
  // tables behind. Skipping tables that already exist makes re-running this migration safe.
  const createTable = async (name, fn) => {
    if (await knex.schema.hasTable(name)) return;
    await knex.schema.createTable(name, fn);
  };

  await createTable('users', (t) => {
    t.increments('id');
    t.string('email', 191).notNullable().unique();
    t.string('password_hash', 100).notNullable();
    t.string('display_name', 100).notNullable();
    t.string('role', 20).notNullable().defaultTo('user'); // user | admin
    t.timestamp('created_at').defaultTo(knex.fn.now());
  });

  await createTable('sessions', (t) => {
    t.string('token_hash', 64).primary();
    t.integer('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE');
    t.timestamp('expires_at').notNullable();
    t.timestamp('created_at').defaultTo(knex.fn.now());
  });

  await createTable('provinces', (t) => {
    t.string('code', 4).primary();
    t.string('name_th', 60).notNullable();
    t.string('name_en', 60).notNullable();
    t.string('region', 20).notNullable();
    t.decimal('lat', 9, 6).notNullable();
    t.decimal('lng', 9, 6).notNullable();
  });

  await createTable('user_profiles', (t) => {
    t.integer('user_id').unsigned().primary().references('users.id').onDelete('CASCADE');
    t.string('education_level', 20); // m6 | vocational | high_vocational | bachelor | master | doctorate
    t.string('major', 120);
    t.string('province_code', 4).references('provinces.code');
    t.string('kor_status', 20); // none | passed_vocational | passed_bachelor | passed_master
    t.string('goal_agency', 191);
    t.string('goal_position', 191);
    t.date('goal_exam_date');
    t.timestamp('onboarded_at');
  });

  await createTable('sources', (t) => {
    t.increments('id');
    t.string('name', 191).notNullable();
    t.string('type', 20).notNullable(); // html | rss | manual
    t.string('url', 500);
    t.text('config'); // JSON: selectors etc.
    t.boolean('enabled').notNullable().defaultTo(true);
    t.timestamp('last_run_at');
    t.string('last_status', 500);
  });

  await createTable('job_postings', (t) => {
    t.increments('id');
    t.string('slug', 191).notNullable();
    t.integer('source_id').unsigned().references('sources.id').onDelete('SET NULL');
    t.string('source_url', 500).notNullable();
    t.string('source_hash', 64).notNullable().unique();
    t.string('pdf_url', 500);
    t.string('status', 20).notNullable().defaultTo('pending');
    // pending (waiting for AI) | needs_review | published | rejected | error
    t.string('title', 500).notNullable();
    t.string('agency', 255);
    t.string('ministry', 255);
    t.string('position', 255);
    t.string('job_type', 30); // civil_servant | government_employee | permanent_employee | temporary_employee | state_enterprise | other
    t.integer('vacancies');
    t.integer('salary_min');
    t.integer('salary_max');
    t.text('education_levels'); // JSON array
    t.text('majors'); // JSON array
    t.boolean('kor_required');
    t.string('province_code', 4).references('provinces.code');
    t.string('location_text', 255);
    t.date('apply_start');
    t.date('apply_end');
    t.date('exam_date');
    t.integer('fee');
    t.string('apply_url', 500);
    t.text('qualifications');
    t.text('documents_required'); // JSON array
    t.text('exam_subjects'); // JSON array
    t.text('selection_method');
    t.text('summary');
    t.text('highlights'); // JSON array of short bullet strings
    t.float('ai_confidence');
    t.string('error', 500);
    t.timestamp('published_at');
    t.timestamp('created_at').defaultTo(knex.fn.now());
    t.timestamp('updated_at').defaultTo(knex.fn.now());
    t.index(['status', 'apply_end']);
    t.index(['province_code']);
    t.index(['job_type']);
  });

  await createTable('job_posting_raw', (t) => {
    t.integer('posting_id').unsigned().primary().references('job_postings.id').onDelete('CASCADE');
    isMysql ? t.specificType('text', 'MEDIUMTEXT') : t.text('text');
    t.timestamp('fetched_at').defaultTo(knex.fn.now());
  });

  await createTable('saved_jobs', (t) => {
    t.integer('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE');
    t.integer('posting_id').unsigned().notNullable().references('job_postings.id').onDelete('CASCADE');
    t.text('checklist'); // JSON: { "<doc index>": true }
    t.timestamp('created_at').defaultTo(knex.fn.now());
    t.primary(['user_id', 'posting_id']);
  });

  await createTable('saved_searches', (t) => {
    t.increments('id');
    t.integer('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE');
    t.string('label', 191).notNullable();
    t.text('query').notNullable(); // JSON filters
    t.timestamp('last_notified_at');
    t.timestamp('created_at').defaultTo(knex.fn.now());
  });

  await createTable('ai_cache', (t) => {
    t.string('cache_key', 64).primary();
    t.string('purpose', 40).notNullable();
    t.text('value').notNullable();
    t.timestamp('created_at').defaultTo(knex.fn.now());
  });

  await createTable('ai_usage_log', (t) => {
    t.increments('id');
    t.string('purpose', 40).notNullable();
    t.string('model', 60).notNullable();
    t.integer('prompt_tokens').defaultTo(0);
    t.integer('completion_tokens').defaultTo(0);
    t.integer('total_tokens').defaultTo(0);
    t.integer('duration_ms').defaultTo(0);
    t.boolean('ok').notNullable();
    t.string('error', 500);
    t.timestamp('created_at').defaultTo(knex.fn.now());
    t.index(['created_at']);
  });

  await createTable('cron_runs', (t) => {
    t.increments('id');
    t.string('job', 40).notNullable();
    t.timestamp('started_at').defaultTo(knex.fn.now());
    t.timestamp('finished_at');
    t.string('status', 20).notNullable(); // running | ok | error | skipped
    t.text('message');
  });

  await createTable('job_locks', (t) => {
    t.string('name', 40).primary();
    t.timestamp('locked_until').notNullable();
  });

  await createTable('audit_log', (t) => {
    t.increments('id');
    t.integer('user_id').unsigned();
    t.string('action', 60).notNullable();
    t.string('target', 191);
    t.text('meta');
    t.timestamp('created_at').defaultTo(knex.fn.now());
  });

  if (isMysql) {
    // Thai has no spaces, so only the ngram parser makes FULLTEXT useful. MariaDB has no ngram
    // parser: skip the index there and search falls back to LIKE (see services/search.js).
    try {
      const [idx] = await knex.raw("SELECT 1 FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'job_postings' AND index_name = 'ft_job_search' LIMIT 1");
      if (!idx.length) await knex.raw('ALTER TABLE job_postings ADD FULLTEXT ft_job_search (title, agency, position, location_text) WITH PARSER ngram');
    } catch (e) {
      console.warn('ngram FULLTEXT not available (MariaDB?): keyword search will use LIKE.', e.message);
    }
  }
}

export async function down(knex) {
  for (const t of [
    'audit_log', 'job_locks', 'cron_runs', 'ai_usage_log', 'ai_cache', 'saved_searches', 'saved_jobs',
    'job_posting_raw', 'job_postings', 'sources', 'user_profiles', 'provinces', 'sessions', 'users',
  ]) await knex.schema.dropTableIfExists(t);
}
