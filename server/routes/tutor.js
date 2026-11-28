import { Router } from 'express';
import { z } from 'zod';
import { db, now } from '../db.js';
import { ah, ok, HttpError } from '../middleware/http.js';
import { requireUser } from '../middleware/auth.js';
import { chatStream } from '../ai/minimax.js';
import { tutorSystemPrompt } from '../ai/prompts.js';
import { serializeQuestion } from '../services/questions.js';
import { weakAreas } from '../services/exams.js';
import { consumeQuota, refundQuota } from '../services/plans.js';
import { recordEvent } from '../services/gamification.js';
import { findRefs, refLabel, refsPrompt } from '../services/legal.js';
import { hasConsent } from '../services/consent.js';

const r = Router();
r.use(requireUser);
const HISTORY = 16; // messages of context sent to the model

async function ownConversation(id, userId) {
  const c = await db('tutor_conversations').where({ id: Number(id), user_id: userId }).first();
  if (!c) throw new HttpError(404, 'ไม่พบบทสนทนา');
  return c;
}

r.get('/conversations', ah(async (req, res) => {
  ok(res, await db('tutor_conversations').where({ user_id: req.user.id }).orderBy('updated_at', 'desc').limit(30).select('id', 'title', 'question_id', 'updated_at'));
}));

r.post('/conversations', ah(async (req, res) => {
  const { question_id } = z.object({ question_id: z.coerce.number().int().positive().optional().nullable() }).parse(req.body || {});
  let title = 'คุยกับครูติว';
  if (question_id) {
    const q = await db('questions').where({ id: question_id, status: 'approved' }).first('stem');
    if (!q) throw new HttpError(404, 'ไม่พบข้อสอบ');
    title = `ข้อสอบ: ${q.stem.replace(/\s+/g, ' ').slice(0, 60)}`;
    const existing = await db('tutor_conversations').where({ user_id: req.user.id, question_id }).first('id');
    if (existing) return ok(res, { id: existing.id });
  }
  const [id] = await db('tutor_conversations').insert({ user_id: req.user.id, question_id: question_id || null, title, created_at: now(), updated_at: now() });
  ok(res, { id: typeof id === 'object' ? id.id : id }, 201);
}));

r.get('/conversations/:id', ah(async (req, res) => {
  const c = await ownConversation(req.params.id, req.user.id);
  const messages = await db('tutor_messages').where({ conversation_id: c.id }).orderBy('id').select('id', 'role', 'content', 'created_at');
  const question = c.question_id ? serializeQuestion(await db('questions').where({ id: c.question_id }).first()) : null;
  ok(res, { ...c, messages, question });
}));

r.delete('/conversations/:id', ah(async (req, res) => {
  const c = await ownConversation(req.params.id, req.user.id);
  await db('tutor_conversations').where({ id: c.id }).del();
  ok(res, true);
}));

/** Send a message; the reply streams back as Server-Sent Events. */
r.post('/conversations/:id/messages', ah(async (req, res) => {
  const { content } = z.object({ content: z.string().trim().min(1).max(1500) }).parse(req.body);
  const c = await ownConversation(req.params.id, req.user.id);
  await consumeQuota(req.user.id, 'tutor_message'); // throws 402 before we start streaming

  await db('tutor_messages').insert({ conversation_id: c.id, role: 'user', content, created_at: now() });
  const history = (await db('tutor_messages').where({ conversation_id: c.id }).orderBy('id', 'desc').limit(HISTORY).select('role', 'content')).reverse();
  const personal = await hasConsent(req.user.id, 'personalization');
  const [profile, weak, qrow] = await Promise.all([
    personal ? db('user_profiles').where({ user_id: req.user.id }).first() : null,
    personal ? weakAreas(req.user.id) : [],
    c.question_id ? db('questions').where({ id: c.question_id }).first() : null,
  ]);
  const refs = await findRefs(`${content}\n${qrow?.stem || ''}`);
  const system = tutorSystemPrompt({
    refs: refsPrompt(refs),
    name: req.user.display_name,
    goal: [profile?.goal_position, profile?.goal_agency].filter(Boolean).join(' · '),
    weakAreas: weak,
    question: qrow ? serializeQuestion(qrow, { withAnswer: true }) : null,
  });

  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  const send = (obj) => res.write(`data: ${JSON.stringify(obj)}\n\n`);
  const abort = new AbortController();
  res.on('close', () => abort.abort());
  if (refs.length) send({ refs: refs.map((r) => ({ label: refLabel(r), title: r.title, url: r.source_url })) });
  try {
    const full = await chatStream({ purpose: 'tutor', messages: [{ role: 'system', content: system }, ...history], maxTokens: 1500, onDelta: (t) => send({ delta: t }), signal: abort.signal });
    await db('tutor_messages').insert({ conversation_id: c.id, role: 'assistant', content: full || '…', created_at: now() });
    const title = c.title === 'คุยกับครูติว' && history.length <= 1 ? content.replace(/\s+/g, ' ').slice(0, 60) : c.title;
    await db('tutor_conversations').where({ id: c.id }).update({ updated_at: now(), title });
    const game = await recordEvent(req.user.id, 'tutor');
    send({ done: true, game });
  } catch (e) {
    await refundQuota(req.user.id, 'tutor_message');
    send({ error: e.message || 'เกิดข้อผิดพลาด' });
  }
  res.end();
}));

export default r;
