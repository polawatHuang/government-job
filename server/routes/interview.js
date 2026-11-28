import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db.js';
import { ah, ok, HttpError } from '../middleware/http.js';
import { requireUser } from '../middleware/auth.js';
import { withQuota } from '../services/plans.js';
import { answerInterview, finishInterview, interviewView, loadInterview, startInterview } from '../services/interview.js';
import { assertConsent } from '../services/consent.js';

const r = Router();
r.use(requireUser);

r.get('/sessions', ah(async (req, res) => {
  ok(res, await db('interview_sessions').where({ user_id: req.user.id }).orderBy('id', 'desc').limit(20)
    .select('id', 'position', 'agency', 'mode', 'status', 'overall_score', 'created_at'));
}));

r.post('/sessions', ah(async (req, res) => {
  const body = z.object({
    posting_id: z.coerce.number().int().positive().optional().nullable(),
    position: z.string().trim().max(191).optional(),
    agency: z.string().trim().max(191).optional(),
    mode: z.enum(['coach', 'real']).default('coach'),
  }).parse(req.body);
  const posting = body.posting_id ? await db('job_postings').where({ id: body.posting_id, status: 'published' }).first() : null;
  if (body.posting_id && !posting) throw new HttpError(404, 'ไม่พบประกาศ');
  const id = await withQuota(req.user.id, 'interview', () => startInterview({ userId: req.user.id, posting, position: body.position, agency: body.agency, mode: body.mode }));
  ok(res, interviewView(await loadInterview(id, req.user.id)), 201);
}));

r.get('/sessions/:id', ah(async (req, res) => ok(res, interviewView(await loadInterview(req.params.id, req.user.id)))));

r.post('/sessions/:id/answer', ah(async (req, res) => {
  const { idx, answer } = z.object({ idx: z.number().int().min(1).max(10), answer: z.string().trim().min(1).max(4000) }).parse(req.body);
  // Each answer goes to the AI for scoring; the session quota was spent when it started.
  await assertConsent(req.user.id, 'ai_processing');
  const s = await loadInterview(req.params.id, req.user.id);
  await answerInterview(s, idx, answer);
  ok(res, interviewView(await loadInterview(s.id, req.user.id)));
}));

r.post('/sessions/:id/finish', ah(async (req, res) => {
  await assertConsent(req.user.id, 'ai_processing');
  const done = await finishInterview(await loadInterview(req.params.id, req.user.id));
  ok(res, { ...interviewView(done), badges: done.badges || [] });
}));

export default r;
