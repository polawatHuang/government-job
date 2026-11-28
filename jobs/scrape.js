// Cron: discover new notices from every enabled source, then process a batch with AI.
// Suggested schedule: every 4 hours.  node jobs/scrape.js
import { db } from '../server/db.js';
import { scrapeSource } from '../server/services/scraper.js';
import { runJob } from './_runner.js';
import { processPending } from './extract.js';

await runJob('scrape', async () => {
  const sources = await db('sources').where({ enabled: true }).whereIn('type', ['html', 'rss', 'auto']);
  const lines = [];
  for (const s of sources) {
    try {
      const r = await scrapeSource(s);
      lines.push(`${s.name}: found ${r.found}, new ${r.created}`);
    } catch (e) {
      await db('sources').where({ id: s.id }).update({ last_status: `error: ${String(e.message).slice(0, 400)}` });
      lines.push(`${s.name}: ERROR ${e.message}`);
    }
  }
  lines.push(await processPending());
  return lines.join('\n');
}, { lockMinutes: 50 });
