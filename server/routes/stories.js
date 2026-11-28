import { Router } from 'express';
import express from 'express';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import { db, now } from '../db.js';
import { ah, ok, HttpError } from '../middleware/http.js';
import { requireUser } from '../middleware/auth.js';
import { FEATURES, moderate, moderateStory, serializeStory } from '../services/stories.js';
import { deleteImage, saveImage } from '../services/media.js';
import { withQuota } from '../services/plans.js';
import { notify } from '../services/notify.js';
import { generateStudyPlan } from '../services/readiness.js';
import { chat } from '../ai/minimax.js';
import { needsVerifiedEmail } from '../services/accounts.js';
import { hasConsent } from '../services/consent.js';

async function requireVerified(userId) {
  const u = await db('users').where({ id: userId }).first('email_verified_at');
  if (needsVerifiedEmail(u)) throw new HttpError(403, 'กรุณายืนยันอีเมลก่อน (ดูลิงก์ในอีเมลของคุณ หรือกดส่งใหม่ที่หน้า "ของฉัน")', 'email_unverified');
}
import { polishStoryMessages } from '../ai/prompts.js';

const r = Router();
const writeLimiter = rateLimit({ windowMs: 60 * 60000, limit: 30, keyGenerator: (req) => `u${req.user?.id}`, standardHeaders: 'draft-8', legacyHeaders: false,
  message: { ok: false, error: { code: 'rate_limited', message: 'โพสต์บ่อยเกินไป กรุณารอสักครู่' } } });

const withAuthor = () => db('stories as s').join('users as u', 'u.id', 's.user_id').select('s.*', 'u.display_name');
async function imagesFor(ids) {
  if (!ids.length) return new Map();
  const rows = await db('story_images').whereIn('story_id', ids).orderBy(['story_id', 'sort']);
  const map = new Map();
  for (const i of rows) { if (!map.has(i.story_id)) map.set(i.story_id, []); map.get(i.story_id).push(i); }
  return map;
}
async function cheeredSet(userId, ids) {
  if (!userId || !ids.length) return new Set();
  return new Set((await db('story_reactions').where({ user_id: userId }).whereIn('story_id', ids).select('story_id')).map((x) => x.story_id));
}

r.get('/meta', (_req, res) => ok(res, { features: FEATURES }));

r.get('/', ah(async (req, res) => {
  const f = z.object({
    q: z.string().trim().max(100).optional(), sort: z.enum(['new', 'cheers']).default('new'),
    verified: z.enum(['1']).optional(), page: z.coerce.number().int().min(1).max(200).default(1),
  }).parse(req.query);
  const q = withAuthor().where('s.status', 'published');
  if (f.q) { const like = `%${f.q.replace(/[%_]/g, '')}%`; q.where((w) => w.where('s.agency', 'like', like).orWhere('s.position', 'like', like).orWhere('s.title', 'like', like)); }
  if (f.verified) q.where('s.verified', 'verified');
  q.orderBy(f.sort === 'cheers' ? 's.cheers' : 's.published_at', 'desc').orderBy('s.id', 'desc').limit(12).offset((f.page - 1) * 12);
  const rows = await q;
  const ids = rows.map((s) => s.id);
  const [imgs, cheered] = await Promise.all([imagesFor(ids), cheeredSet(req.user?.id, ids)]);
  ok(res, { items: rows.map((s) => serializeStory(s, imgs.get(s.id) || [], { viewerId: req.user?.id, cheered: cheered.has(s.id) })), page: f.page, has_more: rows.length === 12 });
}));

r.get('/mine', requireUser, ah(async (req, res) => {
  const rows = await withAuthor().where('s.user_id', req.user.id).orderBy('s.id', 'desc');
  const imgs = await imagesFor(rows.map((s) => s.id));
  ok(res, rows.map((s) => serializeStory(s, imgs.get(s.id) || [], { viewerId: req.user.id })));
}));

r.get('/:id', ah(async (req, res) => {
  const s = await withAuthor().where('s.id', Number(req.params.id)).first();
  const canSee = s && (s.status === 'published' || s.user_id === req.user?.id || req.user?.role === 'admin');
  if (!canSee) throw new HttpError(404, 'ไม่พบเรื่องเล่า', 'not_found');
  const [imgs, cheered, comments] = await Promise.all([
    imagesFor([s.id]), cheeredSet(req.user?.id, [s.id]),
    db('comments as c').join('users as u', 'u.id', 'c.user_id').where('c.story_id', s.id)
      .where((w) => w.where('c.status', 'published').orWhere('c.user_id', req.user?.id ?? -1))
      .orderBy('c.id').select('c.id', 'c.body', 'c.status', 'c.user_id', 'c.created_at', 'u.display_name'),
  ]);
  ok(res, {
    ...serializeStory(s, imgs.get(s.id) || [], { viewerId: req.user?.id, cheered: cheered.has(s.id) }),
    comments: comments.map((c) => ({ id: c.id, body: c.body, author: c.display_name, created_at: c.created_at, pending: c.status !== 'published', is_mine: c.user_id === req.user?.id })),
  });
}));

const StoryInput = z.object({
  agency: z.string().trim().min(2).max(191),
  position: z.string().trim().min(2).max(191),
  exam_year: z.coerce.number().int().min(2540).max(2600).optional().nullable(),
  prep_months: z.coerce.number().int().min(0).max(120).optional().nullable(),
  title: z.string().trim().min(5).max(191),
  body: z.string().trim().min(50, 'เล่าอย่างน้อย 50 ตัวอักษรนะ').max(8000),
  tips: z.array(z.string().trim().min(1).max(300)).max(10).default([]),
  features_used: z.array(z.enum(Object.keys(FEATURES))).max(10).default([]),
});

// Images arrive as browser-resized JPEG data URLs, so this route takes a bigger body.
r.post('/', express.json({ limit: '12mb' }), requireUser, writeLimiter, ah(async (req, res) => {
  await requireVerified(req.user.id);
  const data = StoryInput.parse(req.body);
  const { images, proof } = z.object({
    images: z.array(z.string()).max(4).default([]),
    proof: z.string().optional().nullable(),
    consent: z.literal(true, { message: 'ต้องยืนยันว่ามีสิทธิ์เผยแพร่รูปและเนื้อหา' }),
  }).parse(req.body);
  const saved = [];
  let proofFile = null;
  try {
    for (const img of images) saved.push(await saveImage(img, 'stories'));
    if (proof) proofFile = (await saveImage(proof, 'proofs')).file;
  } catch (e) {
    for (const s of saved) await deleteImage('stories', s.file);
    throw e;
  }
  const [id] = await db('stories').insert({
    user_id: req.user.id, ...data, tips: JSON.stringify(data.tips), features_used: JSON.stringify(data.features_used),
    status: 'pending', verified: proofFile ? 'pending' : 'none', proof_file: proofFile, created_at: now(), updated_at: now(),
  });
  const storyId = typeof id === 'object' ? id.id : id;
  if (saved.length) await db('story_images').insert(saved.map((s, i) => ({ story_id: storyId, file: s.file, width: s.width, height: s.height, sort: i })));
  const m = await moderateStory(storyId);
  ok(res, { id: storyId, status: m.status, reason: m.status === 'published' ? null : m.reason }, 201);
}));

r.put('/:id', requireUser, writeLimiter, ah(async (req, res) => {
  const s = await db('stories').where({ id: Number(req.params.id), user_id: req.user.id }).first();
  if (!s) throw new HttpError(404, 'ไม่พบเรื่องเล่า');
  if (s.status === 'hidden') throw new HttpError(403, 'เรื่องนี้ถูกซ่อนโดยผู้ดูแล');
  const data = StoryInput.parse(req.body);
  await db('stories').where({ id: s.id }).update({ ...data, tips: JSON.stringify(data.tips), features_used: JSON.stringify(data.features_used), updated_at: now() });
  const m = await moderateStory(s.id);
  ok(res, { id: s.id, status: m.status, reason: m.status === 'published' ? null : m.reason });
}));

r.delete('/:id', requireUser, ah(async (req, res) => {
  const s = await db('stories').where({ id: Number(req.params.id) }).first();
  if (!s || (s.user_id !== req.user.id && req.user.role !== 'admin')) throw new HttpError(404, 'ไม่พบเรื่องเล่า');
  const imgs = await db('story_images').where({ story_id: s.id });
  await db('stories').where({ id: s.id }).del();
  for (const i of imgs) await deleteImage('stories', i.file);
  await deleteImage('proofs', s.proof_file);
  ok(res, true);
}));

r.post('/:id/cheer', requireUser, ah(async (req, res) => {
  const id = Number(req.params.id);
  const s = await db('stories').where({ id, status: 'published' }).first('id');
  if (!s) throw new HttpError(404, 'ไม่พบเรื่องเล่า');
  const existing = await db('story_reactions').where({ story_id: id, user_id: req.user.id }).first();
  if (existing) await db('story_reactions').where({ story_id: id, user_id: req.user.id }).del();
  else await db('story_reactions').insert({ story_id: id, user_id: req.user.id });
  const [{ n }] = await db('story_reactions').where({ story_id: id }).count({ n: 'user_id' });
  await db('stories').where({ id }).update({ cheers: Number(n) });
  ok(res, { cheered: !existing, cheers: Number(n) });
}));

r.post('/:id/comments', requireUser, writeLimiter, ah(async (req, res) => {
  const { body } = z.object({ body: z.string().trim().min(1).max(1000) }).parse(req.body);
  await requireVerified(req.user.id);
  const s = await db('stories').where({ id: Number(req.params.id), status: 'published' }).first();
  if (!s) throw new HttpError(404, 'ไม่พบเรื่องเล่า');
  const m = await moderate('comment', body, { allowAi: await hasConsent(req.user.id, 'ai_processing') });
  if (m.decision === 'reject') throw new HttpError(400, `คอมเมนต์นี้ไม่ผ่านแนวทางชุมชน: ${m.reason}`, 'moderation_rejected');
  const status = m.decision === 'approve' ? 'published' : 'pending';
  const [id] = await db('comments').insert({ story_id: s.id, user_id: req.user.id, body, status, created_at: now() });
  if (status === 'published' && s.user_id !== req.user.id) {
    await notify(s.user_id, { type: 'community', title: `💬 ${req.user.display_name} คอมเมนต์เรื่องเล่าของคุณ`, body: body.slice(0, 120), url: `/story.html?id=${s.id}#comments`, dedupe: `comment:${typeof id === 'object' ? id.id : id}` });
  }
  ok(res, { id: typeof id === 'object' ? id.id : id, status }, 201);
}));

r.delete('/comments/:cid', requireUser, ah(async (req, res) => {
  const c = await db('comments').where({ id: Number(req.params.cid) }).first();
  if (!c || (c.user_id !== req.user.id && req.user.role !== 'admin')) throw new HttpError(404, 'ไม่พบคอมเมนต์');
  await db('comments').where({ id: c.id }).del();
  ok(res, true);
}));

/** Reports: three distinct reports send a story back to the moderation queue automatically. */
r.post('/reports', requireUser, writeLimiter, ah(async (req, res) => {
  const body = z.object({ target_type: z.enum(['story', 'comment']), target_id: z.coerce.number().int().positive(), reason: z.string().trim().min(3).max(500) }).parse(req.body);
  await db('reports').insert({ user_id: req.user.id, ...body, created_at: now() }).onConflict(['user_id', 'target_type', 'target_id']).ignore();
  const [{ n }] = await db('reports').where({ target_type: body.target_type, target_id: body.target_id }).whereNull('resolved_at').count({ n: 'id' });
  if (Number(n) >= 3) {
    if (body.target_type === 'story') await db('stories').where({ id: body.target_id, status: 'published' }).update({ status: 'pending', moderation_note: 'ถูกรายงานหลายครั้ง รอผู้ดูแลตรวจ' });
    else await db('comments').where({ id: body.target_id }).update({ status: 'pending' });
  }
  ok(res, true, 201);
}));

r.post('/polish', requireUser, ah(async (req, res) => {
  const { text } = z.object({ text: z.string().trim().min(30).max(8000) }).parse(req.body);
  const out = await withQuota(req.user.id, 'story_polish', async () => (await chat({ purpose: 'story_polish', messages: polishStoryMessages({ text }), maxTokens: 4000 })).content);
  ok(res, { text: out });
}));

/** "Follow this path": a study plan that borrows the author's techniques. */
r.post('/:id/follow', requireUser, ah(async (req, res) => {
  const s = await db('stories').where({ id: Number(req.params.id), status: 'published' }).first();
  if (!s) throw new HttpError(404, 'ไม่พบเรื่องเล่า');
  const tips = JSON.parse(s.tips || '[]');
  const inspiration = `สอบติด ${s.position} ${s.agency}${s.prep_months ? ` เตรียมตัว ${s.prep_months} เดือน` : ''}\nเทคนิค: ${tips.join(' / ') || '-'}\nเรื่องย่อ: ${s.body.slice(0, 1200)}`;
  ok(res, await withQuota(req.user.id, 'study_plan', () => generateStudyPlan(req.user, { inspiration })), 201);
}));

export default r;
