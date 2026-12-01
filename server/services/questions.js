import { z } from 'zod';
import { db, now } from '../db.js';
import { chatJson } from '../ai/minimax.js';
import { generateQuestionsMessages, verifyQuestionMessages } from '../ai/prompts.js';
import { parseJson, sha256 } from '../lib/util.js';
import { findRefs, refsPrompt } from './legal.js';

export const questionHash = (stem, choices) =>
  sha256(`${String(stem).replace(/\s+/g, ' ').trim()}|${choices.map((c) => String(c).trim()).join('|')}`);

export const QuestionInput = z.object({
  stem: z.string().trim().min(3).max(3000),
  choices: z.array(z.string().trim().min(1).max(500)).length(4)
    .refine((c) => new Set(c.map((x) => x.toLowerCase())).size === 4, 'ตัวเลือกต้องไม่ซ้ำกัน'),
  answer_index: z.coerce.number().int().min(0).max(3),
  explanation: z.string().trim().max(3000).optional().nullable(),
  difficulty: z.coerce.number().int().min(1).max(3).default(2),
});

export function serializeQuestion(row, { withAnswer = false } = {}) {
  const q = {
    id: row.id, category_id: row.category_id, difficulty: row.difficulty, stem: row.stem,
    choices: parseJson(row.choices, []),
  };
  if (withAnswer) Object.assign(q, { answer_index: row.answer_index, explanation: row.explanation });
  return q;
}

/** Ask a fresh AI call to solve the question without the key; compare. */
export async function verifyQuestion({ stem, choices, answer_index }) {
  const r = await chatJson({
    purpose: 'verify_question',
    messages: verifyQuestionMessages({ stem, choices }),
    schema: z.object({
      answer_index: z.coerce.number().int().min(0).max(3),
      confidence: z.coerce.number().min(0).max(1).catch(0.5),
      issues: z.array(z.string()).default([]),
    }),
    maxTokens: 2500,
    effort: 'medium',
  });
  const match = r.answer_index === answer_index && r.issues.length === 0;
  const note = match
    ? `AI แก้ได้ตรงเฉลย (มั่นใจ ${Math.round(r.confidence * 100)}%)`
    : r.answer_index !== answer_index
      ? `AI ตอบข้อ ${'กขคง'[r.answer_index]} ไม่ตรงกับเฉลย ${'กขคง'[answer_index]}${r.issues.length ? ` · ${r.issues.join('; ')}` : ''}`
      : `ข้อสังเกต: ${r.issues.join('; ')}`;
  return { match, note: note.slice(0, 500) };
}

/** Generate N questions for a category, verify each, store as needs_review. */
export async function generateQuestions({ categoryId, difficulty = 2, count = 5, userId = null }) {
  const category = await db('exam_categories').where({ id: categoryId }).first();
  if (!category) throw Object.assign(new Error('ไม่พบหมวดข้อสอบ'), { status: 404 });
  const avoid = (await db('questions').where({ category_id: categoryId }).orderBy('id', 'desc').limit(15).select('stem')).map((r) => r.stem);

  const refs = category.subject === 'civil' ? await findRefs(`${category.name_th} ${category.description || ''}`, 6) : [];
  const { questions } = await chatJson({
    purpose: 'generate_questions',
    messages: generateQuestionsMessages({ category, subject: category.subject, difficulty, count, avoid, refs: refsPrompt(refs) }),
    schema: z.object({ questions: z.array(z.any()).min(1).max(15) }),
    maxTokens: 6000,
    effort: 'medium',
  });

  const results = { created: 0, duplicates: 0, invalid: 0, verified: 0, ids: [] };
  for (const raw of questions.slice(0, count)) {
    const parsed = QuestionInput.safeParse({ ...raw, difficulty });
    if (!parsed.success) { results.invalid++; continue; }
    const q = parsed.data;
    const content_hash = questionHash(q.stem, q.choices);
    if (await db('questions').where({ content_hash }).first('id')) { results.duplicates++; continue; }
    let ai_verified = null;
    let verify_note = null;
    try {
      const v = await verifyQuestion(q);
      ai_verified = v.match;
      verify_note = v.note;
      if (v.match) results.verified++;
    } catch (e) { verify_note = `ตรวจด้วย AI ไม่สำเร็จ: ${e.message}`.slice(0, 500); }
    const [id] = await db('questions').insert({
      category_id: categoryId, difficulty: q.difficulty, stem: q.stem, choices: JSON.stringify(q.choices),
      answer_index: q.answer_index, explanation: q.explanation || null, source_type: 'ai_generated',
      source_note: 'สร้างโดย MiniMax', status: 'needs_review', ai_verified, verify_note, content_hash, created_by: userId,
    });
    results.created++;
    results.ids.push(typeof id === 'object' ? id.id : id);
  }
  return results;
}

export async function insertManualQuestion(input, { categoryId, sourceType, sourceNote, license, userId, status = 'needs_review', examYear = null, examRound = null, examOrder = null }) {
  const q = QuestionInput.parse(input);
  const content_hash = questionHash(q.stem, q.choices);
  if (await db('questions').where({ content_hash }).first('id')) return { duplicate: true };
  const [id] = await db('questions').insert({
    category_id: categoryId, difficulty: q.difficulty, stem: q.stem, choices: JSON.stringify(q.choices),
    answer_index: q.answer_index, explanation: q.explanation || null, source_type: sourceType,
    source_note: sourceNote || null, license: license || null, status, content_hash, created_by: userId,
    exam_year: examYear || null, exam_round: examRound || null, exam_order: examOrder ?? null,
    ...(status === 'approved' ? { approved_at: now() } : {}),
  });
  return { id: typeof id === 'object' ? id.id : id };
}
