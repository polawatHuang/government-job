/**
 * LINE inbox: one row per LINE user who talked to the OA (profile, AI on/off, unread, handoff),
 * and every chat message is kept (not just the last 20) with who sent it.
 */
export async function up(knex) {
  if (!(await knex.schema.hasTable('line_contacts'))) {
    await knex.schema.createTable('line_contacts', (t) => {
      t.string('line_user_id', 64).primary();
      t.string('display_name', 150);
      t.string('picture_url', 500);
      t.timestamp('profile_at').nullable();
      t.boolean('followed').notNullable().defaultTo(true);
      t.boolean('ai_paused').notNullable().defaultTo(false);
      t.timestamp('ai_paused_until').nullable(); // null while paused = until an admin turns AI back on
      t.timestamp('handoff_at').nullable(); // user asked for a human
      t.boolean('done').notNullable().defaultTo(false);
      t.integer('unread').notNullable().defaultTo(0);
      t.timestamp('last_message_at').nullable().index(); // null = never chatted 1:1 (hidden from the inbox)
      t.string('last_preview', 200);
      t.string('last_sender', 12);
      t.integer('ai_context_from').notNullable().defaultTo(0); // "เริ่มใหม่": AI ignores messages up to this id
      t.string('ai_day', 10); // guest AI allowance counter (Bangkok date)
      t.integer('ai_today').notNullable().defaultTo(0);
      t.string('reply_token', 255); // unused reply token from a message the bot did not answer
      t.timestamp('reply_token_at').nullable();
      t.timestamp('created_at').defaultTo(knex.fn.now());
    });
  }
  if (!(await knex.schema.hasColumn('line_chat_messages', 'sender'))) {
    await knex.schema.alterTable('line_chat_messages', (t) => {
      t.string('sender', 12); // user | ai | admin | bot | notify | system (null on old rows = user/ai by role)
      t.string('kind', 16).notNullable().defaultTo('text'); // text | sticker | image | video | audio | file | location | event
      t.integer('admin_id').unsigned().nullable();
      t.text('meta'); // JSON: { mid } for LINE media, { jobs: [{ id, title }] } for job cards
    });
  }
  // Contacts for people who already chatted before the inbox existed.
  const users = await knex('line_chat_messages').distinct('line_user_id').pluck('line_user_id');
  for (const id of users) {
    const last = await knex('line_chat_messages').where({ line_user_id: id }).orderBy('id', 'desc').first('content', 'created_at', 'role');
    await knex('line_contacts').insert({
      line_user_id: id, last_message_at: last.created_at, last_preview: String(last.content).slice(0, 200), last_sender: last.role === 'user' ? 'user' : 'ai',
    }).onConflict('line_user_id').ignore();
  }
}

export async function down(knex) {
  await knex.schema.dropTableIfExists('line_contacts');
  if (await knex.schema.hasColumn('line_chat_messages', 'sender')) {
    await knex.schema.alterTable('line_chat_messages', (t) => {
      t.dropColumn('sender'); t.dropColumn('kind'); t.dropColumn('admin_id'); t.dropColumn('meta');
    });
  }
}
