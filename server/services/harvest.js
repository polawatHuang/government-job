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
const CONCURRENCY = 8; // different agencies in parallel; each host is still rate-limited
const SITE_TIMEOUT_MS = 120_000;
const AI_CONCURRENCY = 3;
const HEARTBEAT_STALE_MS = 4 * 60_000; // no progress saved for this long = the server process stopped
const AI_LIMIT = Number(process.env.HARVEST_AI_LIMIT || 60);
const MAX_MINUTES = 25;

const sqlTime = (d) => d.toISOString().slice(0, 19).replace('T', ' ');

function parse(row) {
  if (!row) return null;
  let p = {};
  try { p = JSON.parse(row.message || '{}'); } catch { p = { log: [String(row.message || '')] }; }
  return { id: row.id, status: row.status, started_at: row.started_at, finished_at: row.finished_at, ...p };
}

/** Plain-language reason a site could not be read. */
export function explainFailure(message, source = {}) {
  const m = String(message);
  const viaHub = source.province_code === '11' ? ' (ประกาศของหน่วยงานนี้จะมาทางข่าวสมัครงานของจังหวัดแทน)' : '';
  if (/robots\.txt/.test(m)) return `🚫 เว็บไม่อนุญาตให้บอทอัตโนมัติเข้า (robots.txt)${viaHub}`;
  if (/HTTP (401|403|302|429)/.test(m)) return `🛡 เว็บปิดกั้นการเข้าถึงอัตโนมัติ${viaHub}`;
  if (/HTTP 404/.test(m)) return '❓ ไม่พบหน้าเว็บ (ที่อยู่อาจเปลี่ยน แก้ได้ที่แท็บแหล่งข้อมูล)';
  if (/HTTP 5\d\d|fetch failed|ENOTFOUND|ECONN|timeout|TimeoutError|aborted/i.test(m)) return '📡 เว็บไม่ตอบสนองตอนนี้ (ลองใหม่รอบหน้า)';
  if (/นานเกินไป/.test(m)) return '⏱ ใช้เวลานานเกินไป ข้ามไปก่อน';
  if (/งบประมาณ/.test(m)) return '💸 ใช้ AI ครบงบ token ของวันนี้แล้ว (ปรับได้ที่ ตั้งค่า API → งบ token ต่อวัน)';
  if (/MiniMax|AI/.test(m)) return `🤖 ${m.slice(0, 110)}`;
  return m.slice(0, 120);
}

export async function pendingCount() {
  const [{ n }] = await db('job_postings').whereIn('status', ['pending', 'error']).count({ n: '*' });
  return Number(n);
}

export async function harvestStatus() {
  const run = parse(await db('cron_runs').where({ job: JOB }).orderBy('id', 'desc').first());
  // A server restart mid-run leaves it "running" forever; close it out after the time limit.
  const lastSign = run?.heartbeat_ms || run?.started_ms;
  if (run?.status === 'running' && lastSign && (Date.now() - lastSign > HEARTBEAT_STALE_MS || Date.now() - run.started_ms > (MAX_MINUTES + 5) * 60000)) {
    run.status = 'error';
    run.phase = 'done';
    run.log = [...(run.log || []), 'รอบนี้หยุดกลางคัน (เซิร์ฟเวอร์หยุดทำงานหรือรีสตาร์ต) กดเริ่มใหม่ได้เลย'];
    await db('job_locks').where({ name: LOCK }).del();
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
export async function startHarvest(userId, { aiLimit = AI_LIMIT, mode = 'full' } = {}) {
  const current = await harvestStatus();
  if (current?.status === 'running') return current;
  if (!(await takeLock())) throw Object.assign(new Error('ระบบกำลังดึงข้อมูลตามรอบเวลาอยู่ ลองใหม่อีกครั้งในไม่กี่นาที'), { status: 409 });

  const p = {
    phase: 'prepare', mode, by: userId, started_ms: Date.now(), ai: aiEnabled(), sources_total: 0, sources_done: 0, sources_failed: 0,
    found: 0, created: 0, to_process: 0, processed: 0, published: 0, needs_review: 0, errors: 0, log: [],
  };
  const [rid] = await db('cron_runs').insert({ job: JOB, status: 'running', message: JSON.stringify(p) });
  const id = typeof rid === 'object' ? rid.id : rid;
  const save = (status = 'running') => {
    p.heartbeat_ms = Date.now();
    return db('cron_runs').where({ id, status: 'running' }) // never overwrite a run that was stopped
      .update({ status, message: JSON.stringify({ ...p, log: p.log.slice(-40) }), ...(status === 'running' ? {} : { finished_at: now() }) });
  };
  const cancelled = async () => (await db('cron_runs').where({ id }).first('status'))?.status !== 'running';
  // Keep the heartbeat fresh during long single steps (a slow site or AI call).
  const beat = setInterval(() => { save().catch(() => {}); }, 30_000);
  const log = (line) => { p.log.push(line); if (p.log.length > 200) p.log.shift(); };

  (async () => {
    const deadline = Date.now() + MAX_MINUTES * 60000;
    try {
      if (mode !== 'ai') {
        const added = await ensureCatalog();
        if (added) log(`เพิ่มแหล่งข้อมูลหน่วยงานรัฐ ${added} แห่ง`);
        const sources = await db('sources').where({ enabled: true }).whereIn('type', ['html', 'rss', 'auto']).orderBy([{ column: 'priority', order: 'desc' }, { column: 'id' }]);
        p.sources_total = sources.length;
        p.province_total = sources.filter((s) => s.province_code === '11').length;
        p.province_done = 0;
        log(`ดึงหน่วยงานในจังหวัดสมุทรปราการก่อน ${p.province_total} แห่ง แล้วตามด้วยหน่วยงานทั่วประเทศ`);
        p.phase = 'crawl';
        await save();

        // Crawl in small parallel batches.
        let next = 0;
        const worker = async () => {
          while (next < sources.length && Date.now() < deadline) {
            const s = sources[next++];
            if (await cancelled()) break;
            p.current = [...(p.current || []).filter((n) => n !== s.name), s.name];
            await save();
            try {
              // One slow or hanging agency site must not hold up the whole run.
              const r = await Promise.race([
                scrapeSource(s),
                new Promise((_, rej) => setTimeout(() => rej(new Error('ใช้เวลานานเกินไป ข้ามไปก่อน')), SITE_TIMEOUT_MS)),
              ]);
              p.found += r.found;
              p.created += r.created;
              log(`✓ ${s.name}: พบ ${r.found} ใหม่ ${r.created}`);
            } catch (e) {
              p.sources_failed++;
              await db('sources').where({ id: s.id }).update({ last_run_at: now(), last_status: `error: ${explainFailure(e.message, s)}`.slice(0, 500) });
              log(`✗ ${s.name}: ${explainFailure(e.message, s)}`);
            }
            p.sources_done++;
            if (s.province_code === '11') p.province_done++;
            p.current = (p.current || []).filter((n) => n !== s.name);
            await save();
          }
        };
        await Promise.all(Array.from({ length: CONCURRENCY }, worker));
      } else log('ให้ AI อ่านประกาศที่ยังรออยู่ (ไม่ดึงเว็บใหม่)');

      // Let MiniMax read the notices that are waiting (new ones first).
      if (!aiEnabled()) {
        log('ยังไม่ได้ตั้ง MiniMax API Key ประกาศใหม่จึงรอ AI อ่านอยู่ (ตั้งค่าได้ที่แท็บ 🔑 ตั้งค่า API)');
      } else {
        // Samut Prakan notices are read first, then the newest of the rest.
        // In "read the rest" mode, earlier failures get one more try too.
        const statuses = mode === 'ai' ? ['pending', 'error'] : ['pending'];
        const pending = await db('job_postings as j').leftJoin('sources as s', 's.id', 'j.source_id').whereIn('j.status', statuses)
          .orderByRaw('COALESCE(s.priority, 0) DESC').orderBy('j.id', 'desc').limit(aiLimit).select('j.id', 'j.title');
        p.phase = 'ai';
        p.to_process = pending.length;
        await save();
        // A few notices at a time: each one is a download plus an AI call.
        let k = 0;
        const reader = async () => {
          while (k < pending.length) {
            const row = pending[k++]; // claim the next notice before any await (readers run in parallel)
            if (Date.now() > deadline) { if (!p.timedOut) { p.timedOut = true; log('หมดเวลารอบนี้ กด "ให้ AI อ่านประกาศที่รอ" เพื่ออ่านต่อ'); } return; }
            if (await cancelled()) return;
            try {
              const r = await processPosting(row.id);
              if (r.status === 'published') p.published++;
              else if (r.status === 'needs_review') p.needs_review++;
              else if (r.status === 'rejected') p.rejected = (p.rejected || 0) + 1;
            } catch (e) {
              p.errors++;
              log(`✗ อ่านประกาศ #${row.id} ไม่สำเร็จ: ${explainFailure(e.message)}`);
            }
            p.processed++;
            await save();
          }
        };
        await Promise.all(Array.from({ length: AI_CONCURRENCY }, reader));
      }
      p.phase = 'done';
      log(`เสร็จแล้ว: ประกาศใหม่ ${p.created} · AI อ่าน ${p.processed} · เผยแพร่ ${p.published} · รอตรวจ ${p.needs_review} · ไม่ใช่ประกาศรับสมัคร ${p.rejected || 0}`);
      await save('ok');
    } catch (e) {
      p.phase = 'done';
      log(`ผิดพลาด: ${e.message}`);
      await save('error').catch(() => {});
    } finally {
      clearInterval(beat);
      await db('job_locks').where({ name: LOCK }).del().catch(() => {});
    }
  })();

  return parse(await db('cron_runs').where({ id }).first());
}

/** Stop the running harvest (works from any server process: workers check the DB). */
export async function stopHarvest(userId) {
  const run = await harvestStatus();
  if (run?.status !== 'running') return run;
  run.status = 'error';
  run.phase = 'done';
  run.current = [];
  run.log = [...(run.log || []), `หยุดโดยผู้ดูแลระบบ (#${userId}) ประกาศที่พบแล้วยังอยู่ในระบบ`];
  await db('cron_runs').where({ id: run.id }).update({ status: 'error', finished_at: now(), message: JSON.stringify(run) });
  await db('job_locks').where({ name: LOCK }).del();
  return run;
}
