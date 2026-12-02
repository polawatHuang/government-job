import { Router } from 'express';
import express from 'express';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import { db } from '../db.js';
import { ah, ok } from '../middleware/http.js';
import { requireUser } from '../middleware/auth.js';
import { FEATURE_LABELS, TIERS, activeSubscription, purchasablePlans, usageToday, userTier } from '../services/plans.js';
import { billingEnabled, billingMissing, createPayment, paymentView, submitSlip } from '../services/billing.js';
import { needsVerifiedEmail } from '../services/accounts.js';
import { HttpError } from '../middleware/http.js';

const r = Router();

r.get('/plans', ah(async (req, res) => {
  const data = { tiers: TIERS, features: FEATURE_LABELS, plans: purchasablePlans(), billing_enabled: billingEnabled() };
  // ผู้ดูแลเห็นว่ายังขาดค่าไหน จะได้ไปกรอกที่หน้าตั้งค่า API (ผู้ใช้ทั่วไปไม่ต้องเห็นรายละเอียดการตั้งค่า)
  if (req.user?.role === 'admin') data.billing_missing = billingMissing();
  ok(res, data);
}));

r.use(requireUser);

r.get('/me', ah(async (req, res) => {
  const [tier, sub, usage, payments] = await Promise.all([
    userTier(req.user.id), activeSubscription(req.user.id), usageToday(req.user.id),
    db('payments').where({ user_id: req.user.id }).orderBy('id', 'desc').limit(10),
  ]);
  ok(res, { tier, limits: TIERS[tier].limits, usage, subscription: sub ? { plan: sub.plan, expires_at: `${String(sub.expires_at).replace(' ', 'T')}Z` } : null, payments: payments.map(paymentView) });
}));

r.post('/checkout', ah(async (req, res) => {
  const { plan } = z.object({ plan: z.string().max(30) }).parse(req.body);
  const u = await db('users').where({ id: req.user.id }).first('email_verified_at');
  if (needsVerifiedEmail(u)) throw new HttpError(403, 'กรุณายืนยันอีเมลก่อนชำระเงิน เพื่อให้เราส่งใบยืนยันและติดต่อคุณได้', 'email_unverified');
  ok(res, await createPayment(req.user.id, plan), 201);
}));

const slipLimiter = rateLimit({ windowMs: 60 * 60000, limit: 15, keyGenerator: (req) => `u${req.user?.id}`, standardHeaders: 'draft-8', legacyHeaders: false,
  message: { ok: false, error: { code: 'rate_limited', message: 'ส่งสลิปบ่อยเกินไป กรุณารอสักครู่' } } });

// Slip images are resized in the browser first; allow a few MB of base64 here only.
r.post('/payments/:id/slip', express.json({ limit: '4mb' }), slipLimiter, ah(async (req, res) => {
  const { image } = z.object({ image: z.string().regex(/^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/, 'รูปสลิปไม่ถูกต้อง').max(4_000_000) }).parse(req.body);
  ok(res, await submitSlip(req.user.id, req.params.id, image));
}));

export default r;
