/** Recent LINE OA chat turns so the AI can follow a conversation (pruned to the last 20 per user). */
export async function up(knex) {
  if (await knex.schema.hasTable('line_chat_messages')) return;
  await knex.schema.createTable('line_chat_messages', (t) => {
    t.increments('id');
    t.string('line_user_id', 64).notNullable().index();
    t.string('role', 12).notNullable(); // user | assistant
    t.text('content').notNullable();
    t.timestamp('created_at').defaultTo(knex.fn.now());
  });
}

export async function down(knex) {
  await knex.schema.dropTableIfExists('line_chat_messages');
}
