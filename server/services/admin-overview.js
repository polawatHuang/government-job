// งานค้างของหน้าแรกหลังบ้าน "งานที่ต้องทำ" (docs/changes/admin-dashboard-redesign ใบ 02)
// นิยามแต่ละตัวอยู่ในตาราง "นิยามงานค้าง" ของ spec ทุก query เป็น count ธรรมดา ใช้ได้ทั้ง MySQL และ SQLite
import { db } from '../db.js';
import { inboxCounts } from './line-inbox.js';
import { harvestStatus } from './harvest.js';
import { PAYMENT_TTL_HOURS } from './billing.js';

const count = async (q) => Number((await q.count({ n: '*' }).first())?.n || 0);

export async function todoCounts() {
  // สลิปที่ระบบตรวจไม่ผ่าน: ผู้ใช้อาจโอนเงินแล้วจริง ผู้ดูแลต้องดูและเปิด Pro ให้เอง (หมดอายุแล้วไม่นับ)
  const since = new Date(Date.now() - PAYMENT_TTL_HOURS * 3600000).toISOString().slice(0, 19).replace('T', ' ');
  const [postings_review, postings_error, payments_failed, stories_pending, stories_verify, comments_pending, reports_open, questions_review, line] = await Promise.all([
    count(db('job_postings').where({ status: 'needs_review' })),
    count(db('job_postings').where({ status: 'error' })),
    count(db('payments').where({ status: 'pending' }).where('attempts', '>', 0).whereNotNull('error').whereNot('error', '').where('created_at', '>', since)),
    count(db('stories').where({ status: 'pending' })),
    count(db('stories').where({ verified: 'pending' })),
    count(db('comments').where({ status: 'pending' })),
    count(db('reports').whereNull('resolved_at')),
    count(db('questions').where({ status: 'needs_review' })),
    inboxCounts(),
  ]);
  return { postings_review, postings_error, line_unread: line.unread, line_handoff: line.handoff, payments_failed, stories_pending, stories_verify, comments_pending, reports_open, questions_review };
}

/** รอบดึงประกาศล่าสุดแบบสั้น (null = ยังไม่เคยดึง) */
export async function harvestLast() {
  const run = await harvestStatus();
  if (!run) return null;
  return {
    status: run.status, // running | ok | error
    started_at: run.started_at || null,
    finished_at: run.finished_at || null,
    error: run.status === 'error' ? (run.log || []).at(-1) || null : null,
  };
}
