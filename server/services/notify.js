// Notifications: always stored in-app; optionally delivered by Web Push and email.
import nodemailer from 'nodemailer';
import * as webpush from 'web-push';
import { db, now } from '../db.js';
import { config } from '../config.js';
import { escapeHtml, parseJson, sha256 } from '../lib/util.js';
import { lineEnabled, pushText } from './line.js';

const env = (k, d = '') => process.env[k] ?? d;

export const NOTIFICATION_TYPES = {
  new_match: 'ประกาศใหม่ตรงกับการค้นหาที่บันทึกไว้',
  closing_soon: 'ประกาศที่ติดตามใกล้ปิดรับสมัคร',
  exam_soon: 'ใกล้ถึงวันสอบ',
  streak_risk: 'เตือนก่อน streak ขาด',
  community: 'ชุมชน: เรื่องเล่าและคอมเมนต์',
  account: 'บัญชีและการชำระเงิน',
};

export const pushEnabled = () => Boolean(env('VAPID_PUBLIC_KEY') && env('VAPID_PRIVATE_KEY'));
export const emailEnabled = () => Boolean(env('SMTP_HOST') && env('MAIL_FROM'));

let transporter;
function mailer() {
  transporter ||= nodemailer.createTransport({
    host: env('SMTP_HOST'), port: Number(env('SMTP_PORT', 465)), secure: Number(env('SMTP_PORT', 465)) === 465,
    auth: env('SMTP_USER') ? { user: env('SMTP_USER'), pass: env('SMTP_PASS') } : undefined,
  });
  return transporter;
}

let vapidSet = false;
function ensureVapid() {
  if (!vapidSet) { webpush.setVapidDetails(env('VAPID_SUBJECT', `mailto:${env('MAIL_FROM', 'admin@example.com')}`), env('VAPID_PUBLIC_KEY'), env('VAPID_PRIVATE_KEY')); vapidSet = true; }
}

export async function getPrefs(userId) {
  const p = await db('notification_prefs').where({ user_id: userId }).first();
  return { email_enabled: p ? Boolean(p.email_enabled) : true, push_enabled: p ? Boolean(p.push_enabled) : true, line_enabled: p ? p.line_enabled == null || Boolean(p.line_enabled) : true, types: parseJson(p?.types, {}) };
}

async function sendPush(userId, n) {
  const subs = await db('push_subscriptions').where({ user_id: userId });
  if (!subs.length) return false;
  ensureVapid();
  const payload = JSON.stringify({ title: n.title, body: n.body || '', url: n.url || '/', tag: n.type });
  let sent = false;
  for (const s of subs) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 86400 });
      sent = true;
    } catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) await db('push_subscriptions').where({ id: s.id }).del();
      else console.error('push failed', e.statusCode || e.message);
    }
  }
  return sent;
}

async function sendEmail(userId, n) {
  const user = await db('users').where({ id: userId }).first('email', 'display_name');
  if (!user) return false;
  const link = n.url ? `${config.appUrl}${n.url}` : config.appUrl;
  await mailer().sendMail({
    from: env('MAIL_FROM'), to: user.email, subject: n.title,
    text: `${n.body || ''}\n\n${link}\n\nปิดการแจ้งเตือนทางอีเมลได้ที่ ${config.appUrl}/me.html`,
    html: `<div style="font-family:sans-serif;max-width:520px;margin:auto;padding:24px">
      <h2 style="color:#4338ca">${escapeHtml(n.title)}</h2><p style="font-size:16px;color:#333">${escapeHtml(n.body || '')}</p>
      <p><a href="${escapeHtml(link)}" style="display:inline-block;padding:12px 20px;background:#6d28d9;color:#fff;border-radius:10px;text-decoration:none">เปิดดู</a></p>
      <p style="color:#999;font-size:12px">ปิดการแจ้งเตือนทางอีเมลได้ที่ <a href="${escapeHtml(config.appUrl)}/me.html">หน้าของฉัน</a></p></div>`,
  });
  return true;
}

/**
 * Create (once per dedupe key) and deliver a notification. Returns true if a new one was created.
 * @param {object} n { type, title, body, url, dedupe }
 */
export async function notify(userId, n) {
  const prefs = await getPrefs(userId);
  if (prefs.types[n.type] === false) return false;
  const dedupe_key = (n.dedupe || sha256(`${n.type}:${n.title}:${n.url}`)).slice(0, 120);
  if (await db('notifications').where({ user_id: userId, dedupe_key }).first('id')) return false;
  const [id] = await db('notifications').insert({ user_id: userId, type: n.type, title: n.title.slice(0, 191), body: n.body?.slice(0, 500) || null, url: n.url || null, dedupe_key })
    .onConflict(['user_id', 'dedupe_key']).ignore();
  const nid = typeof id === 'object' ? id.id : id;
  const update = {};
  try { if (prefs.push_enabled && pushEnabled() && (await sendPush(userId, n))) update.pushed_at = now(); } catch (e) { console.error('push error', e.message); }
  try { if (prefs.email_enabled && emailEnabled() && (await sendEmail(userId, n))) update.emailed_at = now(); } catch (e) { console.error('email error', e.message); }
  try {
    if (prefs.line_enabled && lineEnabled()) {
      const link = await db('line_links').where({ user_id: userId }).first('line_user_id');
      if (link) { await pushText(link.line_user_id, `${n.title}${n.body ? `\n${n.body}` : ''}${n.url ? `\n${config.appUrl}${n.url}` : ''}`); update.lined_at = now(); }
    }
  } catch (e) { console.error('LINE push error', e.message); }
  if (nid && Object.keys(update).length) await db('notifications').where({ id: nid }).update(update);
  return true;
}
