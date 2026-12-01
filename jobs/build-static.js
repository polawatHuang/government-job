// Cron: pre-render job pages, sitemap.xml and dashboard JSON into /public.
// Run after scrape.  node jobs/build-static.js
import { mkdir, readdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { config } from '../server/config.js';
import { db } from '../server/db.js';
import { getPublishedPosting } from '../server/routes/jobs.js';
import { renderJobPage } from '../server/views/job-page.js';
import { dashboardStats } from '../server/services/stats.js';
import { aiEnabled, cached, chatJson } from '../server/ai/minimax.js';
import { PROMPT_VERSION, weeklyInsightMessages } from '../server/ai/prompts.js';
import { escapeHtml } from '../server/lib/util.js';
import { runJob } from './_runner.js';

const jobsDir = path.join(config.publicDir, 'jobs');
const dataDir = path.join(config.publicDir, 'data');

function isoWeek(d = new Date()) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
  const y = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return `${t.getUTCFullYear()}-W${Math.ceil(((t - y) / 86400000 + 1) / 7)}`;
}

await runJob('build_static', async () => {
  await mkdir(jobsDir, { recursive: true });
  await mkdir(dataDir, { recursive: true });

  const ids = (await db('job_postings').where({ status: 'published' }).select('id')).map((r) => r.id);
  const keep = new Set();
  const urls = [];
  for (const id of ids) {
    const p = await getPublishedPosting(id);
    const file = `${p.id}-${p.slug}.html`;
    keep.add(file);
    await writeFile(path.join(jobsDir, file), renderJobPage(p));
    urls.push({ loc: `${config.appUrl}${encodeURI(p.url)}`, lastmod: String(p.updated_at || p.published_at || '').slice(0, 10) });
  }
  // Remove pages of postings that were unpublished.
  let removed = 0;
  for (const f of await readdir(jobsDir)) {
    if (f.endsWith('.html') && !keep.has(f)) { await unlink(path.join(jobsDir, f)); removed++; }
  }

  const staticPages = ['/', '/jobs.html', '/exam.html', '/news.html', '/stories.html', '/dashboard.html', '/pricing.html'];
  for (const n of await db('news_posts').where({ status: 'published' }).select('slug', 'updated_at').catch(() => [])) {
    urls.push({ loc: `${config.appUrl}/news/${n.slug}`, lastmod: String(n.updated_at || '').slice(0, 10) });
  }
  for (const st of await db('stories').where({ status: 'published' }).select('id', 'updated_at')) {
    urls.push({ loc: `${config.appUrl}/story.html?id=${st.id}`, lastmod: String(st.updated_at || '').slice(0, 10) });
  }
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${staticPages.map((p) => `<url><loc>${config.appUrl}${p}</loc><changefreq>daily</changefreq></url>`).join('\n')}
${urls.map((u) => `<url><loc>${escapeHtml(u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}</url>`).join('\n')}
</urlset>`;
  await writeFile(path.join(config.publicDir, 'sitemap.xml'), sitemap);

  const stats = await dashboardStats();
  if (aiEnabled() && stats.kpi.total_published > 0) {
    try {
      const { kpi, by_type, by_region, top_provinces, top_ministries } = stats;
      stats.insight = await cached('weekly_insight', [PROMPT_VERSION, isoWeek()], () => chatJson({
        purpose: 'weekly_insight',
        messages: weeklyInsightMessages({ stats: { kpi, by_type, by_region, top_provinces: top_provinces.slice(0, 5), top_ministries: top_ministries.slice(0, 5) } }),
        schema: z.object({ headline: z.string(), insights: z.array(z.string()).min(1).max(6) }),
        maxTokens: 1500,
      }));
    } catch (e) { console.error('weekly insight failed:', e.message); }
  }
  await writeFile(path.join(dataDir, 'dashboard.json'), JSON.stringify(stats));

  return `pages ${ids.length}, removed ${removed}, sitemap ${urls.length + staticPages.length} urls`;
}, { lockMinutes: 20 });
