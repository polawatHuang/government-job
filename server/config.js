import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envFile = path.join(ROOT, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

const env = (k, d = '') => process.env[k] ?? d;

export const config = {
  env: env('NODE_ENV', 'development'),
  isProd: env('NODE_ENV') === 'production',
  port: Number(env('PORT', 3000)),
  appUrl: env('APP_URL', 'http://localhost:3000').replace(/\/$/, ''),
  sessionSecret: env('SESSION_SECRET', 'dev-secret'),
  adminEmails: env('ADMIN_EMAILS').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
  db: {
    client: env('DB_CLIENT', 'mysql'),
    host: env('DB_HOST', 'localhost'),
    port: Number(env('DB_PORT', 3306)),
    user: env('DB_USER'),
    password: env('DB_PASSWORD'),
    database: env('DB_NAME'),
    file: path.resolve(ROOT, env('DB_FILE', './dev.sqlite3')),
  },
  minimax: {
    apiKey: env('MINIMAX_API_KEY'),
    baseUrl: env('MINIMAX_BASE_URL', 'https://api.minimax.io/v1').replace(/\/$/, ''),
    model: env('MINIMAX_MODEL_CHAT', 'MiniMax-M3.1-Flash'),
    reasoningEffort: env('MINIMAX_REASONING_EFFORT', 'low'),
    dailyTokenBudget: Number(env('AI_DAILY_TOKEN_BUDGET', 2_000_000)),
  },
  scraper: {
    userAgent: env('SCRAPER_USER_AGENT', 'GovJobBot/0.1'),
    delayMs: Number(env('SCRAPER_DELAY_MS', 1200)),
  },
  storageDir: path.resolve(ROOT, env('STORAGE_DIR', './storage')),
  publicDir: path.join(ROOT, 'public'),
};
