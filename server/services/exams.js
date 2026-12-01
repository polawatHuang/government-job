// Exam engine: build attempts, shuffle choices per user, grade, spaced repetition.
import { randomInt } from 'node:crypto';
import { db, now } from '../db.js';
import { parseJson } from '../lib/util.js';
import { serializeQuestion } from './questions.js';
import { recordEvent } from './gamification.js';

export const PASS_PERCENT = 60;

/**
 * Short mock exam blueprint (share of questions per subject).
 * Proportions follow the ภาค ก. subjects; check the latest OCSC announcement for the official format.
 */
export const MOCK_BLUEPRINT = { total: 50, minutes: 60, shares: { analytic: 0.5, english: 0.25, civil: 0.25 } };
export const LEITNER_DAYS = [1, 3, 7, 16, 35];
/** Full ภาค ก. paper (current format): 100 questions in 3 hours. Used to time a year's paper. */
export const FULL_PAPER = { total: 100, minutes: 180 };

/** Exam years/rounds that have approved questions tagged with them, newest first. */
export async function yearSets() {
  const rows = await db('questions as q').join('exam_categories as c', 'c.id', 'q.category_id')
    .where('q.status', 'approved').whereNotNull('q.exam_year')
    .select('q.exam_year', 'q.exam_round', 'c.subject')
    .count({ n: 'q.id' })
    .select(db.raw("SUM(CASE WHEN q.source_type = 'public' THEN 1 ELSE 0 END) as licensed"))
    .groupBy('q.exam_year', 'q.exam_round', 'c.subject');
  const sets = new Map();
  for (const r of rows) {
    const key = `${r.exam_year}|${r.exam_round || ''}`;
    if (!sets.has(key)) sets.set(key, { year: Number(r.exam_year), round: r.exam_round || null, total: 0, licensed: 0, by_subject: {} });
    const s = sets.get(key);
    s.total += Number(r.n);
    s.licensed += Number(r.licensed || 0);
    s.by_subject[r.subject] = Number(r.n);
  }
  return [...sets.values()]
    // A set made only of our own questions is "แนวข้อสอบ"; licensed real papers keep "ข้อสอบ".
    .map(({ licensed, ...s }) => ({ ...s, original: licensed === 0, title: yearTitle(s.year, s.round, { original: licensed === 0 }), minutes: Math.max(10, Math.round((FULL_PAPER.minutes * s.total) / FULL_PAPER.total)) }))
    .sort((a, b) => b.year - a.year || String(a.round || '').localeCompare(String(b.round || ''), 'th'));
}
export const yearTitle = (year, round, { original = false } = {}) => `${original ? 'แนวข้อสอบ' : 'ข้อสอบ'} ก.พ. ปี ${year}${round ? ` (${round})` : ''}`;

export function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Questions whose answers follow the exam's fixed order (e.g. "ข้อสรุปทั้งสองเป็นจริง…") must not be shuffled. */
export const keepsOrder = (choices) => choices.length === 4 && choices.every((c) => String(c).startsWith('ข้อสรุป'));

/** Map an index the user saw back to the original choice index. */
export const toOriginalIndex = (order, shownIndex) => order[shownIndex];

const toSqlTime = (d) => d.toISOString().slice(0, 19).replace('T', ' ');

async function pickQuestions({ categoryId, subject, count, excludeIds = [], statuses = ['approved'] }) {
  const q = db('questions as q').join('exam_categories as c', 'c.id', 'q.category_id')
    .whereIn('q.status', statuses).select('q.id');
  if (categoryId) q.where('q.category_id', categoryId);
  else q.whereNot('c.subject', 'khor'); // posting-specific ภาค ข. sets stay out of the general pool
  if (subject) q.where('c.subject', subject);
  if (excludeIds.length) q.whereNotIn('q.id', excludeIds);
  // Random sample in JS keeps it portable across MySQL/SQLite; the bank stays in the low thousands.
  const ids = (await q).map((r) => r.id);
  return shuffle(ids).slice(0, count);
}

/** Questions the user has seen least recently / never, for practice mode. */
async function pickPractice({ userId, categoryId, count }) {
  const seen = await db('user_question_stats').where({ user_id: userId }).select('question_id', 'last_seen_at');
  const seenMap = new Map(seen.map((s) => [s.question_id, s.last_seen_at]));
  const all = await pickQuestions({ categoryId, count: 10_000 });
  const fresh = all.filter((id) => !seenMap.has(id));
  const old = all.filter((id) => seenMap.has(id)).sort((a, b) => String(seenMap.get(a)).localeCompare(String(seenMap.get(b))));
  return [...fresh, ...old].slice(0, count);
}

export async function dueReviewIds(userId, limit = 20) {
  return (await db('user_question_stats as s').join('questions as q', 'q.id', 's.question_id')
    .where('s.user_id', userId).where('q.status', 'approved').where('s.next_review_at', '<=', now())
    .orderBy('s.next_review_at').limit(limit).select('s.question_id')).map((r) => r.question_id);
}

export async function createAttempt({ userId, mode, categoryId = null, count = 10, year = null, round = null }) {
  let ids = [];
  let title = 'ฝึกทำข้อสอบ';
  let timeLimit = null;
  let category = null;
  if (categoryId) {
    category = await db('exam_categories').where({ id: categoryId }).first();
    if (!category) throw Object.assign(new Error('ไม่พบหมวดข้อสอบ'), { status: 404 });
  }

  if (mode === 'practice') {
    ids = await pickPractice({ userId, categoryId, count });
    title = category ? `ฝึก: ${category.name_th}` : 'ฝึกทีละข้อ (คละหมวด)';
  } else if (mode === 'category') {
    ids = await pickQuestions({ categoryId, count });
    title = `แบบทดสอบ: ${category?.name_th || 'คละหมวด'}`;
    timeLimit = ids.length * 72; // ~1.2 min per question
  } else if (mode === 'mock') {
    const { total, minutes, shares } = MOCK_BLUEPRINT;
    for (const [subject, share] of Object.entries(shares)) {
      ids.push(...(await pickQuestions({ subject, count: Math.round(total * share), excludeIds: ids })));
    }
    title = 'ข้อสอบเสมือนจริง (ฉบับย่อ)';
    timeLimit = Math.round((minutes * 60 * ids.length) / total); // scale time if the bank is still small
  } else if (mode === 'khor') {
    ids = await pickQuestions({ categoryId, count, statuses: ['approved', 'ai_verified'] });
    title = category?.name_th || 'ภาค ข.';
  } else if (mode === 'year') {
    // One year's paper, in the paper's own order (analytic → English → civil when no order is stored).
    const q = db('questions as q').join('exam_categories as c', 'c.id', 'q.category_id')
      .where('q.status', 'approved').where('q.exam_year', year).select('q.id', 'q.source_type');
    if (round) q.where('q.exam_round', round); else q.whereNull('q.exam_round');
    const rows = await q.orderByRaw("CASE c.subject WHEN 'analytic' THEN 0 WHEN 'english' THEN 1 ELSE 2 END")
      .orderByRaw('CASE WHEN q.exam_order IS NULL THEN 1 ELSE 0 END').orderBy('q.exam_order').orderBy('q.id');
    ids = rows.map((r) => r.id).slice(0, 200);
    title = yearTitle(year, round, { original: rows.every((r) => r.source_type !== 'public') });
    timeLimit = Math.max(600, Math.round((FULL_PAPER.minutes * 60 * ids.length) / FULL_PAPER.total));
  } else if (mode === 'review') {
    ids = await dueReviewIds(userId, count);
    title = 'ทบทวนข้อที่เคยผิด';
  }
  if (!ids.length) throw Object.assign(new Error(mode === 'review' ? 'ยังไม่มีข้อที่ต้องทบทวนวันนี้ เก่งมาก!' : mode === 'year' ? 'ยังไม่มีข้อสอบของปีนี้ในระบบ' : 'ยังไม่มีข้อสอบในหมวดนี้'), { status: 404, code: 'no_questions' });

  // Condition questions ("ข้อสรุป…") keep the exam's fixed answer order; other questions get a per-user shuffle.
  const fixed = new Set((await db('questions').whereIn('id', ids).select('id', 'choices')).filter((q) => keepsOrder(parseJson(q.choices, []))).map((q) => q.id));
  const items = ids.map((qid) => ({ qid, order: fixed.has(qid) ? [0, 1, 2, 3] : shuffle([0, 1, 2, 3]) }));
  const started = new Date();
  const [id] = await db('exam_attempts').insert({
    user_id: userId, mode, category_id: categoryId, title, items: JSON.stringify(items),
    time_limit_sec: timeLimit, started_at: toSqlTime(started),
    deadline_at: timeLimit ? toSqlTime(new Date(started.getTime() + timeLimit * 1000)) : null,
  });
  return { id: typeof id === 'object' ? id.id : id };
}

export async function loadAttempt(id, userId) {
  const a = await db('exam_attempts').where({ id: Number(id), user_id: userId }).first();
  if (!a) throw Object.assign(new Error('ไม่พบชุดข้อสอบ'), { status: 404 });
  a.items = parseJson(a.items, []);
  return a;
}

const isExpired = (a, graceSec = 30) => a.deadline_at && Date.now() > Date.parse(`${a.deadline_at.replace(' ', 'T')}Z`) + graceSec * 1000;

/** Attempt as the client sees it: shuffled choices, no keys unless revealed. */
export async function attemptView(a) {
  const qids = a.items.map((i) => i.qid);
  const rows = await db('questions as q').join('exam_categories as c', 'c.id', 'q.category_id').whereIn('q.id', qids)
    .select('q.*', 'c.name_th as category_name', 'c.subject');
  const byId = new Map(rows.map((r) => [r.id, r]));
  const answers = new Map((await db('attempt_answers').where({ attempt_id: a.id })).map((r) => [r.question_id, r]));
  const done = Boolean(a.submitted_at);
  const questions = a.items.filter((i) => byId.has(i.qid)).map(({ qid, order }) => {
    const row = byId.get(qid);
    const q = serializeQuestion(row);
    const ans = answers.get(qid);
    const shownChoices = order.map((o) => q.choices[o]);
    const reveal = done || (['practice', 'review', 'khor'].includes(a.mode) && ans?.chosen_index != null);
    return {
      id: qid, category_name: row.category_name, subject: row.subject, difficulty: row.difficulty, stem: q.stem, choices: shownChoices,
      ai_made: row.source_type === 'ai_generated',
      source: row.exam_year && row.source_type === 'public' ? row.source_note : null, // attribution for licensed papers
      chosen: ans?.chosen_index != null ? order.indexOf(ans.chosen_index) : null,
      flagged: Boolean(ans?.flagged),
      ...(reveal ? { correct: order.indexOf(row.answer_index), is_correct: Boolean(ans?.is_correct), explanation: row.explanation } : {}),
    };
  });
  return {
    id: a.id, mode: a.mode, title: a.title, time_limit_sec: a.time_limit_sec, started_at: a.started_at,
    deadline_at: a.deadline_at ? `${String(a.deadline_at).replace(' ', 'T')}Z` : null,
    server_now: new Date().toISOString(), submitted_at: a.submitted_at, score: a.score, total: a.total,
    breakdown: parseJson(a.breakdown, null), pass_percent: PASS_PERCENT, questions,
  };
}

export async function updateStats(userId, questionId, correct) {
  const row = await db('user_question_stats').where({ user_id: userId, question_id: questionId }).first();
  const box = correct ? Math.min((row?.box ?? -1) + 1, LEITNER_DAYS.length - 1) : 0;
  const next = toSqlTime(new Date(Date.now() + LEITNER_DAYS[box] * 86400000));
  const data = {
    user_id: userId, question_id: questionId, box, last_seen_at: now(), next_review_at: next,
    correct_count: (row?.correct_count || 0) + (correct ? 1 : 0), wrong_count: (row?.wrong_count || 0) + (correct ? 0 : 1),
  };
  await db('user_question_stats').insert(data).onConflict(['user_id', 'question_id']).merge();
}

/** Save one answer. Practice/review: graded immediately and locked. Timed: editable until submit. */
export async function answerQuestion(a, { questionId, shownIndex, timeMs = null, flagged }) {
  if (a.submitted_at) throw Object.assign(new Error('ส่งคำตอบไปแล้ว'), { status: 409 });
  if (isExpired(a)) throw Object.assign(new Error('หมดเวลาแล้ว'), { status: 409, code: 'expired' });
  const item = a.items.find((i) => i.qid === Number(questionId));
  if (!item) throw Object.assign(new Error('ไม่มีข้อนี้ในชุดข้อสอบ'), { status: 400 });
  const instant = a.mode === 'practice' || a.mode === 'review' || a.mode === 'khor';
  const existing = await db('attempt_answers').where({ attempt_id: a.id, question_id: item.qid }).first();
  if (instant && existing?.chosen_index != null && shownIndex != null) throw Object.assign(new Error('ตอบข้อนี้ไปแล้ว'), { status: 409 });

  const q = await db('questions').where({ id: item.qid }).first();
  const chosen = shownIndex == null ? existing?.chosen_index ?? null : toOriginalIndex(item.order, shownIndex);
  const is_correct = chosen == null ? null : chosen === q.answer_index;
  await db('attempt_answers').insert({
    attempt_id: a.id, question_id: item.qid, chosen_index: chosen, is_correct,
    time_ms: timeMs == null ? existing?.time_ms ?? null : Math.min(Math.max(0, timeMs), 3_600_000),
    flagged: flagged ?? existing?.flagged ?? false, answered_at: now(),
  }).onConflict(['attempt_id', 'question_id']).merge();

  if (instant && shownIndex != null) {
    await updateStats(a.user_id, item.qid, is_correct);
    const game = await recordEvent(a.user_id, 'answer', { correct: is_correct, category_id: q.category_id, mode: a.mode, ref: `q:${item.qid}` });
    return { correct: item.order.indexOf(q.answer_index), is_correct, explanation: q.explanation, game };
  }
  return { saved: true };
}

/** Grade the attempt, compute per-subject/category breakdown, update spaced repetition. */
export async function submitAttempt(a) {
  if (a.submitted_at) return attemptView(a);
  const qids = a.items.map((i) => i.qid);
  const rows = await db('questions as q').join('exam_categories as c', 'c.id', 'q.category_id').whereIn('q.id', qids)
    .select('q.id', 'q.answer_index', 'c.subject', 'c.name_th', 'c.id as category_id');
  const answers = new Map((await db('attempt_answers').where({ attempt_id: a.id })).map((r) => [r.question_id, r]));
  const bySubject = {};
  const byCategory = {};
  let score = 0;
  for (const r of rows) {
    const ans = answers.get(r.id);
    const ok = ans?.chosen_index != null && ans.chosen_index === r.answer_index;
    if (ok) score++;
    for (const [bucket, key, label] of [[bySubject, r.subject, r.subject], [byCategory, r.category_id, r.name_th]]) {
      bucket[key] ||= { label, correct: 0, total: 0, time_ms: 0 };
      bucket[key].total++;
      if (ok) bucket[key].correct++;
      bucket[key].time_ms += ans?.time_ms || 0;
    }
    // Instant-feedback modes already updated stats when answered.
    const instantMode = ['practice', 'review', 'khor'].includes(a.mode);
    if (!instantMode && ans?.chosen_index != null) await updateStats(a.user_id, r.id, ok);
    if (!instantMode && ans?.chosen_index == null) {
      await db('attempt_answers').insert({ attempt_id: a.id, question_id: r.id, chosen_index: null, is_correct: false })
        .onConflict(['attempt_id', 'question_id']).merge();
    }
  }
  const breakdown = { subjects: bySubject, categories: Object.values(byCategory) };
  await db('exam_attempts').where({ id: a.id }).update({ submitted_at: now(), score, total: rows.length, breakdown: JSON.stringify(breakdown) });
  // Timed answers are editable until submit, so XP for them is granted here, once.
  const game = { xp: 0, completed: [], badges: [], streak: null };
  const merge = (g) => { game.xp += g.xp; game.completed.push(...g.completed); game.badges.push(...g.badges); game.streak = g.streak ?? game.streak; };
  if (!['practice', 'review', 'khor'].includes(a.mode)) {
    for (const r of rows) {
      const ans = answers.get(r.id);
      if (ans?.chosen_index != null) merge(await recordEvent(a.user_id, 'answer', { correct: ans.chosen_index === r.answer_index, category_id: r.category_id, mode: a.mode, ref: `q:${r.id}` }));
    }
  }
  merge(await recordEvent(a.user_id, 'submit', { mode: a.mode, score, total: rows.length }));
  return { ...(await attemptView(await loadAttempt(a.id, a.user_id))), game };
}

/** Per-category accuracy for the hub page and the tutor's context. */
export async function userCategoryStats(userId) {
  const rows = await db('user_question_stats as s').join('questions as q', 'q.id', 's.question_id')
    .join('exam_categories as c', 'c.id', 'q.category_id').where('s.user_id', userId)
    .select('c.id', 'c.name_th', 'c.subject').sum({ correct: 's.correct_count' }).sum({ wrong: 's.wrong_count' })
    .count({ seen: 's.question_id' }).groupBy('c.id', 'c.name_th', 'c.subject');
  return rows.map((r) => {
    const correct = Number(r.correct || 0);
    const wrong = Number(r.wrong || 0);
    return { category_id: r.id, name_th: r.name_th, subject: r.subject, seen: Number(r.seen), accuracy: correct + wrong ? Math.round((correct / (correct + wrong)) * 100) : null };
  });
}

export async function weakAreas(userId, limit = 3) {
  return (await userCategoryStats(userId)).filter((s) => s.accuracy != null && s.seen >= 3 && s.accuracy < 70)
    .sort((a, b) => a.accuracy - b.accuracy).slice(0, limit).map((s) => `${s.name_th} (${s.accuracy}%)`);
}
