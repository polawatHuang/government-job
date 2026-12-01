// LINE inbox (รวมแชต LINE): every 1:1 chat with the OA is kept so admins can read it, reply as a person,
// and pause น้องติด (AI) for a conversation. Admin replies use the free reply token when one is fresh,
// otherwise a push message (counts toward the OA's monthly message quota).
import { db, now } from '../db.js';
import { HttpError } from '../middleware/http.js';
import { getProfile, lineEnabled, pushMessages, replyMessages } from './line-api.js';

const env = (k, d = '') => process.env[k] ?? d;
const KEEP_PER_CHAT = 2000;
const REPLY_TOKEN_SECONDS = 50; // LINE reply tokens must be used within about a minute
const PROFILE_MAX_AGE_MS = 3 * 86400_000;

const toDate = (s) => (s ? new Date(String(s).includes('T') ? s : `${String(s).replace(' ', 'T')}Z`) : null);
const sqlTime = (d) => d.toISOString().slice(0, 19).replace('T', ' ');
export const handoffHours = () => {
  const n = Number(env('LINE_HANDOFF_HOURS', '12'));
  return Number.isFinite(n) && n >= 0 ? n : 12;
};

export const HANDOFF = /(คุย|ติดต่อ|ขอ|เรียก|ต่อสาย).{0,6}(เจ้าหน้าที่|แอดมิน|admin|พนักงาน|คนจริง)|^(แอดมิน|admin|เจ้าหน้าที่)\s*[!?ค่ะครับคะ]*$/i;
export const RESUME_AI = /^(คุยกับ)?น้องติด(ต่อ)?\s*[!?ค่ะครับคะ]*$/;

export async function ensureContact(lineUserId) {
  await db('line_contacts').insert({ line_user_id: lineUserId }).onConflict('line_user_id').ignore();
  return db('line_contacts').where({ line_user_id: lineUserId }).first();
}

/** Fill in the LINE display name and picture (best effort, at most every few days). */
export async function refreshProfile(contact) {
  if (!lineEnabled() || (contact.profile_at && Date.now() - toDate(contact.profile_at) < PROFILE_MAX_AGE_MS)) return;
  try {
    const p = await getProfile(contact.line_user_id);
    await db('line_contacts').where({ line_user_id: contact.line_user_id }).update({
      profile_at: now(),
      ...(p?.displayName ? { display_name: String(p.displayName).slice(0, 150), picture_url: p.pictureUrl ? String(p.pictureUrl).slice(0, 500) : null } : {}),
    });
  } catch (e) { console.warn('line profile', e.message); }
}

/**
 * Store one chat message. sender: user | ai | admin | bot | notify | system.
 * Notifications and system events do not move the chat up the inbox.
 */
export async function logMessage(lineUserId, { sender, content, kind = 'text', adminId = null, meta = null }) {
  await ensureContact(lineUserId);
  const role = sender === 'user' ? 'user' : 'assistant';
  const [id] = await db('line_chat_messages').insert({
    line_user_id: lineUserId, role, sender, kind, content: String(content).slice(0, 5000), admin_id: adminId, meta: meta ? JSON.stringify(meta) : null,
  }, ['id']).then((rows) => rows.map((r) => (typeof r === 'object' ? r.id : r)));
  if (!['notify', 'system'].includes(sender)) {
    const update = { last_message_at: now(), last_preview: String(content).replace(/\s+/g, ' ').slice(0, 200), last_sender: sender };
    if (sender === 'user') Object.assign(update, { unread: db.raw('unread + 1'), done: false });
    await db('line_contacts').where({ line_user_id: lineUserId }).update(update);
  }
  if (id % 50 === 0) await prune(lineUserId);
  return id;
}

async function prune(lineUserId) {
  const old = await db('line_chat_messages').where({ line_user_id: lineUserId }).orderBy('id', 'desc').offset(KEEP_PER_CHAT).limit(1).first('id');
  if (old) await db('line_chat_messages').where({ line_user_id: lineUserId }).where('id', '<=', old.id).del();
}

/** Is น้องติด silenced for this chat? Expired pauses switch AI back on. */
export async function aiPaused(contact) {
  if (!contact?.ai_paused) return false;
  const until = toDate(contact.ai_paused_until);
  if (until && until <= new Date()) {
    await db('line_contacts').where({ line_user_id: contact.line_user_id }).update({ ai_paused: false, ai_paused_until: null, handoff_at: null });
    return false;
  }
  return true;
}

const pauseUntil = () => (handoffHours() > 0 ? sqlTime(new Date(Date.now() + handoffHours() * 3600_000)) : null);

export async function requestHandoff(lineUserId) {
  await db('line_contacts').where({ line_user_id: lineUserId }).update({ handoff_at: now(), ai_paused: true, ai_paused_until: pauseUntil(), done: false });
}

export async function setAi(lineUserId, on) {
  await db('line_contacts').where({ line_user_id: lineUserId }).update(on
    ? { ai_paused: false, ai_paused_until: null, handoff_at: null }
    : { ai_paused: true, ai_paused_until: null });
}

/** Keep the reply token of a message nobody answered, so an admin can answer it for free. */
export async function keepReplyToken(lineUserId, token) {
  await db('line_contacts').where({ line_user_id: lineUserId }).update({ reply_token: token, reply_token_at: now() });
}

const freshToken = (c) => c?.reply_token && c.reply_token_at && Date.now() - toDate(c.reply_token_at) < REPLY_TOKEN_SECONDS * 1000;

/** History the AI sees: user/AI/admin turns since the last "เริ่มใหม่", before `beforeId`. */
export async function aiHistory(lineUserId, { beforeId, limit = 10 } = {}) {
  const contact = await db('line_contacts').where({ line_user_id: lineUserId }).first('ai_context_from');
  const q = db('line_chat_messages').where({ line_user_id: lineUserId }).where('id', '>', contact?.ai_context_from || 0)
    .where((w) => w.whereNull('sender').orWhereIn('sender', ['user', 'ai', 'admin'])).where('kind', 'text');
  if (beforeId) q.where('id', '<', beforeId);
  return (await q.orderBy('id', 'desc').limit(limit).select('role', 'content')).reverse();
}

export async function resetAiContext(lineUserId) {
  const last = await db('line_chat_messages').where({ line_user_id: lineUserId }).max({ id: 'id' }).first();
  await ensureContact(lineUserId);
  await db('line_contacts').where({ line_user_id: lineUserId }).update({ ai_context_from: Number(last?.id || 0) });
}

/** Guest AI allowance (people not linked to a website account). */
export async function guestAiUsed(lineUserId, today) {
  const c = await db('line_contacts').where({ line_user_id: lineUserId }).first('ai_day', 'ai_today');
  return c?.ai_day === today ? Number(c.ai_today) : 0;
}
export async function countGuestAi(lineUserId, today) {
  await ensureContact(lineUserId);
  const used = await guestAiUsed(lineUserId, today);
  await db('line_contacts').where({ line_user_id: lineUserId }).update({ ai_day: today, ai_today: used + 1 });
}

/** A notification pushed to a linked user, kept in the chat so admins see the whole picture. */
export async function pushNotification(lineUserId, text) {
  await pushMessages(lineUserId, [{ type: 'text', text: text.slice(0, 4900) }]);
  try { await logMessage(lineUserId, { sender: 'notify', content: text }); } catch (e) { console.warn('line log', e.message); }
}

/** Admin answers as a person. Pauses น้องติด so the AI does not talk over them. */
export async function sendAsAdmin(lineUserId, text, admin) {
  if (!lineEnabled()) throw new HttpError(400, 'ยังไม่ได้ตั้งค่า LINE OA (Channel Secret / Access Token)');
  const contact = await db('line_contacts').where({ line_user_id: lineUserId }).first();
  if (!contact) throw new HttpError(404, 'ไม่พบแชทนี้');
  if (!contact.followed) throw new HttpError(400, 'ผู้ใช้นี้บล็อก LINE OA แล้ว ส่งข้อความไม่ได้');
  const messages = [{ type: 'text', text: text.slice(0, 4900) }];
  let via = 'push';
  if (freshToken(contact)) {
    try { await replyMessages(contact.reply_token, messages); via = 'reply'; } catch { /* token expired or used: push instead */ }
  }
  if (via === 'push') {
    try { await pushMessages(lineUserId, messages); } catch (e) {
      throw new HttpError(409, e.status === 429 ? 'ส่งไม่สำเร็จ: โควตาข้อความ push ของ LINE OA เดือนนี้หมดแล้ว' : `ส่งไม่สำเร็จ: ${e.message}`, 'line_send_failed');
    }
  }
  const id = await logMessage(lineUserId, { sender: 'admin', content: text, adminId: admin.id, meta: { via } });
  await db('line_contacts').where({ line_user_id: lineUserId }).update({
    reply_token: null, reply_token_at: null, handoff_at: null, unread: 0,
    ...(contact.ai_paused && !contact.ai_paused_until ? {} : { ai_paused: true, ai_paused_until: pauseUntil() }),
  });
  return { id, via };
}

// ---------------- admin views ----------------

const contactView = (c, user) => ({
  line_user_id: c.line_user_id,
  display_name: c.display_name || user?.display_name || null,
  picture_url: c.picture_url || null,
  followed: Boolean(c.followed),
  ai_paused: Boolean(c.ai_paused),
  ai_paused_until: c.ai_paused_until ? `${String(c.ai_paused_until).replace(' ', 'T')}Z` : null,
  handoff: Boolean(c.handoff_at),
  handoff_at: c.handoff_at ? `${String(c.handoff_at).replace(' ', 'T')}Z` : null,
  done: Boolean(c.done),
  unread: Number(c.unread || 0),
  last_message_at: c.last_message_at ? `${String(c.last_message_at).replace(' ', 'T')}Z` : null,
  last_preview: c.last_preview || '',
  last_sender: c.last_sender || null,
  reply_free: Boolean(freshToken(c)),
  user: user ? { id: user.id, display_name: user.display_name, email: user.email } : null,
});

export async function inboxCounts() {
  const base = () => db('line_contacts').whereNotNull('last_message_at');
  const [[u], [h]] = await Promise.all([base().where('unread', '>', 0).count({ n: '*' }), base().whereNotNull('handoff_at').count({ n: '*' })]);
  return { unread: Number(u.n), handoff: Number(h.n) };
}

export async function listChats({ filter = 'all', q = '', limit = 60 } = {}) {
  const query = db('line_contacts as c').leftJoin('line_links as l', 'l.line_user_id', 'c.line_user_id').leftJoin('users as u', 'u.id', 'l.user_id')
    .whereNotNull('c.last_message_at')
    .select('c.*', 'u.id as u_id', 'u.display_name as u_name', 'u.email as u_email');
  if (filter === 'unread') query.where('c.unread', '>', 0);
  if (filter === 'handoff') query.whereNotNull('c.handoff_at');
  if (filter === 'paused') query.where('c.ai_paused', true);
  if (filter === 'open') query.where('c.done', false);
  const term = String(q).trim().slice(0, 60);
  if (term) {
    const like = `%${term.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
    query.where((w) => w.where('c.display_name', 'like', like).orWhere('u.display_name', 'like', like).orWhere('u.email', 'like', like).orWhere('c.last_preview', 'like', like));
  }
  // Waiting for a human first, then newest.
  const rows = await query.orderByRaw('CASE WHEN c.handoff_at IS NULL THEN 1 ELSE 0 END').orderBy('c.last_message_at', 'desc').limit(Math.min(limit, 200));
  return {
    items: rows.map((r) => contactView(r, r.u_id ? { id: r.u_id, display_name: r.u_name, email: r.u_email } : null)),
    counts: await inboxCounts(),
  };
}

const messageView = (m, admins) => {
  let meta = null;
  try { meta = m.meta ? JSON.parse(m.meta) : null; } catch { /* ignore */ }
  const sender = m.sender || (m.role === 'user' ? 'user' : 'ai');
  return {
    id: m.id, sender, kind: m.kind || 'text', content: m.content, created_at: `${String(m.created_at).replace(' ', 'T')}Z`,
    admin_name: m.admin_id ? admins.get(m.admin_id) || 'ผู้ดูแล' : null,
    jobs: meta?.jobs || null, media_id: meta?.mid || null, via: meta?.via || null,
  };
};

/** Messages of one chat, oldest first. `before` pages back, `after` fetches only new ones (polling). */
export async function chatThread(lineUserId, { before, after, limit = 50, markRead = true } = {}) {
  const c = await db('line_contacts').where({ line_user_id: lineUserId }).first();
  if (!c) throw new HttpError(404, 'ไม่พบแชทนี้');
  await aiPaused(c); // switches an expired pause off so the header is right
  const q = db('line_chat_messages').where({ line_user_id: lineUserId });
  if (before) q.where('id', '<', Number(before));
  if (after) q.where('id', '>', Number(after));
  const rows = (await q.orderBy('id', after ? 'asc' : 'desc').limit(limit + 1));
  const has_more = !after && rows.length > limit;
  const list = rows.slice(0, limit);
  if (!after) list.reverse();
  const adminIds = [...new Set(list.map((m) => m.admin_id).filter(Boolean))];
  const admins = new Map(adminIds.length ? (await db('users').whereIn('id', adminIds).select('id', 'display_name', 'email')).map((u) => [u.id, u.display_name || u.email]) : []);
  if (markRead && c.unread) await db('line_contacts').where({ line_user_id: lineUserId }).update({ unread: 0 });
  const fresh = await db('line_contacts').where({ line_user_id: lineUserId }).first();
  const user = await db('line_links as l').join('users as u', 'u.id', 'l.user_id').where('l.line_user_id', lineUserId).first('u.id', 'u.display_name', 'u.email');
  return { contact: contactView(fresh, user), messages: list.map((m) => messageView(m, admins)), has_more };
}

export async function updateChat(lineUserId, { ai, done }) {
  const c = await db('line_contacts').where({ line_user_id: lineUserId }).first();
  if (!c) throw new HttpError(404, 'ไม่พบแชทนี้');
  if (ai !== undefined) await setAi(lineUserId, ai);
  if (done !== undefined) await db('line_contacts').where({ line_user_id: lineUserId }).update(done ? { done: true, handoff_at: null, unread: 0 } : { done: false });
}

/** Messages with media that LINE still holds (images users sent). */
export async function mediaMessage(lineUserId, messageId) {
  const rows = await db('line_chat_messages').where({ line_user_id: lineUserId }).whereIn('kind', ['image', 'video', 'audio', 'file']).whereNotNull('meta').orderBy('id', 'desc').limit(500).select('meta', 'kind');
  return rows.find((r) => { try { return JSON.parse(r.meta).mid === messageId; } catch { return false; } }) || null;
}

/** PDPA request from someone who chatted with the OA: remove their chat history and contact row. */
export async function deleteChat(lineUserId) {
  const n = await db('line_chat_messages').where({ line_user_id: lineUserId }).del();
  const c = await db('line_contacts').where({ line_user_id: lineUserId }).del();
  if (!n && !c) throw new HttpError(404, 'ไม่พบแชทนี้');
  return { deleted_messages: n };
}
