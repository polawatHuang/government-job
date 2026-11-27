// Process pending postings with AI (also called by scrape.js). Batches stay small for shared hosting.
// node jobs/extract.js [--retry-errors]
import { pathToFileURL } from 'node:url';
import { db } from '../server/db.js';
import { aiEnabled } from '../server/ai/minimax.js';
import { processPosting } from '../server/services/postings.js';
import { runJob } from './_runner.js';

export async function processPending({ limit = 15, retryErrors = false } = {}) {
  if (!aiEnabled()) return 'AI disabled: MINIMAX_API_KEY not set, postings stay pending';
  const statuses = retryErrors ? ['pending', 'error'] : ['pending'];
  const rows = await db('job_postings').whereIn('status', statuses).orderBy('id').limit(limit).select('id');
  const tally = {};
  for (const { id } of rows) {
    try {
      const r = await processPosting(id);
      tally[r.status] = (tally[r.status] || 0) + 1;
    } catch (e) {
      tally.error = (tally.error || 0) + 1;
      console.error(`posting ${id}:`, e.message);
    }
  }
  return `processed ${rows.length}: ${JSON.stringify(tally)}`;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  await runJob('extract', () => processPending({ retryErrors: process.argv.includes('--retry-errors') }));
}
