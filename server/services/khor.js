// ภาค ข. practice sets generated from a real posting's exam subjects.
// One shared set per posting (generated once, reused by everyone); every question is solved
// independently by a second AI pass and only confirmed ones are served (status "ai_verified").
import { z } from 'zod';
import { db } from '../db.js';
import { chatJson } from '../ai/minimax.js';
import { khorQuestionsMessages } from '../ai/prompts.js';
import { parseJson } from '../lib/util.js';
import { QuestionInput, questionHash, verifyQuestion } from './questions.js';

export const KHOR_MAX = 30; // questions kept per posting
export const KHOR_BATCH = 10;
export const USABLE = ['approved', 'ai_verified'];

export async function khorCategory(posting, { create = false } = {}) {
  const slug = `khor-${posting.id}`;
  let cat = await db('exam_categories').where({ slug }).first();
  if (!cat && create) {
    await db('exam_categories').insert({ slug, subject: 'khor', posting_id: posting.id, name_th: `ภาค ข. ${posting.position || posting.title}`.slice(0, 120), description: (posting.agency || '').slice(0, 500), icon: '📘', sort: 1000 }).onConflict('slug').ignore();
    cat = await db('exam_categories').where({ slug }).first();
  }
  return cat || null;
}

export async function khorStatus(posting) {
  const cat = await khorCategory(posting);
  const usable = cat ? Number((await db('questions').where({ category_id: cat.id }).whereIn('status', USABLE).count({ n: 'id' }).first()).n) : 0;
  return { category_id: cat?.id ?? null, usable, can_generate: usable < KHOR_MAX, subjects: parseJson(posting.exam_subjects, []) };
}

/** Generate one batch for the posting; returns counts. Callers handle quota. */
export async function generateKhor(posting) {
  const cat = await khorCategory(posting, { create: true });
  const existing = await db('questions').where({ category_id: cat.id }).select('stem', 'status');
  if (existing.filter((q) => USABLE.includes(q.status)).length >= KHOR_MAX) return { created: 0, verified: 0, full: true };
  const raw = await db('job_posting_raw').where({ posting_id: posting.id }).first();
  const { questions } = await chatJson({
    purpose: 'khor_generate',
    messages: khorQuestionsMessages({
      posting, subjects: parseJson(posting.exam_subjects, []), count: KHOR_BATCH,
      excerpt: (raw?.text || [posting.summary, posting.qualifications, posting.selection_method].filter(Boolean).join('\n')).slice(0, 12_000),
      avoid: existing.map((q) => q.stem),
    }),
    schema: z.object({ questions: z.array(z.any()).min(1).max(15) }),
    maxTokens: 7000,
    effort: 'medium',
  });
  const out = { created: 0, verified: 0, rejected: 0, invalid: 0 };
  for (const q0 of questions.slice(0, KHOR_BATCH)) {
    const parsed = QuestionInput.safeParse({ ...q0, difficulty: 2 });
    if (!parsed.success) { out.invalid++; continue; }
    const q = parsed.data;
    const content_hash = questionHash(q.stem, q.choices);
    if (await db('questions').where({ content_hash }).first('id')) continue;
    let v = { match: false, note: '' };
    try { v = await verifyQuestion(q); } catch (e) { v.note = `ตรวจไม่สำเร็จ: ${e.message}`.slice(0, 500); }
    await db('questions').insert({
      category_id: cat.id, difficulty: 2, stem: q.stem, choices: JSON.stringify(q.choices), answer_index: q.answer_index,
      explanation: [q0.topic ? `หัวข้อ: ${String(q0.topic).slice(0, 80)}` : '', q.explanation || ''].filter(Boolean).join('\n'),
      source_type: 'ai_generated', source_note: `ภาค ข. จากประกาศ #${posting.id}`,
      status: v.match ? 'ai_verified' : 'needs_review', ai_verified: v.match, verify_note: v.note, content_hash,
    });
    out.created++;
    if (v.match) out.verified++; else out.rejected++;
  }
  return out;
}

/** Two user reports pull an AI-only question out of rotation for an admin to check. */
export async function reportQuestion(questionId, userId, reason) {
  const q = await db('questions').where({ id: questionId }).first('id', 'status', 'report_count', 'verify_note');
  if (!q) return null;
  const dup = await db('reports').where({ user_id: userId, target_type: 'question', target_id: questionId }).first('id');
  if (dup) return { already: true };
  await db('reports').insert({ user_id: userId, target_type: 'question', target_id: questionId, reason: reason.slice(0, 500) });
  const count = q.report_count + 1;
  const update = { report_count: count, verify_note: `${q.verify_note ? `${q.verify_note} · ` : ''}ผู้ใช้แจ้ง: ${reason}`.slice(0, 500) };
  if (count >= 2 && q.status === 'ai_verified') update.status = 'needs_review';
  await db('questions').where({ id: questionId }).update(update);
  return { count, pulled: update.status === 'needs_review' };
}
