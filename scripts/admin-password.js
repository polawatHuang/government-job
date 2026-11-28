// Create an admin account or set an admin's password.
//
//   npm run admin:password -- you@example.com              -> random strong password, prints SQL
//   npm run admin:password -- you@example.com 'MyPass123'  -> your own password, prints SQL
//   add --apply to write straight to the database configured in .env instead of printing SQL
//
// The SQL is for MySQL/MariaDB (paste it into phpMyAdmin → SQL). The password is stored only
// as a bcrypt hash, so the plain text is shown once here and never saved anywhere.
import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const [rawEmail, given] = args.filter((a) => a !== '--apply');
const email = String(rawEmail || '').trim().toLowerCase();

if (!/^[^\s@'"\\]+@[^\s@'"\\]+\.[^\s@'"\\]+$/.test(email)) {
  console.error('ใช้งาน: npm run admin:password -- อีเมล [รหัสผ่าน] [--apply]');
  process.exit(1);
}
if (given != null && given.length < 8) {
  console.error('รหัสผ่านต้องยาวอย่างน้อย 8 ตัวอักษร');
  process.exit(1);
}
// Readable random password: 16 chars from an alphabet without look-alikes (0/O, 1/l/I).
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
const password = given ?? [...randomBytes(16)].map((b) => ALPHABET[b % ALPHABET.length]).join('');
const hash = await bcrypt.hash(password, 11);

if (apply) {
  const { db } = await import('../server/db.js');
  const now = new Date();
  const existing = await db('users').where({ email }).first('id');
  let id = existing?.id;
  if (id) {
    await db('users').where({ id }).update({ password_hash: hash, role: 'admin' });
    await db('users').where({ id }).whereNull('email_verified_at').update({ email_verified_at: now });
    await db('sessions').where({ user_id: id }).del(); // sign out everywhere with the old password
  } else {
    [id] = await db('users').insert({ email, password_hash: hash, display_name: 'ผู้ดูแลระบบ', role: 'admin', email_verified_at: now });
    id = typeof id === 'object' ? id.id : id;
  }
  await db.destroy();
  console.log(`\n✅ ${existing ? 'ตั้งรหัสผ่านใหม่' : 'สร้างบัญชี'} admin เรียบร้อย (id ${id})`);
} else {
  console.log(`\n-- วางใน phpMyAdmin → แท็บ SQL แล้วกด Go (MySQL/MariaDB)
INSERT INTO users (email, password_hash, display_name, role, email_verified_at, created_at)
VALUES ('${email}', '${hash}', 'ผู้ดูแลระบบ', 'admin', NOW(), NOW())
ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash), role = 'admin', email_verified_at = COALESCE(email_verified_at, NOW());
DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE email = '${email}');`);
}
console.log(`\nอีเมล:    ${email}\nรหัสผ่าน: ${password}\nเข้าสู่ระบบที่หน้า /auth.html ตามปกติ แล้วจะเข้าหน้า /admin.html ให้อัตโนมัติ\n`);
