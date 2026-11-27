// Points the app at a fresh, throwaway database for one test file.
// Default: SQLite file in a temp dir. With TEST_DB=mysql (see scripts/test-mysql.js): a new MySQL database.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

export async function useTestDb(name, extraEnv = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), `govjob-${name}-`));
  const env = { NODE_ENV: 'test', STORAGE_DIR: path.join(dir, 'storage'), ...extraEnv };
  if (process.env.TEST_DB === 'mysql') {
    const database = `t_${name}_${process.pid}`.replace(/[^a-z0-9_]/gi, '_');
    const mysql = await import('mysql2/promise');
    const conn = await mysql.createConnection({ host: process.env.TEST_MYSQL_HOST, port: Number(process.env.TEST_MYSQL_PORT), user: process.env.TEST_MYSQL_USER, password: process.env.TEST_MYSQL_PASSWORD || '' });
    await conn.query(`DROP DATABASE IF EXISTS \`${database}\``);
    await conn.query(`CREATE DATABASE \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    await conn.end();
    Object.assign(env, { DB_CLIENT: 'mysql', DB_HOST: process.env.TEST_MYSQL_HOST, DB_PORT: process.env.TEST_MYSQL_PORT, DB_USER: process.env.TEST_MYSQL_USER, DB_PASSWORD: process.env.TEST_MYSQL_PASSWORD || '', DB_NAME: database });
  } else {
    Object.assign(env, { DB_CLIENT: 'sqlite', DB_FILE: path.join(dir, 'test.sqlite3') });
  }
  Object.assign(process.env, env);
  return dir;
}
