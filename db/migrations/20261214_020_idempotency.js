/**
 * กันบันทึกซ้ำ: เก็บผลของคำขอที่ส่งหัว Idempotency-Key ไว้ 24 ชั่วโมง
 * ส่งคำขอเดิมซ้ำ (กดสองครั้ง เน็ตหลุดแล้วลองใหม่) จะได้คำตอบเดิม ไม่สร้างข้อมูลซ้ำ ดู server/middleware/idempotency.js
 */
export async function up(knex) {
  if (await knex.schema.hasTable('idempotency_keys')) return;
  const isMysql = knex.client.config.client === 'mysql2';
  await knex.schema.createTable('idempotency_keys', (t) => {
    t.increments('id');
    t.string('scope', 80).notNullable(); // u:<user id> | ip:<address>
    t.string('idem_key', 100).notNullable();
    t.string('request_hash', 64).notNullable(); // sha256 ของ method + path + body
    t.string('state', 10).notNullable().defaultTo('pending'); // pending | done
    t.integer('response_status');
    isMysql ? t.specificType('response_body', 'MEDIUMTEXT') : t.text('response_body');
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now()).index();
    t.unique(['scope', 'idem_key']);
  });
}

export async function down(knex) {
  await knex.schema.dropTableIfExists('idempotency_keys');
}
