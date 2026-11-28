// XP, levels, streaks, daily missions, badges and the weekly leaderboard.
// Missions are created lazily on the user's first visit of the (Bangkok) day, so no midnight cron is needed.
import { db, now } from '../db.js';
import { parseJson, todayBangkok } from '../lib/util.js';
import { hasConsent } from './consent.js';

export const XP = { answer_correct: 3, answer_wrong: 1 };

export const LEVELS = [
  [0, 'ผู้สมัครหน้าใหม่'], [100, 'ผู้เข้าสอบ'], [300, 'นักล่าภาค ก.'], [600, 'ข้าราชการฝึกหัด'], [1000, 'ระดับปฏิบัติการ'],
  [1600, 'ระดับชำนาญการ'], [2500, 'ชำนาญการพิเศษ'], [4000, 'ระดับเชี่ยวชาญ'], [6000, 'ระดับทรงคุณวุฒิ'],
];

export function levelFor(xp) {
  let i = 0;
  while (i + 1 < LEVELS.length && xp >= LEVELS[i + 1][0]) i++;
  const [floor, name] = LEVELS[i];
  const next = LEVELS[i + 1]?.[0] ?? null;
  return { level: i + 1, name, xp, floor, next, progress: next ? Math.round(((xp - floor) / (next - floor)) * 100) : 100 };
}

export const BADGES = {
  first_answer: { icon: '🌱', name: 'ก้าวแรก', desc: 'ตอบข้อสอบข้อแรก' },
  answers_100: { icon: '💯', name: 'ร้อยข้อแรก', desc: 'ตอบข้อสอบครบ 100 ข้อ' },
  answers_500: { icon: '🏋️', name: 'ขยันตัวจริง', desc: 'ตอบข้อสอบครบ 500 ข้อ' },
  streak_7: { icon: '🔥', name: 'ไฟลุก 7 วัน', desc: 'ฝึกต่อเนื่อง 7 วัน' },
  streak_30: { icon: '🌋', name: 'ไม่มีวันหยุด', desc: 'ฝึกต่อเนื่อง 30 วัน' },
  perfect_quiz: { icon: '🎯', name: 'แม่นเป๊ะ', desc: 'ได้เต็มในแบบทดสอบจับเวลา 10 ข้อขึ้นไป' },
  mock_pass: { icon: '🏆', name: 'ผ่านด่านบอส', desc: 'ผ่านข้อสอบเสมือนจริง 60% ขึ้นไป' },
  missions_10: { icon: '📅', name: 'นักล่าภารกิจ', desc: 'ทำภารกิจรายวันสำเร็จ 10 ภารกิจ' },
  tutor_fan: { icon: '🤖', name: 'ศิษย์ครูติว', desc: 'คุยกับครูติว AI ครบ 20 ข้อความ' },
  storyteller: { icon: '🌟', name: 'แรงบันดาลใจ', desc: 'แชร์เรื่องเล่าการสอบติดให้ชุมชน' },
  interview_first: { icon: '🎤', name: 'กล้าพูด', desc: 'ซ้อมสัมภาษณ์กับ AI ครบ 1 รอบ' },
  interview_star: { icon: '🌠', name: 'ดาวห้องสัมภาษณ์', desc: 'ซ้อมสัมภาษณ์ได้คะแนน 80 ขึ้นไป' },
};

// ---------- streaks ----------
function isoWeek(dateStr) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  const y = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return `${d.getUTCFullYear()}-W${Math.ceil(((d - y) / 86400000 + 1) / 7)}`;
}
const dayDiff = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

/** Pure streak transition (exported for tests). */
export function nextStreak(s, today) {
  const week = isoWeek(today);
  const st = { current: 0, longest: 0, last_active_day: null, freezes: 1, freeze_week: week, ...s };
  if (st.freeze_week !== week) { st.freezes = 1; st.freeze_week = week; }
  let usedFreeze = false;
  if (st.last_active_day === today) return { ...st, changed: false };
  const gap = st.last_active_day ? dayDiff(String(st.last_active_day).slice(0, 10), today) : null;
  if (gap === 1) st.current += 1;
  else if (gap === 2 && st.freezes > 0) { st.current += 1; st.freezes -= 1; usedFreeze = true; }
  else st.current = 1;
  st.longest = Math.max(st.longest, st.current);
  st.last_active_day = today;
  return { ...st, changed: true, usedFreeze };
}

async function touchStreak(userId, today) {
  const row = await db('user_streaks').where({ user_id: userId }).first();
  const s = nextStreak(row || {}, today);
  if (!s.changed) return s;
  const data = { user_id: userId, current: s.current, longest: s.longest, last_active_day: s.last_active_day, freezes: s.freezes, freeze_week: s.freeze_week };
  await db('user_streaks').insert(data).onConflict('user_id').merge();
  return s;
}

/** Streak as shown today: if the user missed more days than a freeze can cover, it reads 0. */
export async function getStreak(userId) {
  const s = await db('user_streaks').where({ user_id: userId }).first();
  if (!s) return { current: 0, longest: 0, active_today: false, freezes: 1 };
  const today = todayBangkok();
  const gap = s.last_active_day ? dayDiff(String(s.last_active_day).slice(0, 10), today) : 99;
  const freezes = s.freeze_week === isoWeek(today) ? s.freezes : 1;
  const alive = gap <= 1 || (gap === 2 && freezes > 0);
  return { current: alive ? s.current : 0, longest: s.longest, active_today: gap === 0, freezes, at_risk: alive && gap >= 1 };
}

// ---------- missions ----------
const MISSION_TEMPLATES = {
  answer: (n = 10) => ({ title: `ทำข้อสอบ ${n} ข้อ`, target: n, xp: 30 }),
  correct: (n = 7) => ({ title: `ตอบถูก ${n} ข้อ`, target: n, xp: 30 }),
  review: (n = 5) => ({ title: `ทบทวนข้อที่เคยผิด ${n} ข้อ`, target: n, xp: 35 }),
  weak_category: (n = 5, name = '') => ({ title: `ฝึกหมวด "${name}" ${n} ข้อ`, target: n, xp: 40 }),
  tutor: () => ({ title: 'ถามครูติว AI 1 คำถาม', target: 1, xp: 15 }),
  view_job: (n = 2) => ({ title: `อ่านประกาศรับสมัคร ${n} ประกาศ`, target: n, xp: 15 }),
  save_job: () => ({ title: 'บันทึกประกาศที่สนใจเข้าแผน', target: 1, xp: 15 }),
  boss: () => ({ title: '👹 บอสสุดสัปดาห์: ข้อสอบเสมือนจริงให้ได้ 60%+', target: 1, xp: 120 }),
};

async function weakestCategory(userId) {
  const rows = await db('user_question_stats as s').join('questions as q', 'q.id', 's.question_id')
    .join('exam_categories as c', 'c.id', 'q.category_id').where('s.user_id', userId)
    .select('c.id', 'c.name_th').sum({ ok: 's.correct_count' }).sum({ bad: 's.wrong_count' }).groupBy('c.id', 'c.name_th');
  const scored = rows.map((r) => ({ id: r.id, name: r.name_th, n: Number(r.ok) + Number(r.bad), acc: Number(r.ok) / Math.max(1, Number(r.ok) + Number(r.bad)) }))
    .filter((r) => r.n >= 3).sort((a, b) => a.acc - b.acc);
  return scored[0] || null;
}

/** Deterministic daily pick so a refresh never reshuffles missions. */
function dayRand(seed) {
  let h = 2166136261;
  for (const c of seed) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 10000) / 10000; };
}

export async function ensureDailyMissions(userId, today = todayBangkok()) {
  const existing = await db('user_missions').where({ user_id: userId, day: today }).orderBy('id');
  if (existing.length) return existing;
  const rand = dayRand(`${userId}:${today}`);
  const picks = [['answer', [10], {}]];
  const weak = (await hasConsent(userId, 'personalization')) ? await weakestCategory(userId) : null;
  const due = await db('user_question_stats').where({ user_id: userId }).where('next_review_at', '<=', now()).count({ n: 'question_id' }).first();
  if (Number(due?.n) >= 5) picks.push(['review', [5], {}]);
  else if (weak) picks.push(['weak_category', [5, weak.name], { category_id: weak.id }]);
  else picks.push(['correct', [7], {}]);
  const weekday = new Date(`${today}T12:00:00+07:00`).getUTCDay();
  if (weekday === 0 || weekday === 6) picks.push(['boss', [], {}]);
  else {
    const extras = ['tutor', 'view_job', 'save_job'];
    picks.push([extras[Math.floor(rand() * extras.length)], [], {}]);
  }
  const rows = picks.map(([key, args, params]) => ({ user_id: userId, day: today, mission_key: key, params: JSON.stringify(params), ...MISSION_TEMPLATES[key](...args) }));
  await db('user_missions').insert(rows).onConflict(['user_id', 'day', 'mission_key']).ignore();
  return db('user_missions').where({ user_id: userId, day: today }).orderBy('id');
}

async function award(userId, amount, reason, ref, today) {
  if (amount <= 0) return;
  await db('xp_ledger').insert({ user_id: userId, amount, reason, ref, day: today });
}

async function grantBadge(userId, key, earned) {
  if (await db('user_badges').where({ user_id: userId, badge_key: key }).first('badge_key')) return;
  await db('user_badges').insert({ user_id: userId, badge_key: key }).onConflict(['user_id', 'badge_key']).ignore();
  earned.push({ key, ...BADGES[key] });
}

async function checkBadges(userId, type, data, earned) {
  if (type === 'answer') {
    const [{ n }] = await db('attempt_answers as a').join('exam_attempts as e', 'e.id', 'a.attempt_id').where('e.user_id', userId).whereNotNull('a.chosen_index').count({ n: 'a.question_id' });
    const total = Number(n);
    if (total >= 1) await grantBadge(userId, 'first_answer', earned);
    if (total >= 100) await grantBadge(userId, 'answers_100', earned);
    if (total >= 500) await grantBadge(userId, 'answers_500', earned);
  }
  if (type === 'submit') {
    if (data.mode === 'category' && data.total >= 10 && data.score === data.total) await grantBadge(userId, 'perfect_quiz', earned);
    if (data.mode === 'mock' && data.total > 0 && data.score / data.total >= 0.6) await grantBadge(userId, 'mock_pass', earned);
  }
  if (type === 'tutor') {
    const [{ n }] = await db('tutor_messages as m').join('tutor_conversations as c', 'c.id', 'm.conversation_id').where({ 'c.user_id': userId, 'm.role': 'user' }).count({ n: 'm.id' });
    if (Number(n) >= 20) await grantBadge(userId, 'tutor_fan', earned);
  }
}

function missionMatches(m, type, data) {
  const params = parseJson(m.params, {});
  switch (m.mission_key) {
    case 'answer': return type === 'answer' ? 1 : 0;
    case 'correct': return type === 'answer' && data.correct ? 1 : 0;
    case 'review': return type === 'answer' && data.mode === 'review' ? 1 : 0;
    case 'weak_category': return type === 'answer' && data.category_id === params.category_id ? 1 : 0;
    case 'tutor': return type === 'tutor' ? 1 : 0;
    case 'view_job': return type === 'view_job' ? 1 : 0;
    case 'save_job': return type === 'save_job' ? 1 : 0;
    case 'boss': return type === 'submit' && data.mode === 'mock' && data.total > 0 && data.score / data.total >= 0.6 ? 1 : 0;
    default: return 0;
  }
}

/**
 * Record a learning event. Types: answer {correct, category_id, mode}, submit {mode, score, total},
 * tutor, view_job {posting_id}, save_job. Returns what changed so the UI can celebrate.
 */
export async function recordEvent(userId, type, data = {}) {
  const today = todayBangkok();
  const result = { xp: 0, completed: [], badges: [], streak: null };
  try {
    if (type === 'view_job') {
      // Count each posting once per day.
      const ref = `job:${data.posting_id}`;
      if (await db('xp_ledger').where({ user_id: userId, day: today, reason: 'view', ref }).first('id')) return result;
      await db('xp_ledger').insert({ user_id: userId, amount: 0, reason: 'view', ref, day: today });
    }
    let xp = 0;
    if (type === 'answer') xp += data.correct ? XP.answer_correct : XP.answer_wrong;
    await award(userId, xp, type, data.ref || null, today);
    result.xp += xp;

    const missions = await ensureDailyMissions(userId, today);
    for (const m of missions) {
      if (m.completed_at) continue;
      const inc = missionMatches(m, type, data);
      if (!inc) continue;
      const progress = Math.min(m.target, m.progress + inc);
      const done = progress >= m.target;
      await db('user_missions').where({ id: m.id }).update({ progress, ...(done ? { completed_at: now() } : {}) });
      if (done) {
        await award(userId, m.xp, 'mission', m.mission_key, today);
        result.xp += m.xp;
        result.completed.push({ title: m.title, xp: m.xp });
      }
    }
    if (result.completed.length) {
      const [{ n }] = await db('user_missions').where({ user_id: userId }).whereNotNull('completed_at').count({ n: 'id' });
      if (Number(n) >= 10) await grantBadge(userId, 'missions_10', result.badges);
    }

    // Any real learning activity keeps the streak alive.
    if (['answer', 'submit', 'tutor'].includes(type) || result.completed.length) {
      const s = await touchStreak(userId, today);
      result.streak = s.current;
      if (s.changed && s.current > 1 && s.current % 7 === 0) { await award(userId, 50, 'streak', `day${s.current}`, today); result.xp += 50; }
      if (s.current >= 7) await grantBadge(userId, 'streak_7', result.badges);
      if (s.current >= 30) await grantBadge(userId, 'streak_30', result.badges);
    }
    await checkBadges(userId, type, data, result.badges);
  } catch (e) {
    // Gamification must never break the learning flow.
    console.error('recordEvent failed', type, e.message);
  }
  return result;
}

/** Award a badge from outside the event flow (e.g. a story got published). */
export async function awardBadge(userId, key) {
  const earned = [];
  await grantBadge(userId, key, earned);
  return earned;
}

export async function totalXp(userId) {
  const r = await db('xp_ledger').where({ user_id: userId }).sum({ t: 'amount' }).first();
  return Number(r?.t || 0);
}

export async function gameSummary(userId) {
  const [xp, streak, missions, badges, todayXp] = await Promise.all([
    totalXp(userId), getStreak(userId), ensureDailyMissions(userId),
    db('user_badges').where({ user_id: userId }).orderBy('earned_at', 'desc'),
    db('xp_ledger').where({ user_id: userId, day: todayBangkok() }).sum({ t: 'amount' }).first(),
  ]);
  return {
    level: levelFor(xp), streak, xp_today: Number(todayXp?.t || 0),
    missions: missions.map((m) => ({ id: m.id, key: m.mission_key, title: m.title, target: m.target, progress: m.progress, xp: m.xp, done: Boolean(m.completed_at), params: parseJson(m.params, {}) })),
    badges: badges.map((b) => ({ key: b.badge_key, earned_at: b.earned_at, ...BADGES[b.badge_key] })),
    all_badges: BADGES,
  };
}

/** Monday of the current Bangkok week. */
export function weekStart(today = todayBangkok()) {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

/** Weekly XP leaderboard. scope: all | province | goal (same goal agency). */
export async function leaderboard(userId, scope = 'all', limit = 20) {
  const me = await db('user_profiles').where({ user_id: userId }).first();
  const q = db('xp_ledger as x').join('users as u', 'u.id', 'x.user_id').leftJoin('user_profiles as p', 'p.user_id', 'u.id')
    .where('x.day', '>=', weekStart()).groupBy('u.id', 'u.display_name', 'u.hide_from_leaderboard', 'p.province_code')
    .select('u.id', 'u.display_name', 'u.hide_from_leaderboard', 'p.province_code').sum({ xp: 'x.amount' }).orderBy('xp', 'desc');
  if (scope === 'province' && me?.province_code) q.where('p.province_code', me.province_code);
  if (scope === 'goal' && me?.goal_agency) q.where('p.goal_agency', me.goal_agency);
  const rows = (await q).filter((r) => Number(r.xp) > 0);
  const ranked = rows.map((r, i) => ({
    rank: i + 1, xp: Number(r.xp), is_me: r.id === userId,
    name: r.id === userId ? `${r.display_name} (คุณ)` : r.hide_from_leaderboard ? `ผู้ใช้ไม่ระบุชื่อ #${String(r.id).padStart(4, '0')}` : r.display_name,
  }));
  const mine = ranked.find((r) => r.is_me) || null;
  return { scope, week_start: weekStart(), top: ranked.slice(0, limit), me: mine, total: ranked.length };
}
