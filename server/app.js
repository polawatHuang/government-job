import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import { config } from './config.js';
import { loadUser } from './middleware/auth.js';
import { csrfGuard, errorHandler } from './middleware/http.js';
import authRoutes from './routes/auth.js';
import meRoutes from './routes/me.js';
import jobRoutes, { getPublishedPosting } from './routes/jobs.js';
import publicRoutes from './routes/public.js';
import adminRoutes from './routes/admin.js';
import examRoutes from './routes/exams.js';
import tutorRoutes from './routes/tutor.js';
import billingRoutes from './routes/billing.js';
import gameRoutes from './routes/game.js';
import notificationRoutes from './routes/notifications.js';
import { renderJobPage } from './views/job-page.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1); // behind the hosting's proxy (Passenger/LiteSpeed)
  app.disable('x-powered-by');

  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", 'https://cdnjs.cloudflare.com', 'https://unpkg.com'],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com', 'https://unpkg.com', 'https://cdnjs.cloudflare.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        imgSrc: ["'self'", 'data:', 'https://*.tile.openstreetmap.org', 'https://*.basemaps.cartocdn.com'],
        connectSrc: ["'self'"],
        frameSrc: ["'self'"],
        upgradeInsecureRequests: config.isProd ? [] : null,
      },
    },
    crossOriginEmbedderPolicy: false,
  }));
  const smallJson = express.json({ limit: '200kb' });
  // Slip uploads carry an image and use their own larger parser (routes/billing.js).
  app.use((req, res, next) => (/^\/api\/billing\/payments\/\d+\/slip$/.test(req.path) ? next() : smallJson(req, res, next)));
  app.use(cookieParser());

  const api = express.Router();
  api.use(loadUser, csrfGuard);
  api.use('/auth', authRoutes);
  api.use('/me', meRoutes);
  api.use('/jobs', jobRoutes);
  api.use('/admin', adminRoutes);
  api.use('/exam', examRoutes);
  api.use('/tutor', tutorRoutes);
  api.use('/billing', billingRoutes);
  api.use('/game', gameRoutes);
  api.use('/notifications', notificationRoutes);
  api.use('/', publicRoutes);
  api.use((_req, res) => res.status(404).json({ ok: false, error: { code: 'not_found', message: 'ไม่พบ API นี้' } }));
  api.use(errorHandler);
  app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); }, api);

  app.use(express.static(config.publicDir, { extensions: ['html'], maxAge: config.isProd ? '1h' : 0 }));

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

  app.use((_req, res) => res.status(404).sendFile(path.join(config.publicDir, '404.html')));
  return app;
}
