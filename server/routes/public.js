import { Router } from 'express';
import { db } from '../db.js';
import { ah, ok } from '../middleware/http.js';
import { JOB_TYPES } from '../services/postings.js';
import { EDUCATION_LEVELS, KOR_STATUS } from '../services/eligibility.js';
import { dashboardStats } from '../services/stats.js';
import { aiEnabled } from '../ai/minimax.js';
import { lineLoginEnabled } from '../services/accounts.js';
import { mailEnabled } from '../services/mailer.js';

const r = Router();
let metaCache = null;

r.get('/meta', ah(async (_req, res) => {
  metaCache ||= {
    provinces: (await db('provinces').select('code', 'name_th', 'region', 'lat', 'lng'))
      .sort((a, b) => a.name_th.localeCompare(b.name_th, 'th')),
    job_types: JOB_TYPES,
    education_levels: Object.fromEntries(Object.entries(EDUCATION_LEVELS).map(([k, v]) => [k, v.label])),
    kor_status: KOR_STATUS,
  };
  ok(res, { ...metaCache, ai_enabled: aiEnabled(), line_login: lineLoginEnabled(), mail_enabled: mailEnabled() });
}));

/** Live dashboard (the cron also writes /data/dashboard.json for fast static loads). */
r.get('/dashboard', ah(async (_req, res) => ok(res, await dashboardStats())));

export default r;
