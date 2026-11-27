import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db.js';
import { ah, ok } from '../middleware/http.js';
import { requireUser } from '../middleware/auth.js';
import { gameSummary, leaderboard, recordEvent } from '../services/gamification.js';
import { computeReadiness, generateStudyPlan, latestStudyPlan } from '../services/readiness.js';
import { withQuota } from '../services/plans.js';

const r = Router();
r.use(requireUser);

r.get('/summary', ah(async (req, res) => ok(res, await gameSummary(req.user.id))));

r.get('/leaderboard', ah(async (req, res) => {
  const scope = z.enum(['all', 'province', 'goal']).default('all').parse(req.query.scope);
  const me = await db('users').where({ id: req.user.id }).first('hide_from_leaderboard');
  ok(res, { ...(await leaderboard(req.user.id, scope)), hidden: Boolean(me?.hide_from_leaderboard) });
}));

r.put('/leaderboard/privacy', ah(async (req, res) => {
  const { hidden } = z.object({ hidden: z.boolean() }).parse(req.body);
  await db('users').where({ id: req.user.id }).update({ hide_from_leaderboard: hidden });
  ok(res, { hidden });
}));

/** Client-reported events that have no other server hook (reading a job page). */
r.post('/events', ah(async (req, res) => {
  const body = z.object({ type: z.literal('view_job'), posting_id: z.coerce.number().int().positive() }).parse(req.body);
  if (!(await db('job_postings').where({ id: body.posting_id, status: 'published' }).first('id'))) return ok(res, null);
  ok(res, await recordEvent(req.user.id, 'view_job', { posting_id: body.posting_id }));
}));

r.get('/readiness', ah(async (req, res) => ok(res, await computeReadiness(req.user.id))));

r.get('/study-plan', ah(async (req, res) => ok(res, await latestStudyPlan(req.user.id))));

r.post('/study-plan', ah(async (req, res) => {
  ok(res, await withQuota(req.user.id, 'study_plan', () => generateStudyPlan(req.user)), 201);
}));

export default r;
