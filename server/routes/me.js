import { Router } from 'express';
import { z } from 'zod';
import { db, now } from '../db.js';
import { ah, ok, HttpError } from '../middleware/http.js';
import { requireUser } from '../middleware/auth.js';
import { EDUCATION_LEVELS, KOR_STATUS, checkEligibility } from '../services/eligibility.js';
import { serializePosting } from '../services/postings.js';
import { SearchQuery } from '../services/search.js';
import { parseJson, todayBangkok } from '../lib/util.js';
import { recordEvent } from '../services/gamification.js';
import { deleteImage } from '../services/media.js';
import { CONSENT_VERSION, PURPOSES, getConsents, hasConsent, setConsents } from '../services/consent.js';

const r = Router();
r.use(requireUser);

const Profile = z.object({
  education_level: z.enum(Object.keys(EDUCATION_LEVELS)),
  major: z.string().trim().max(120).optional().nullable(),
  province_code: z.string().regex(/^\d{2}$/).optional().nullable(),
  kor_status: z.enum(Object.keys(KOR_STATUS)),
  goal_agency: z.string().trim().max(191).optional().nullable(),
  goal_position: z.string().trim().max(191).optional().nullable(),
  goal_exam_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable().or(z.literal('').transform(() => null)),
});

r.get('/profile', ah(async (req, res) => ok(res, (await db('user_profiles').where({ user_id: req.user.id }).first()) || null)));

r.put('/profile', ah(async (req, res) => {
  const data = Profile.parse(req.body);
  const row = { ...data, user_id: req.user.id, onboarded_at: now() };
  await db('user_profiles').insert(row).onConflict('user_id').merge();
  ok(res, row);
}));

/** Postings that match the user's profile: active, eligible-ish, nearest province first. */
r.get('/consents', ah(async (req, res) => ok(res, { version: CONSENT_VERSION, purposes: PURPOSES, granted: await getConsents(req.user.id) })));

r.put('/consents', ah(async (req, res) => {
  const changes = z.partialRecord(z.enum(Object.keys(PURPOSES)), z.boolean()).parse(req.body?.granted || {});
  await setConsents(req.user.id, changes, 'settings');
  ok(res, { granted: await getConsents(req.user.id) });
}));

r.get('/recommendations', ah(async (req, res) => {
  // Personalised matching uses profile data, so it needs that consent.
  if (!(await hasConsent(req.user.id, 'personalization'))) return ok(res, []);
  const profile = await db('user_profiles').where({ user_id: req.user.id }).first();
  if (!profile) return ok(res, []);
  const rows = await db('job_postings as j').leftJoin('provinces as p', 'p.code', 'j.province_code')
    .where('j.status', 'published').where((w) => w.where('j.apply_end', '>=', todayBangkok()).orWhereNull('j.apply_end'))
    .orderBy('j.apply_end').limit(200).select('j.*', 'p.name_th as province_name');
  const scored = rows.map((row) => {
    const p = serializePosting(row);
    const el = checkEligibility(p, profile);
    let score = { eligible: 3, maybe: 1, unknown: 0, not_eligible: -5 }[el.verdict];
    if (profile.province_code && row.province_code === profile.province_code) score += 2;
    const goal = `${profile.goal_agency || ''} ${profile.goal_position || ''}`.trim();
    if (goal && [row.agency, row.position, row.title].some((s) => s && goal.split(/\s+/).some((g) => g.length > 2 && s.includes(g)))) score += 3;
    return { ...p, eligibility: el.verdict, score };
  }).filter((p) => p.score > 0).sort((a, b) => b.score - a.score).slice(0, 12);
  ok(res, scored);
}));

r.get('/saved', ah(async (req, res) => {
  const rows = await db('saved_jobs as s').join('job_postings as j', 'j.id', 's.posting_id')
    .leftJoin('provinces as p', 'p.code', 'j.province_code')
    .where('s.user_id', req.user.id).orderBy('j.apply_end')
    .select('j.*', 'p.name_th as province_name', 's.checklist', 's.created_at as saved_at');
  ok(res, rows.map((r) => ({ ...serializePosting(r, { full: true }), checklist: parseJson(r.checklist, {}), saved_at: r.saved_at })));
}));

r.post('/saved/:id', ah(async (req, res) => {
  const id = Number(req.params.id);
  if (!(await db('job_postings').where({ id, status: 'published' }).first('id'))) throw new HttpError(404, 'ไม่พบประกาศ');
  const already = await db('saved_jobs').where({ user_id: req.user.id, posting_id: id }).first('posting_id');
  await db('saved_jobs').insert({ user_id: req.user.id, posting_id: id, checklist: '{}' }).onConflict(['user_id', 'posting_id']).ignore();
  const game = already ? null : await recordEvent(req.user.id, 'save_job', { posting_id: id });
  ok(res, { saved: true, game }, 201);
}));

r.delete('/saved/:id', ah(async (req, res) => {
  await db('saved_jobs').where({ user_id: req.user.id, posting_id: Number(req.params.id) }).del();
  ok(res, true);
}));

r.put('/saved/:id/checklist', ah(async (req, res) => {
  const checklist = z.record(z.string().regex(/^\d{1,2}$/), z.boolean()).parse(req.body?.checklist || {});
  const n = await db('saved_jobs').where({ user_id: req.user.id, posting_id: Number(req.params.id) }).update({ checklist: JSON.stringify(checklist) });
  if (!n) throw new HttpError(404, 'ยังไม่ได้บันทึกประกาศนี้');
  ok(res, checklist);
}));

r.get('/searches', ah(async (req, res) => {
  const rows = await db('saved_searches').where({ user_id: req.user.id }).orderBy('id', 'desc');
  ok(res, rows.map((r) => ({ ...r, query: parseJson(r.query, {}) })));
}));

r.post('/searches', ah(async (req, res) => {
  const body = z.object({ label: z.string().trim().min(1).max(191), query: z.record(z.string(), z.any()) }).parse(req.body);
  const query = SearchQuery.partial().parse(body.query);
  if ((await db('saved_searches').where({ user_id: req.user.id }).count({ n: 'id' }).first()).n >= 20) throw new HttpError(400, 'บันทึกการค้นหาได้สูงสุด 20 รายการ');
  const [id] = await db('saved_searches').insert({ user_id: req.user.id, label: body.label, query: JSON.stringify(query) });
  ok(res, { id: typeof id === 'object' ? id.id : id }, 201);
}));

r.delete('/searches/:id', ah(async (req, res) => {
  await db('saved_searches').where({ user_id: req.user.id, id: Number(req.params.id) }).del();
  ok(res, true);
}));

/** PDPA: export everything we hold about the user. */
r.get('/export', ah(async (req, res) => {
  const uid = req.user.id;
  const [user, profile, saved, searches, attempts, stats, conversations, subscriptions, payments] = await Promise.all([
    db('users').where({ id: uid }).first('id', 'email', 'display_name', 'role', 'created_at'),
    db('user_profiles').where({ user_id: uid }).first(),
    db('saved_jobs').where({ user_id: uid }),
    db('saved_searches').where({ user_id: uid }),
    db('exam_attempts').where({ user_id: uid }).select('id', 'mode', 'title', 'score', 'total', 'started_at', 'submitted_at'),
    db('user_question_stats').where({ user_id: uid }),
    db('tutor_conversations').where({ user_id: uid }),
    db('subscriptions').where({ user_id: uid }),
    db('payments').where({ user_id: uid }).select('id', 'plan', 'amount', 'status', 'trans_ref', 'paid_at', 'created_at'),
  ]);
  const [xp, badges, missions, plans, notifications] = await Promise.all([
    db('xp_ledger').where({ user_id: uid }), db('user_badges').where({ user_id: uid }), db('user_missions').where({ user_id: uid }),
    db('study_plans').where({ user_id: uid }), db('notifications').where({ user_id: uid }),
  ]);
  const [stories, storyComments] = await Promise.all([
    db('stories').where({ user_id: uid }).select('id', 'agency', 'position', 'exam_year', 'prep_months', 'title', 'body', 'tips', 'status', 'verified', 'created_at'),
    db('comments').where({ user_id: uid }).select('id', 'story_id', 'body', 'created_at'),
  ]);
  const messages = conversations.length ? await db('tutor_messages').whereIn('conversation_id', conversations.map((c) => c.id)) : [];
  const lineLink = await db('line_links').where({ user_id: uid }).first('line_user_id');
  const lineChat = lineLink ? await db('line_chat_messages').where({ line_user_id: lineLink.line_user_id }).orderBy('id').select('sender', 'role', 'kind', 'content', 'created_at') : [];
  res.setHeader('Content-Disposition', 'attachment; filename="my-data.json"');
  ok(res, { user, profile, saved_jobs: saved, saved_searches: searches, exam_attempts: attempts, question_stats: stats, tutor_conversations: conversations, tutor_messages: messages, subscriptions, payments, xp_ledger: xp, badges, missions, study_plans: plans, notifications, stories, comments: storyComments, consents: await db('user_consents').where({ user_id: uid }), line_chat: lineChat, interviews: await db('interview_sessions as s').leftJoin('interview_turns as t', 't.session_id', 's.id').where('s.user_id', uid).select('s.id', 's.position', 's.agency', 's.overall_score', 't.idx', 't.question', 't.answer') });
}));

/** PDPA: delete account and all personal data. */
r.delete('/account', ah(async (req, res) => {
  const uid = req.user.id;
  await db.transaction(async (trx) => {
    // Stories own image files on disk; remove them with the rows.
    const storyRows = await trx('stories').where({ user_id: uid }).select('id', 'proof_file');
    if (storyRows.length) {
      const imgs = await trx('story_images').whereIn('story_id', storyRows.map((x) => x.id)).select('file');
      for (const i of imgs) await deleteImage('stories', i.file);
      for (const x of storyRows) await deleteImage('proofs', x.proof_file);
      await trx('story_images').whereIn('story_id', storyRows.map((x) => x.id)).del();
      await trx('story_reactions').whereIn('story_id', storyRows.map((x) => x.id)).del();
      await trx('comments').whereIn('story_id', storyRows.map((x) => x.id)).del();
      await trx('stories').where({ user_id: uid }).del();
    }
    // LINE OA chat history of the linked LINE account (the LINE inbox).
    const lineLink = await trx('line_links').where({ user_id: uid }).first('line_user_id');
    if (lineLink) {
      await trx('line_chat_messages').where({ line_user_id: lineLink.line_user_id }).del();
      await trx('line_contacts').where({ line_user_id: lineLink.line_user_id }).del();
    }
    const ivIds = (await trx('interview_sessions').where({ user_id: uid }).select('id')).map((x) => x.id);
    if (ivIds.length) await trx('interview_turns').whereIn('session_id', ivIds).del();
    await trx('interview_sessions').where({ user_id: uid }).del();
    const convIds = (await trx('tutor_conversations').where({ user_id: uid }).select('id')).map((c) => c.id);
    if (convIds.length) await trx('tutor_messages').whereIn('conversation_id', convIds).del();
    const attemptIds = (await trx('exam_attempts').where({ user_id: uid }).select('id')).map((a) => a.id);
    if (attemptIds.length) await trx('attempt_answers').whereIn('attempt_id', attemptIds).del();
    for (const t of ['saved_jobs', 'saved_searches', 'user_profiles', 'sessions', 'exam_attempts', 'user_question_stats',
      'tutor_conversations', 'usage_counters', 'subscriptions', 'payments', 'xp_ledger', 'user_streaks', 'user_missions',
      'user_badges', 'study_plans', 'notifications', 'notification_prefs', 'push_subscriptions', 'story_reactions', 'comments',
      'reports', 'line_links', 'line_link_codes', 'user_consents', 'auth_tokens', 'oauth_accounts']) await trx(t).where({ user_id: uid }).del();
    await trx('users').where({ id: uid }).del();
    await trx('audit_log').insert({ action: 'account_deleted', target: `user:${uid}` });
  });
  res.clearCookie('sid', { path: '/' });
  ok(res, true);
}));

export default r;
