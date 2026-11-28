import { Router } from 'express';
import { db } from '../db.js';
import { ah, ok } from '../middleware/http.js';
import { requireUser } from '../middleware/auth.js';
import { addFriendUrl, createLinkCode, handleEvent, lineEnabled, pushMessages, replyMessages, verifySignature } from '../services/line.js';
import { toLineMessages } from '../services/line-flex.js';

const r = Router();
r.use(requireUser);

r.get('/status', ah(async (req, res) => {
  const link = await db('line_links').where({ user_id: req.user.id }).first('linked_at');
  ok(res, { available: lineEnabled(), linked: Boolean(link), linked_at: link?.linked_at || null, add_friend_url: addFriendUrl() });
}));

r.post('/link-code', ah(async (req, res) => ok(res, await createLinkCode(req.user.id), 201)));

r.delete('/link', ah(async (req, res) => { await db('line_links').where({ user_id: req.user.id }).del(); ok(res, true); }));

export default r;

/** POST /webhooks/line — raw body, signature checked before anything else. */
export async function lineWebhook(req, res) {
  if (!lineEnabled() || !verifySignature(req.body, req.get('x-line-signature'))) return res.status(401).end();
  res.status(200).end(); // acknowledge fast; LINE retries slow webhooks
  let payload;
  try { payload = JSON.parse(req.body.toString('utf8')); } catch { return; }
  for (const ev of payload.events || []) {
    try {
      const reply = await handleEvent(ev);
      if (!reply || !ev.replyToken) continue;
      // A slow AI answer can outlive the reply token: fall back to a push message.
      const messages = toLineMessages(reply);
      try { await replyMessages(ev.replyToken, messages); }
      catch (e) { if (ev.source?.userId) await pushMessages(ev.source.userId, messages); else throw e; }
    } catch (e) { console.error('LINE event failed', e.message); }
  }
}
