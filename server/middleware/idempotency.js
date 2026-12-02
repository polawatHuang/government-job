// กันบันทึกซ้ำ (Idempotency-Key)
// คำขอที่เปลี่ยนข้อมูล (POST/PUT/PATCH/DELETE) และส่งหัว Idempotency-Key มา จะถูกทำจริงครั้งเดียว:
// - คำขอซ้ำที่มาหลังทำเสร็จ ได้สถานะและเนื้อหาคำตอบเดิม พร้อมหัว Idempotent-Replayed: true
// - คำขอซ้ำที่มาระหว่างครั้งแรกยังทำอยู่ จะรอให้เสร็จ (สูงสุด WAIT_MS) แล้วได้คำตอบเดิม
// - ใช้ key เดิมกับคำขอที่ต่างกัน (path หรือ body ไม่ตรง) ได้ 422
// ไม่เก็บ: คำตอบ 5xx (ให้ลองใหม่ได้), 409/429, คำตอบแบบ stream (SSE) และ /auth/* (ต้องตั้ง cookie ทุกครั้ง)
import { createHash } from 'node:crypto';
import { db, now } from '../db.js';

const KEY_RE = /^[A-Za-z0-9_-]{8,100}$/;
const TTL_MS = 24 * 60 * 60 * 1000;
const WAIT_MS = 15000;
const MAX_BODY = 512 * 1024;
const SKIP = [/^\/auth\//, /^\/chatbot/, /^\/tutor\/conversations\/\d+\/messages/];

const sha256 = (s) => createHash('sha256').update(s).digest('hex');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const expired = (row) => Date.now() - new Date(String(row.created_at).replace(' ', 'T') + (String(row.created_at).includes('Z') ? '' : 'Z')).getTime() > TTL_MS;

const fail = (res, status, code, message) => res.status(status).json({ ok: false, error: { code, message } });

export async function idempotency(req, res, next) {
  const key = req.get('idempotency-key');
  if (!key || ['GET', 'HEAD', 'OPTIONS'].includes(req.method) || SKIP.some((re) => re.test(req.path))) return next();
  if (!KEY_RE.test(key)) return fail(res, 400, 'idempotency_key_invalid', 'Idempotency-Key ไม่ถูกต้อง');
  const scope = req.user ? `u:${req.user.id}` : `ip:${req.ip}`;
  const hash = sha256(`${req.method} ${req.baseUrl}${req.path} ${JSON.stringify(req.body ?? null)}`);
  const where = { scope, idem_key: key };

  try {
    for (;;) {
      try {
        await db('idempotency_keys').insert({ ...where, request_hash: hash, state: 'pending', created_at: now() });
        break; // คำขอแรก: ทำจริง
      } catch (e) {
        const row = await db('idempotency_keys').where(where).first();
        if (!row) continue; // แถวถูกลบไประหว่างนั้น ลองจองใหม่
        if (expired(row)) { await db('idempotency_keys').where({ id: row.id }).del(); continue; }
        if (row.request_hash !== hash) return fail(res, 422, 'idempotency_key_reused', 'ใช้ Idempotency-Key ซ้ำกับคำขออื่น');
        if (row.state === 'done') {
          res.set('Idempotent-Replayed', 'true');
          return res.status(row.response_status).type('application/json').send(row.response_body);
        }
        const until = Date.now() + WAIT_MS;
        let done = null;
        while (Date.now() < until) {
          await sleep(150);
          done = await db('idempotency_keys').where({ id: row.id }).first();
          if (!done || done.state === 'done') break;
        }
        if (!done) continue; // ครั้งแรกล้มเหลว (5xx) จึงถูกลบ: ทำใหม่ได้
        if (done.state === 'done') {
          res.set('Idempotent-Replayed', 'true');
          return res.status(done.response_status).type('application/json').send(done.response_body);
        }
        return fail(res, 409, 'idempotency_in_progress', 'คำขอนี้กำลังดำเนินการอยู่ ลองใหม่อีกครั้งในอีกสักครู่');
      }
    }
  } catch (e) { return next(e); }

  if (Math.random() < 0.02) db('idempotency_keys').where('created_at', '<', new Date(Date.now() - TTL_MS).toISOString().slice(0, 19).replace('T', ' ')).del().catch(() => {});

  // บันทึกผลก่อนส่งคำตอบ: เมื่อผู้ใช้ได้คำตอบแล้ว คำขอซ้ำทุกครั้งจะได้คำตอบเดิมแน่นอน
  // (ผู้ใช้ปิดหน้าไประหว่างทำ ไม่ลบแถว pending: ตัวจัดการยังทำต่อและจะบันทึกผลเมื่อเสร็จ)
  const pending = () => db('idempotency_keys').where(where).where({ state: 'pending' });
  const json = res.json.bind(res);
  let settled = false;
  res.json = (body) => {
    settled = true;
    const text = JSON.stringify(body);
    const keep = text.length <= MAX_BODY && res.statusCode < 500 && ![409, 429].includes(res.statusCode);
    (keep ? pending().update({ state: 'done', response_status: res.statusCode, response_body: text }) : pending().del())
      .catch((e) => console.error('idempotency', e.message))
      .finally(() => json(body));
    return res;
  };
  // คำตอบที่ไม่ใช่ JSON (stream, ไฟล์, redirect): ไม่เก็บ ปล่อย key ให้ใช้ใหม่ได้
  res.on('finish', () => { if (!settled) pending().del().catch(() => {}); });
  next();
}
