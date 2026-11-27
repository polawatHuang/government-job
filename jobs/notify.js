// Cron: send reminders and saved-search matches. Suggested schedule: every hour (after scrape is fine).
import { runJob } from './_runner.js';
import { checkDeadlines, checkSavedSearches, checkStreaks } from '../server/services/reminders.js';

await runJob('notify', async () => {
  const hour = Number(new Date().toLocaleString('en-US', { hour: 'numeric', hour12: false, timeZone: 'Asia/Bangkok' }));
  const matches = await checkSavedSearches();
  const deadlines = await checkDeadlines();
  const streaks = await checkStreaks(hour);
  return `saved-search ${matches}, deadlines ${deadlines}, streak ${streaks}`;
}, { lockMinutes: 30 });
