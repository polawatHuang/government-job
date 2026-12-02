// กฎสำคัญของโปรเจกต์ที่ตรวจด้วยโปรแกรม ไม่พึ่งความจำของคนหรือ AI (รันใน CI และ /implement)
//   npm run check
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { loadChanges } from './tickets-flow.js';

const errors = [];

// 1) migration: ชื่อ YYYYMMDD_NNN_ชื่อ.js เลขลำดับไม่ซ้ำ เรียงตามชื่อไฟล์ และย้อนกลับได้ (มี down)
const migs = readdirSync('db/migrations').filter((f) => f.endsWith('.js')).sort();
let last = 0;
for (const f of migs) {
  const m = f.match(/^(\d{8})_(\d{3})_[a-z0-9_]+\.js$/);
  if (!m) { errors.push(`db/migrations/${f}: ชื่อต้องเป็น YYYYMMDD_NNN_name.js`); continue; }
  const n = Number(m[2]);
  if (n !== last + 1) errors.push(`db/migrations/${f}: เลขลำดับควรเป็น ${String(last + 1).padStart(3, '0')} (ห้ามข้ามหรือซ้ำ)`);
  last = n;
  const src = readFileSync(path.join('db/migrations', f), 'utf8');
  if (!/export (async )?function up\b/.test(src) || !/export (async )?function down\b/.test(src)) errors.push(`db/migrations/${f}: ต้อง export ทั้ง up และ down`);
}

// 2) หน้าเว็บทุกหน้าโหลด CSS/JS เวอร์ชันเดียวกัน และ CSS ตรงกับ ASSET_VERSION (ไม่อย่างนั้นผู้ใช้ค้างไฟล์เก่า)
const asset = readFileSync('server/views/shell.js', 'utf8').match(/ASSET_VERSION = '(\d+)'/)?.[1];
const pages = readdirSync('public').filter((f) => f.endsWith('.html'));
const versions = { css: new Set(), js: new Set() };
for (const p of pages) {
  const html = readFileSync(path.join('public', p), 'utf8');
  for (const v of html.matchAll(/\/css\/app\.css\?v=(\d+)/g)) { versions.css.add(v[1]); if (v[1] !== asset) errors.push(`public/${p}: app.css?v=${v[1]} ไม่ตรงกับ ASSET_VERSION ${asset} ใน server/views/shell.js`); }
  for (const v of html.matchAll(/\/js\/app\.js\?v=(\d+)/g)) versions.js.add(v[1]);
}
if (versions.js.size > 1) errors.push(`public/*.html: app.js ใช้หลายเวอร์ชัน (${[...versions.js].join(', ')}) ให้ทุกหน้าใช้เลขเดียวกัน`);

// 3) ห้ามมีไฟล์ความลับใน git
let tracked = [];
try { tracked = execFileSync('git', ['ls-files'], { encoding: 'utf8' }).split('\n'); } catch { /* not a git checkout */ }
for (const f of tracked) {
  if (/(^|\/)\.env$|(^|\/)\.env\.(?!example$)[^/]+$|\.sqlite3$|(^|\/)storage\//.test(f)) errors.push(`${f}: ห้าม commit ไฟล์นี้ (ความลับหรือข้อมูลจริง)`);
}

// 4) ticket ใน docs/changes ถูกรูปแบบ
errors.push(...loadChanges().errors);

if (errors.length) {
  console.error(errors.map((e) => `✗ ${e}`).join('\n'));
  console.error(`\nพบ ${errors.length} จุดที่ผิดกฎของโปรเจกต์ (ดู AGENTS.md)`);
  process.exit(1);
}
console.log(`ผ่านกฎของโปรเจกต์: migration ${migs.length} ไฟล์, หน้าเว็บ ${pages.length} หน้า (asset v${asset}), ไม่มีไฟล์ความลับใน git, ticket ถูกรูปแบบ`);
