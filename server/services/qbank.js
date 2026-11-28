// One-click question bank: MiniMax writes questions for every category, a second AI pass
// solves each one without seeing the answer, and questions where both agree go live
// (the rest wait in "รอตรวจ"). Progress lives in cron_runs (job = 'qbank') like the harvest.
import { db, now } from '../db.js';
import { aiEnabled } from '../ai/minimax.js';
import { generateQuestions } from './questions.js';

const JOB = 'qbank';
const CONCURRENCY = 3; // categories in parallel
const BATCH = 5; // questions per AI call (larger batches fail JSON more often)
const STALE_MS = 4 * 60_000;
const MAX_MINUTES = 40;

function parse(row) {
  if (!row) return null;
  let p = {};
  try { p = JSON.parse(row.message || '{}'); } catch { p = { log: [] }; }
  return { id: row.id, status: row.status, started_at: row.started_at, finished_at: row.finished_at, ...p };
}

export async function qbankStatus() {
  const run = parse(await db('cron_runs').where({ job: JOB }).orderBy('id', 'desc').first());
  if (run?.status === 'running' && Date.now() - (run.heartbeat_ms || run.started_ms || 0) > STALE_MS) {
    run.status = 'error';
    run.log = [...(run.log || []), 'หยุดกลางคัน (เซิร์ฟเวอร์หยุดทำงานหรือรีสตาร์ต) กดเริ่มใหม่ได้เลย ข้อที่สร้างแล้วยังอยู่'];
    await db('cron_runs').where({ id: run.id }).update({ status: 'error', finished_at: now(), message: JSON.stringify(run) });
  }
  return run;
}

export async function stopQbank(userId) {
  const run = await qbankStatus();
  if (run?.status !== 'running') return run;
  run.status = 'error';
  run.log = [...(run.log || []), `หยุดโดยผู้ดูแลระบบ (#${userId}) ข้อที่สร้างแล้วยังอยู่`];
  await db('cron_runs').where({ id: run.id }).update({ status: 'error', finished_at: now(), message: JSON.stringify(run) });
  return run;
}

/**
 * Fill every category up to `target` questions (live + waiting for review).
 * Difficulty is spread 2:2:1 (easy:medium:hard) so practice sets feel like the real exam.
 */
export async function startQbank(userId, { target = 20, autoApprove = true } = {}) {
  if (!aiEnabled()) throw Object.assign(new Error('ยังไม่ได้ตั้งค่า MiniMax API Key (แท็บ 🔑 ตั้งค่า API)'), { status: 503 });
  const current = await qbankStatus();
  if (current?.status === 'running') return current;

  const cats = await db('exam_categories as c')
    // Count what already exists (live or waiting for review) so a re-run only tops up.
    .leftJoin('questions as q', function join() { this.on('q.category_id', 'c.id').andOnIn('q.status', ['approved', 'needs_review']); })
    .whereNull('c.posting_id') // ภาค ข. sets belong to a posting; they are built from that notice
    .groupBy('c.id', 'c.name_th', 'c.sort')
    .orderBy('c.sort')
    .select('c.id', 'c.name_th', db.raw('COUNT(q.id) as have'));
  const work = cats.map((c) => ({ ...c, need: Math.max(0, target - Number(c.have)) })).filter((c) => c.need > 0);

  const p = {
    started_ms: Date.now(), by: userId, target, autoApprove,
    categories_total: work.length, categories_done: 0, to_make: work.reduce((n, c) => n + c.need, 0),
    created: 0, approved: 0, review: 0, failed: 0, current: [], log: [],
  };
  const [rid] = await db('cron_runs').insert({ job: JOB, status: 'running', message: JSON.stringify(p) });
  const id = typeof rid === 'object' ? rid.id : rid;
  const log = (l) => { p.log.push(l); if (p.log.length > 200) p.log.shift(); };
  const save = (status = 'running') => {
    p.heartbeat_ms = Date.now();
    return db('cron_runs').where({ id, status: 'running' })
      .update({ status, message: JSON.stringify({ ...p, log: p.log.slice(-40) }), ...(status === 'running' ? {} : { finished_at: now() }) });
  };
  const stopped = async () => (await db('cron_runs').where({ id }).first('status'))?.status !== 'running';
  const beat = setInterval(() => { save().catch(() => {}); }, 30_000);
  if (!work.length) log(`ทุกหมวดมีข้อสอบครบ ${target} ข้อแล้ว (นับทั้งที่เปิดใช้และรอตรวจ)`);

  (async () => {
    const deadline = Date.now() + MAX_MINUTES * 60000;
    try {
      let next = 0;
      const worker = async () => {
        while (next < work.length) {
          const cat = work[next++];
          if (Date.now() > deadline || (await stopped())) return;
          p.current = [...p.current, cat.name_th];
          await save();
          let made = 0;
          let round = 0;
          while (made < cat.need && round < Math.ceil(cat.need / BATCH) + 2 && Date.now() < deadline) {
            const difficulty = [1, 2, 1, 2, 3][round % 5];
            round++;
            try {
              const r = await generateQuestions({ categoryId: cat.id, difficulty, count: Math.min(BATCH, cat.need - made), userId });
              made += r.created;
              p.created += r.created;
              if (autoApprove && r.ids.length) {
                const n = await db('questions').whereIn('id', r.ids).where({ ai_verified: true })
                  .update({ status: 'approved', approved_at: now() });
                p.approved += Number(n) || 0;
                p.review += r.created - (Number(n) || 0);
              } else p.review += r.created;
              await save();
            } catch (e) {
              p.failed++;
              log(`✗ ${cat.name_th}: ${String(e.message).slice(0, 100)}`);
            }
            if (await stopped()) return;
          }
          p.categories_done++;
          p.current = p.current.filter((n) => n !== cat.name_th);
          log(`✓ ${cat.name_th}: สร้าง ${made} ข้อ`);
          await save();
        }
      };
      await Promise.all(Array.from({ length: CONCURRENCY }, worker));
      if (Date.now() > deadline) log('หมดเวลารอบนี้ กดสร้างต่อได้เลย ระบบจะเติมเฉพาะหมวดที่ยังไม่ครบ');
      log(`เสร็จแล้ว: สร้าง ${p.created} ข้อ · เปิดใช้ทันที ${p.approved} · รอตรวจ ${p.review}`);
      p.current = [];
      await save('ok');
    } catch (e) {
      log(`ผิดพลาด: ${e.message}`);
      await save('error').catch(() => {});
    } finally {
      clearInterval(beat);
    }
  })();

  return parse(await db('cron_runs').where({ id }).first());
}
