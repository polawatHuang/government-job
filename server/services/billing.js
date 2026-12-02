// Payments by PromptPay/bank transfer, verified with Slip2Go.
// Docs: https://slip2go.com/guide/rest-api/base64  (codes: https://slip2go.com/guide/response)
import { db, now } from '../db.js';
import { grantSubscription, purchasablePlans } from './plans.js';
import { notify } from './notify.js';

const env = (k, d = '') => process.env[k] ?? d;
export const PAYMENT_TTL_HOURS = 24;
export const MAX_SLIP_ATTEMPTS = 5;

export function billingConfig() {
  return {
    slip2goUrl: env('SLIP2GO_API_URL').replace(/\/$/, ''),
    slip2goKey: env('SLIP2GO_SECRET_KEY'),
    promptpayId: env('PROMPTPAY_ID').replace(/[^\d]/g, ''),
    receiverType: env('PAYMENT_RECEIVER_ACCOUNT_TYPE'), // Slip2Go accountType, e.g. 02001 = PromptPay phone
    receiverAccount: env('PAYMENT_RECEIVER_ACCOUNT').replace(/[^\dA-Za-z]/g, ''),
    receiverNameTh: env('PAYMENT_RECEIVER_NAME_TH'),
    receiverNameEn: env('PAYMENT_RECEIVER_NAME_EN'),
    displayName: env('PAYMENT_DISPLAY_NAME', env('PAYMENT_RECEIVER_NAME_TH')),
  };
}
// ค่าที่ต้องมีก่อนเปิดรับชำระเงิน (ตั้งได้ที่ Admin → ตั้งค่า API) ผู้รับเงินใส่เลขบัญชีหรือชื่อบัญชีอย่างใดอย่างหนึ่ง
const REQUIRED = [
  { key: 'SLIP2GO_API_URL', group: 'slip2go', label: 'Slip2Go API URL', ok: (c) => c.slip2goUrl },
  { key: 'SLIP2GO_SECRET_KEY', group: 'slip2go', label: 'Slip2Go Secret Key', ok: (c) => c.slip2goKey },
  { key: 'PROMPTPAY_ID', group: 'payment', label: 'PromptPay ID', ok: (c) => c.promptpayId },
  { key: 'PAYMENT_RECEIVER_ACCOUNT', group: 'payment', label: 'เลขบัญชีผู้รับ หรือชื่อบัญชีผู้รับ (ไทย)', ok: (c) => c.receiverAccount || c.receiverNameTh },
];
/** ค่าที่ยังขาด (ว่าง = เปิดรับชำระเงินได้) */
export const billingMissing = () => {
  const c = billingConfig();
  return REQUIRED.filter((r) => !r.ok(c)).map(({ key, group, label }) => ({ key, group, label }));
};
export const billingEnabled = () => billingMissing().length === 0;

// ---------- PromptPay QR (EMVCo merchant-presented, Thai QR standard) ----------
const tlv = (id, value) => `${id}${String(value.length).padStart(2, '0')}${value}`;

export function crc16(str) {
  let crc = 0xffff;
  for (let i = 0; i < str.length; i++) {
    crc ^= str.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/** Build a PromptPay payload for a phone number (10 digits), national/tax ID (13) or e-wallet ID (15). */
export function promptpayPayload(id, amount) {
  const digits = String(id).replace(/[^\d]/g, '');
  let account;
  if (digits.length >= 15) account = tlv('03', digits);
  else if (digits.length >= 13) account = tlv('02', digits);
  else account = tlv('01', `0066${digits.replace(/^0/, '')}`.padStart(13, '0'));
  const merchant = tlv('29', tlv('00', 'A000000677010111') + account);
  const body = [
    tlv('00', '01'),
    tlv('01', amount ? '12' : '11'),
    merchant,
    tlv('53', '764'),
    amount ? tlv('54', Number(amount).toFixed(2)) : '',
    tlv('58', 'TH'),
  ].join('');
  const withCrcTag = `${body}6304`;
  return withCrcTag + crc16(withCrcTag);
}

// ---------- Slip2Go ----------
const SLIP2GO_MESSAGES = {
  200401: 'บัญชีผู้รับในสลิปไม่ตรงกับบัญชีของเรา',
  200402: 'ยอดเงินในสลิปไม่ตรงกับราคาแพ็กเกจ',
  200403: 'วันที่โอนในสลิปเก่ากว่ารายการสั่งซื้อนี้',
  200404: 'ไม่พบข้อมูลสลิปนี้ในระบบธนาคาร ลองใหม่อีกครั้งในไม่กี่นาที',
  200500: 'สลิปนี้ไม่ถูกต้อง',
  200501: 'สลิปนี้เคยถูกใช้แล้ว',
  200502: 'ระบบธนาคารขัดข้อง กรุณาลองใหม่อีกครั้ง',
  400002: 'ไฟล์รูปไม่ถูกต้อง',
  400005: 'รูปแบบรูปไม่ถูกต้อง',
  429000: 'มีการตรวจสลิปจำนวนมาก กรุณาลองใหม่อีกครั้ง',
};
const RETRYABLE = new Set(['200404', '200502', '429000', '500500', '500503']);

export function slip2goRequestBody({ imageBase64, amount, createdAt }) {
  const c = billingConfig();
  const receiver = { accountType: c.receiverType || undefined, accountNumber: c.receiverAccount || undefined, accountNameTH: c.receiverNameTh || undefined, accountNameEN: c.receiverNameEn || undefined };
  Object.keys(receiver).forEach((k) => receiver[k] === undefined && delete receiver[k]);
  // Allow 10 minutes of clock skew between bank and server.
  const notBefore = new Date(Date.parse(`${String(createdAt).replace(' ', 'T')}Z`) - 10 * 60000).toISOString();
  return {
    payload: {
      imageBase64,
      checkCondition: {
        checkDuplicate: true,
        checkReceiver: [receiver],
        checkAmount: { type: 'eq', amount: String(Number(amount)) },
        checkDate: { type: 'gte', date: notBefore },
      },
    },
  };
}

export async function callSlip2go(body) {
  const c = billingConfig();
  const res = await fetch(`${c.slip2goUrl}/api/verify-slip/qr-base64/info`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${c.slip2goKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  const json = await res.json().catch(() => ({}));
  return { httpStatus: res.status, code: String(json.code ?? res.status), message: json.message, data: json.data };
}

export async function createPayment(userId, planKey) {
  const plan = purchasablePlans()[planKey];
  if (!plan) throw Object.assign(new Error('ไม่พบแพ็กเกจ'), { status: 400 });
  // ยังตั้งค่าไม่ครบ: ห้ามออก QR ให้ผู้ใช้โอน เพราะระบบตรวจสลิปและเปิดสิทธิ์ให้ไม่ได้
  if (!billingEnabled()) throw Object.assign(new Error('ระบบชำระเงินยังไม่เปิดใช้งาน'), { status: 503, code: 'billing_disabled' });
  // Reuse a fresh pending payment for the same plan instead of piling up rows.
  const since = new Date(Date.now() - PAYMENT_TTL_HOURS * 3600000).toISOString().slice(0, 19).replace('T', ' ');
  let p = await db('payments').where({ user_id: userId, plan: planKey, status: 'pending' }).where('created_at', '>', since).orderBy('id', 'desc').first();
  if (!p) {
    const [id] = await db('payments').insert({ user_id: userId, plan: planKey, amount: plan.price, created_at: now() });
    p = await db('payments').where({ id: typeof id === 'object' ? id.id : id }).first();
  }
  return paymentView(p);
}

export function paymentView(p) {
  const plan = purchasablePlans()[p.plan];
  const c = billingConfig();
  return {
    id: p.id, plan: p.plan, plan_label: plan?.label, days: plan?.days, amount: Number(p.amount), status: p.status,
    error: p.error, created_at: p.created_at, paid_at: p.paid_at,
    promptpay: p.status === 'pending' && c.promptpayId ? { payload: promptpayPayload(c.promptpayId, p.amount), name: c.displayName } : null,
  };
}

/** Verify an uploaded slip for a pending payment; on success grant the subscription. */
export async function submitSlip(userId, paymentId, imageBase64) {
  const p = await db('payments').where({ id: Number(paymentId), user_id: userId }).first();
  if (!p) throw Object.assign(new Error('ไม่พบรายการชำระเงิน'), { status: 404 });
  if (p.status === 'paid') return { ok: true, payment: paymentView(p) };
  if (p.status !== 'pending') throw Object.assign(new Error('รายการนี้หมดอายุแล้ว กรุณาเริ่มใหม่'), { status: 409 });
  if (Date.parse(`${String(p.created_at).replace(' ', 'T')}Z`) < Date.now() - PAYMENT_TTL_HOURS * 3600000) {
    await db('payments').where({ id: p.id }).update({ status: 'expired' });
    throw Object.assign(new Error('รายการนี้หมดอายุแล้ว กรุณาเริ่มใหม่'), { status: 409 });
  }
  if (p.attempts >= MAX_SLIP_ATTEMPTS) throw Object.assign(new Error('ส่งสลิปเกินจำนวนครั้งที่กำหนด กรุณาติดต่อผู้ดูแล'), { status: 429 });
  if (!billingEnabled()) throw Object.assign(new Error('ระบบชำระเงินยังไม่เปิดใช้งาน'), { status: 503, code: 'billing_disabled' });

  await db('payments').where({ id: p.id }).increment('attempts', 1);
  let r;
  try { r = await callSlip2go(slip2goRequestBody({ imageBase64, amount: p.amount, createdAt: p.created_at })); }
  catch (e) {
    await db('payments').where({ id: p.id }).update({ error: `เชื่อมต่อระบบตรวจสลิปไม่ได้: ${e.message}`.slice(0, 500) });
    throw Object.assign(new Error('เชื่อมต่อระบบตรวจสลิปไม่ได้ กรุณาลองใหม่'), { status: 502 });
  }

  const trimmed = r.data ? { transRef: r.data.transRef, amount: r.data.amount, dateTime: r.data.dateTime, referenceId: r.data.referenceId, sender_bank: r.data.sender?.bank?.name, receiver_name: r.data.receiver?.account?.name } : null;
  if (r.code !== '200200') {
    const message = SLIP2GO_MESSAGES[r.code] || (r.code.startsWith('401') ? 'ระบบตรวจสลิปไม่พร้อมใช้งาน กรุณาติดต่อผู้ดูแล' : 'ตรวจสอบสลิปไม่ผ่าน');
    if (r.code.startsWith('401')) console.error('Slip2Go account problem:', r.code, r.message);
    await db('payments').where({ id: p.id }).update({ result_code: r.code, error: message, provider_ref: trimmed?.referenceId || null, provider_data: trimmed ? JSON.stringify(trimmed) : null });
    return { ok: false, code: r.code, retryable: RETRYABLE.has(r.code), message };
  }

  const transRef = r.data?.transRef;
  const plan = purchasablePlans()[p.plan];
  try {
    await db.transaction(async (trx) => {
      // trans_ref is UNIQUE: the same slip can never pay twice even if Slip2Go's duplicate check is bypassed.
      await trx('payments').where({ id: p.id, status: 'pending' }).update({
        status: 'paid', paid_at: now(), trans_ref: transRef || null, result_code: r.code, error: null,
        provider_ref: trimmed?.referenceId || null, provider_data: JSON.stringify(trimmed),
      });
    });
  } catch (e) {
    if (/unique|duplicate/i.test(e.message)) {
      await db('payments').where({ id: p.id }).update({ result_code: '200501', error: SLIP2GO_MESSAGES[200501] });
      return { ok: false, code: '200501', message: SLIP2GO_MESSAGES[200501] };
    }
    throw e;
  }
  const sub = await grantSubscription({ userId, plan: p.plan, days: plan.days, paymentId: p.id });
  await notify(userId, { type: 'account', title: '🎉 เปิดใช้งาน Pro แล้ว', body: `${plan.label} ใช้ได้ถึง ${sub.expires_at.slice(0, 10)} ขอบคุณที่สนับสนุน!`, url: '/pricing.html', dedupe: `paid:${p.id}` }).catch(() => {});
  await db('audit_log').insert({ user_id: userId, action: 'payment_paid', target: `payment:${p.id}`, meta: JSON.stringify({ plan: p.plan, amount: Number(p.amount), transRef }) });
  return { ok: true, payment: paymentView(await db('payments').where({ id: p.id }).first()), expires_at: sub.expires_at };
}
