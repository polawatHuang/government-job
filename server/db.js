import knexFactory from 'knex';
import { config } from './config.js';

const c = config.db;
export const isMysql = c.client === 'mysql';

export const db = knexFactory(
  isMysql
    ? {
        client: 'mysql2',
        connection: {
          host: c.host, port: c.port, user: c.user, password: c.password, database: c.database,
          charset: 'utf8mb4', timezone: 'Z', dateStrings: true,
        },
        pool: { min: 0, max: 5 },
      }
    : {
        client: 'better-sqlite3',
        connection: { filename: c.file },
        useNullAsDefault: true,
      },
);

/** Current timestamp as an ISO-ish string that both MySQL and SQLite accept. */
export const now = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
