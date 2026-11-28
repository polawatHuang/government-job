// One-click nationwide harvest for admins:
//   1. make sure the starter catalog of government sites exists
//   2. crawl every enabled source (MiniMax picks the notice links)
//   3. let MiniMax read and summarise the new notices (capped per run to control cost)
// Progress lives in cron_runs (job = 'harvest') so every server process and page reload sees it.
import { db, now } from '../db.js';
import { aiEnabled } from '../ai/minimax.js';
import { scrapeSource } from './scraper.js';
import { processPosting } from './postings.js';
import { ensureCatalog } from './source-catalog.js';

const JOB = 'harvest';
const LOCK = 'scrape'; // shared with the cron so the two never run together
const CONCURRENCY = 4; // different agencies in parallel; each host is still rate-limited
const AI_LIMIT = Number(process.env.HARVEST_AI_LIMIT || 60);
const MAX_MINUTES = 25;

const sqlTime = (d) => d.toISOString().slice(0, 19).replace('T', ' ');

function parse(row) {
  if (!row) return null;
  let p = {};
  try { p = JSON.parse(row.message || '{}'); } catch { p = { log: [String(row.message || '')] }; }
  return { id: row.id, status: row.status, started_at: row.started_at, finished_at: row.finished_at, ...p };
}

export async function harvestStatus() {
  const run = parse(await db('cron_runs').where({ job: JOB }).orderBy('id', 'desc').first());
  // A server restart mid-run leaves it "running" forever; close it out after the time limit.
  if (run?.status === 'running' && run.started_ms && Date.now() - run.started_ms > (MAX_MINUTES + 5) * 60000) {
    run.status = 'error';
    run.phase = 'done';
    run.log = [...(run.log || []), 'รอบนี้หยุดกลางคัน (เซิร์ฟเวอร์รีสตาร์ต) กดเริ่มใหม่ได้เลย'];
    await db('cron_runs').where({ id: run.id }).update({ status: 'error', finished_at: now(), message: JSON.stringify(run) });
  }
  return run;
}

async function takeLock() {
  let ok = false;
  await db.transaction(async (trx) => {
    const row = await trx('job_locks').where({ name: LOCK }).first();
    if (row && row.locked_until > now()) return;
    const until = sqlTime(new Date(Date.now() + (MAX_MINUTES + 5) * 60000));
    if (row) await trx('job_locks').where({ name: LOCK }).update({ locked_until: until });
    else await trx('job_locks').insert({ name: LOCK, locked_until: until });
    ok = true;
  });
  return ok;
}

/** Start a harvest in the background. Returns the run's status right away. */
export async function startHarvest(userId, { aiLimit = AI_LIMIT } = {}) {
  const current = await harvestStatus();
  if (current?.status === 'running') return current;
  if (!(await takeLock())) throw Object.assign(new Error('ระบบกำลังดึงข้อมูลตามรอบเวลาอยู่ ลองใหม่อีกครั้งในไม่กี่นาที'), { status: 409 });

  const p = {
    phase: 'prepare', by: userId, started_ms: Date.now(), ai: aiEnabled(), sources_total: 0, sources_done: 0, sources_failed: 0,
    found: 0, created: 0, to_process: 0, processed: 0, published: 0, needs_review: 0, errors: 0, log: [],
  };
  const [rid] = await db('cron_runs').insert({ job: JOB, status: 'running', message: JSON.stringify(p) });
  const id = typeof rid === 'object' ? rid.id : rid;
  const save = (status = 'running') => db('cron_runs').where({ id })
    .update({ status, message: JSON.stringify({ ...p, log: p.log.slice(-40) }), ...(status === 'running' ? {} : { finished_at: now() }) });
  const log = (line) => { p.log.push(line); if (p.log.length > 200) p.log.shift(); };

  (async () => {
    const deadline = Date.now() + MAX_MINUTES * 60000;
    try {
      const added = await ensureCatalog();
      if (added) log(`เพิ่มแหล่งข้อมูลหน่วยงานรัฐ ${added} แห่ง`);
      const sources = await db('sources').where({ enabled: true }).whereIn('type', ['html', 'rss', 'auto']).orderBy('id');
      p.sources_total = sources.length;
      p.phase = 'crawl';
      await save();

      // Crawl in small parallel batches.
      let next = 0;
      const worker = async () => {
        while (next < sources.length && Date.now() < deadline) {
          const s = sources[next++];
          try {
            const r = await scrapeSource(s);
            p.found += r.found;
            p.created += r.created;
            log(`✓ ${s.name}: พบ ${r.found} ใหม่ ${r.created}`);
          } catch (e) {
            p.sources_failed++;
            await db('sources').where({ id: s.id }).update({ last_run_at: now(), last_status: `error: ${String(e.message).slice(0, 400)}` });
            log(`✗ ${s.name}: ${String(e.message).slice(0, 120)}`);
          }
          p.sources_done++;
          await save();
        }
      };
      await Promise.all(Array.from({ length: CONCURRENCY }, worker));

      // Let MiniMax read the notices that are waiting (new ones first).
      if (!aiEnabled()) {
        log('ยังไม่ได้ตั้ง MiniMax API Key ประกาศใหม่จึงรอ AI อ่านอยู่ (ตั้งค่าได้ที่แท็บ 🔑 ตั้งค่า API)');
      } else {
        const pending = await db('job_postings').where({ status: 'pending' }).orderBy('id', 'desc').limit(aiLimit).select('id', 'title');
        p.phase = 'ai';
        p.to_process = pending.length;
        await save();
        for (const row of pending) {
          if (Date.now() > deadline) { log('หมดเวลารอบนี้ ประกาศที่เหลือจะอ่านต่อในรอบถัดไป'); break; }
          try {
            const r = await processPosting(row.id);
            if (r.status === 'published') p.published++;
            else if (r.status === 'needs_review') p.needs_review++;
          } catch (e) {
            p.errors++;
            log(`AI อ่านไม่สำเร็จ #${row.id}: ${String(e.message).slice(0, 100)}`);
          }
          p.processed++;
          await save();
        }
      }
      p.phase = 'done';
      log(`เสร็จแล้ว: ประกาศใหม่ ${p.created} เผยแพร่ ${p.published} รอตรวจ ${p.needs_review}`);
      await save('ok');
    } catch (e) {
      p.phase = 'done';
      log(`ผิดพลาด: ${e.message}`);
      await save('error').catch(() => {});
    } finally {
      await db('job_locks').where({ name: LOCK }).del().catch(() => {});
    }
  })();

  return parse(await db('cron_runs').where({ id }).first());
}
