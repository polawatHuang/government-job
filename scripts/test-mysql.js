// Runs the integration tests against a real, throwaway MySQL 8 server.
// The first run downloads the official MySQL binary (cached afterwards).  Usage: npm run test:mysql
import { spawnSync } from 'node:child_process';
import { createDB } from 'mysql-memory-server';

const db = await createDB({ version: '8.4.x', logLevel: 'ERROR' });
console.log(`MySQL ${db.mysql?.version || ''} on port ${db.port}`);
try {
  const files = process.argv.slice(2).length ? process.argv.slice(2) : ['test/search.test.js', 'test/phase2.test.js', 'test/phase3.test.js', 'test/phase4.test.js', 'test/accounts.test.js', 'test/polish.test.js', 'test/prep.test.js', 'test/admin-overview.test.js'];
  const r = spawnSync(process.execPath, ['--test', '--test-concurrency=1', ...files], {
    stdio: 'inherit',
    env: { ...process.env, TEST_DB: 'mysql', TEST_MYSQL_HOST: '127.0.0.1', TEST_MYSQL_PORT: String(db.port), TEST_MYSQL_USER: db.username, TEST_MYSQL_PASSWORD: '' },
  });
  process.exitCode = r.status ?? 1;
} finally {
  await db.stop();
}
