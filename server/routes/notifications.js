import { Router } from 'express';
import { z } from 'zod';
import { db, now } from '../db.js';
import { ah, ok } from '../middleware/http.js';
import { requireUser } from '../middleware/auth.js';
import { NOTIFICATION_TYPES, emailEnabled, getPrefs, notify, pushEnabled } from '../services/notify.js';
import { sha256 } from '../lib/util.js';

const r = Router();

r.get('/vapid-key', (_req, res) => ok(res, { key: process.env.VAPID_PUBLIC_KEY || null }));

r.use(requireUser);

r.get('/', ah(async (req, res) => {
  const items = await db('notifications').where({ user_id: req.user.id }).orderBy('id', 'desc').limit(30)
    .select('id', 'type', 'title', 'body', 'url', 'read_at', 'created_at');
  const unread = await db('notifications').where({ user_id: req.user.id }).whereNull('read_at').count({ n: 'id' }).first();
  ok(res, { items, unread: Number(unread?.n || 0) });
}));

r.post('/read', ah(async (req, res) => {
  const { ids } = z.object({ ids: z.array(z.number().int()).max(100).optional() }).parse(req.body || {});
  const q = db('notifications').where({ user_id: req.user.id }).whereNull('read_at');
  if (ids?.length) q.whereIn('id', ids);
  await q.update({ read_at: now() });
  ok(res, true);
}));

r.get('/prefs', ah(async (req, res) => {
  const subs = await db('push_subscriptions').where({ user_id: req.user.id }).count({ n: 'id' }).first();
  ok(res, { ...(await getPrefs(req.user.id)), labels: NOTIFICATION_TYPES, push_available: pushEnabled(), email_available: emailEnabled(), push_devices: Number(subs?.n || 0) });
}));

r.put('/prefs', ah(async (req, res) => {
  const body = z.object({
    email_enabled: z.boolean(), push_enabled: z.boolean(), line_enabled: z.boolean().default(true),
    types: z.partialRecord(z.enum(Object.keys(NOTIFICATION_TYPES)), z.boolean()).default({}),
  }).parse(req.body);
  await db('notification_prefs').insert({ user_id: req.user.id, email_enabled: body.email_enabled, push_enabled: body.push_enabled, line_enabled: body.line_enabled, types: JSON.stringify(body.types) })
    .onConflict('user_id').merge();
  ok(res, body);
}));

const Subscription = z.object({ endpoint: z.string().url().max(700), keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }) });

r.post('/push', ah(async (req, res) => {
  const s = Subscription.parse(req.body);
  const endpoint_hash = sha256(s.endpoint);
  await db('push_subscriptions').insert({ user_id: req.user.id, endpoint: s.endpoint, endpoint_hash, p256dh: s.keys.p256dh, auth: s.keys.auth })
    .onConflict('endpoint_hash').merge({ user_id: req.user.id, p256dh: s.keys.p256dh, auth: s.keys.auth });
  ok(res, true, 201);
}));

r.delete('/push', ah(async (req, res) => {
  const { endpoint } = z.object({ endpoint: z.string().url() }).parse(req.body || {});
  await db('push_subscriptions').where({ user_id: req.user.id, endpoint_hash: sha256(endpoint) }).del();
  ok(res, true);
}));

r.post('/test', ah(async (req, res) => {
  const created = await notify(req.user.id, { type: 'account', title: '🔔 ทดสอบการแจ้งเตือน', body: 'ถ้าเห็นข้อความนี้ แปลว่าการแจ้งเตือนใช้งานได้แล้ว', url: '/me.html', dedupe: `test:${Date.now()}` });
  ok(res, { created });
}));

export default r;
