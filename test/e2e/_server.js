// เปิดระบบจริงสำหรับ E2E: ฐานข้อมูล SQLite ชั่วคราว รัน migration + seed (--demo) แล้ว start server บนพอร์ตว่าง
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import net from 'node:net';
import path from 'node:path';

const freePort = () => new Promise((resolve) => { const s = net.createServer().listen(0, () => { const { port } = s.address(); s.close(() => resolve(port)); }); });

export async function startServer(extraEnv = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'govjob-e2e-'));
  const port = await freePort();
  const env = {
    ...process.env, NODE_ENV: 'test', DB_CLIENT: 'sqlite', DB_FILE: path.join(dir, 'e2e.sqlite3'), STORAGE_DIR: path.join(dir, 'storage'),
    PORT: String(port), APP_URL: `http://127.0.0.1:${port}`, SMTP_HOST: '', MINIMAX_API_KEY: '', ADMIN_EMAILS: '',
    SLIP2GO_API_URL: '', SLIP2GO_SECRET_KEY: '', PROMPTPAY_ID: '', PAYMENT_RECEIVER_ACCOUNT: '', PAYMENT_RECEIVER_NAME_TH: '',
    ...extraEnv,
  };
  execFileSync(process.execPath, ['db/migrate.js'], { env, stdio: 'ignore' });
  execFileSync(process.execPath, ['db/seed.js', '--demo'], { env, stdio: 'ignore' });
  const child = spawn(process.execPath, ['server/index.js'], { env, stdio: ['ignore', 'pipe', 'inherit'] });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`${base}/api/meta`)).ok) break; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  return { base, env, stop: () => child.kill() };
}
