// Shared wrapper for cron scripts: DB lock (no overlapping runs), cron_runs logging, clean exit.
import { db, now } from '../server/db.js';
import { loadSettings } from '../server/services/settings.js';

export async function runJob(name, fn, { lockMinutes = 30 } = {}) {
  await loadSettings({ force: true }); // API keys saved from the admin page
  const until = new Date(Date.now() + lockMinutes * 60000).toISOString().slice(0, 19).replace('T', ' ');
  const current = now();
  let locked = false;
  try {
    await db.transaction(async (trx) => {
      const row = await trx('job_locks').where({ name }).first();
      if (row && row.locked_until > current) return;
      if (row) await trx('job_locks').where({ name }).update({ locked_until: until });
      else await trx('job_locks').insert({ name, locked_until: until });
      locked = true;
    });
  } catch (e) {
    console.error(`[${name}] lock failed`, e.message);
  }
  if (!locked) {
    console.log(`[${name}] another run is in progress, skipping`);
    await db('cron_runs').insert({ job: name, status: 'skipped', finished_at: now(), message: 'locked' });
    await db.destroy();
    return;
  }

  const [runId] = await db('cron_runs').insert({ job: name, status: 'running' });
  const id = typeof runId === 'object' ? runId.id : runId;
  let status = 'ok';
  let message = '';
  try {
    message = (await fn()) || '';
    console.log(`[${name}] ok ${message}`);
  } catch (e) {
    status = 'error';
    message = e.stack || String(e);
    console.error(`[${name}] error`, e);
    process.exitCode = 1;
  } finally {
    await db('cron_runs').where({ id }).update({ status, message: String(message).slice(0, 5000), finished_at: now() });
    await db('job_locks').where({ name }).del();
    await db.destroy();
  }
}
