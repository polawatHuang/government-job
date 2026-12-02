import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import { config } from './config.js';
import { loadUser } from './middleware/auth.js';
import { csrfGuard, errorHandler } from './middleware/http.js';
import { idempotency } from './middleware/idempotency.js';
import authRoutes, { lineCallback, lineStart } from './routes/auth.js';
import meRoutes from './routes/me.js';
import jobRoutes, { getPublishedPosting } from './routes/jobs.js';
import publicRoutes from './routes/public.js';
import adminRoutes from './routes/admin.js';
import examRoutes from './routes/exams.js';
import tutorRoutes from './routes/tutor.js';
import billingRoutes from './routes/billing.js';
import gameRoutes from './routes/game.js';
import notificationRoutes from './routes/notifications.js';
import storyRoutes from './routes/stories.js';
import chatbotRoutes from './routes/chatbot.js';
import interviewRoutes from './routes/interview.js';
import lineRoutes, { lineWebhook } from './routes/line.js';
import newsRoutes from './routes/news.js';
import { getNews, listNews, renderNewsPage } from './services/news.js';
import compression from 'compression';
import { readImage } from './services/media.js';
import { db } from './db.js';
import { renderJobPage } from './views/job-page.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1); // behind the hosting's proxy (Passenger/LiteSpeed)
  app.disable('x-powered-by');

  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", 'https://cdnjs.cloudflare.com', 'https://unpkg.com', 'https://cdn.jsdelivr.net'],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com', 'https://unpkg.com', 'https://cdnjs.cloudflare.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        imgSrc: ["'self'", 'data:', 'https://*.tile.openstreetmap.org', 'https://*.basemaps.cartocdn.com', 'https://profile.line-scdn.net', 'https://sprofile.line-scdn.net'],
        connectSrc: ["'self'"],
        frameSrc: ["'self'"],
        upgradeInsecureRequests: config.isProd ? [] : null,
      },
    },
    crossOriginEmbedderPolicy: false,
  }));
  const smallJson = express.json({ limit: '200kb' });
  // Slip uploads carry an image and use their own larger parser (routes/billing.js).
  const ownParser = (p) => /^\/api\/billing\/payments\/\d+\/slip$/.test(p) || p === '/api/stories' || p === '/webhooks/line';
  app.use((req, res, next) => (ownParser(req.path) ? next() : smallJson(req, res, next)));
  app.use(cookieParser());
  app.use(compression({ filter: (req, res) => !String(res.getHeader('Content-Type') || '').includes('text/event-stream') && compression.filter(req, res) }));

  // LINE Messaging API webhook (verifies the signature on the raw body).
  app.post('/webhooks/line', express.raw({ type: '*/*', limit: '1mb' }), lineWebhook);

  const api = express.Router();
  api.use(loadUser, csrfGuard, idempotency);
  api.use('/auth', authRoutes);
  api.use('/me', meRoutes);
  api.use('/jobs', jobRoutes);
  api.use('/admin', adminRoutes);
  api.use('/exam', examRoutes);
  api.use('/tutor', tutorRoutes);
  api.use('/billing', billingRoutes);
  api.use('/game', gameRoutes);
  api.use('/notifications', notificationRoutes);
  api.use('/stories', storyRoutes);
  api.use('/chatbot', chatbotRoutes);
  api.use('/interview', interviewRoutes);
  api.use('/line', lineRoutes);
  api.use('/news', newsRoutes);
  api.use('/', publicRoutes);
  api.use((_req, res) => res.status(404).json({ ok: false, error: { code: 'not_found', message: 'ไม่พบ API นี้' } }));
  api.use(errorHandler);
  app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); }, api);

  // LINE Login: browser redirects (not JSON APIs).
  app.get('/auth/line', loadUser, lineStart);
  app.get('/auth/line/callback', loadUser, lineCallback);

  // Story photos: public once the story is published; otherwise only the author/admin may load them.
  app.get('/media/stories/:file', loadUser, async (req, res, next) => {
    try {
      const img = await db('story_images as i').join('stories as s', 's.id', 'i.story_id').where('i.file', req.params.file).first('s.status', 's.user_id');
      if (!img || (img.status !== 'published' && img.user_id !== req.user?.id && req.user?.role !== 'admin')) return next();
      const buf = await readImage('stories', req.params.file);
      if (!buf) return next();
      res.set({ 'Content-Type': 'image/jpeg', 'Cache-Control': img.status === 'published' ? 'public, max-age=604800' : 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
      res.send(buf);
    } catch (e) { next(e); }
  });

  // PDF.js (viewer + worker) served from the installed package, same origin so the worker is allowed.
  const pdfjsDir = path.join(config.publicDir, '..', 'node_modules', 'pdfjs-dist', 'build');
  app.get(/^\/vendor\/pdfjs\/(pdf\.min\.mjs|pdf\.worker\.min\.mjs)$/, (req, res) => {
    res.set('Cache-Control', 'public, max-age=2592000, immutable');
    res.type('text/javascript').sendFile(path.join(pdfjsDir, req.params[0]));
  });

  // robots.txt is generated so the Sitemap line always carries the real domain (APP_URL).
  app.get('/robots.txt', (_req, res) => {
    res.type('text/plain').set('Cache-Control', 'public, max-age=86400').send([
      'User-agent: *', 'Allow: /', 'Disallow: /api/', 'Disallow: /admin.html', 'Disallow: /me.html', 'Disallow: /auth/',
      '', `Sitemap: ${config.appUrl}/sitemap.xml`, '',
    ].join('\n'));
  });

  app.use(express.static(config.publicDir, { extensions: ['html'], maxAge: config.isProd ? '1h' : 0 }));

  // Until the first `npm run job:build` writes the full sitemap, serve the main pages.
  app.get('/sitemap.xml', async (_req, res) => {
    const pages = ['/', '/jobs.html', '/exam.html', '/news.html', '/stories.html', '/dashboard.html', '/pricing.html'];
    const news = await listNews({ limit: 100 }).catch(() => []);
    res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${[...pages, ...news.map((n) => n.url)].map((p) => `<url><loc>${config.appUrl}${p}</loc><changefreq>daily</changefreq></url>`).join('\n')}\n</urlset>`);
  });

  // Job pages: served from the pre-rendered file when present (static middleware above),
  // otherwise rendered on demand so new postings appear before the next build.
  app.get(/^\/jobs\/(\d+)-[^/]*\.html$/, async (req, res, next) => {
    try {
      const p = await getPublishedPosting(req.params[0]);
      if (!p) return next();
      if (req.path !== encodeURI(p.url) && decodeURIComponent(req.path) !== p.url) return res.redirect(301, p.url);
      res.type('html').send(renderJobPage(p));
    } catch (e) { next(e); }
  });

  // News posts: server-rendered so search engines and link previews see the article.
  app.get(/^\/news\/([a-z0-9-]{1,120})$/, async (req, res, next) => {
    try {
      const p = await getNews(req.params[0]);
      if (!p) return next();
      res.set('Cache-Control', 'public, max-age=300').type('html').send(renderNewsPage(p));
    } catch (e) { next(e); }
  });

  app.use((_req, res) => res.status(404).sendFile(path.join(config.publicDir, '404.html')));
  return app;
}
