import path from 'node:path';
import { config, ROOT } from './config.js';
import { createApp } from './app.js';
import { db } from './db.js';
import { loadSettings, watchSettings } from './services/settings.js';

// Bring the database schema up to date on every start, so a deploy that forgot
// "npm run migrate" still works. Knex's migration lock keeps parallel processes safe.
// Set AUTO_MIGRATE=0 to turn this off.
if (process.env.AUTO_MIGRATE !== '0') {
  try {
    const [batch, files] = await db.migrate.latest({ directory: path.join(ROOT, 'db/migrations'), loadExtensions: ['.js'] });
    if (files.length) console.log(`Migrations applied (batch ${batch}): ${files.join(', ')}`);
  } catch (e) {
    console.error('Auto-migrate failed (run "npm run migrate" by hand):', e.message);
  }
}

await loadSettings({ force: true });
watchSettings();

const app = createApp();
app.listen(config.port, () => console.log(`Server running on ${config.appUrl} (port ${config.port}, ${config.env})`));
