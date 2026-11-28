// Per-purpose consent (PDPA). Essential processing (running the account) is covered by the terms;
// these optional purposes are off until the user turns them on, and can be withdrawn at any time.
import { db, now } from '../db.js';

export const CONSENT_VERSION = 'v1';
export const PURPOSES = {
  personalization: { label: 'แนะนำแบบเฉพาะตัว', desc: 'ใช้วุฒิ จังหวัด เป้าหมาย และผลสอบของคุณ เพื่อแนะนำงาน ปรับภารกิจรายวัน และให้ครูติวรู้จุดอ่อน' },
  ai_processing: { label: 'ใช้ฟีเจอร์ AI', desc: 'ส่งข้อความที่คุณพิมพ์ถึง AI (คำถาม เรื่องเล่า) ไปประมวลผลกับผู้ให้บริการ AI (MiniMax) ซึ่งอยู่ต่างประเทศ โดยไม่แนบชื่อหรืออีเมล' },
  marketing: { label: 'ข่าวสารและโปรโมชัน', desc: 'รับข่าวสาร เคล็ดลับการสอบ และข้อเสนอพิเศษจากเรา' },
};

export async function getConsents(userId) {
  const rows = await db('user_consents').where({ user_id: userId });
  const out = Object.fromEntries(Object.keys(PURPOSES).map((p) => [p, false]));
  for (const r of rows) if (Object.hasOwn(PURPOSES, r.purpose)) out[r.purpose] = Boolean(r.granted);
  return out;
}

export async function hasConsent(userId, purpose) {
  if (!userId) return false;
  const r = await db('user_consents').where({ user_id: userId, purpose }).first('granted');
  return Boolean(r?.granted);
}

export async function setConsents(userId, changes, source = 'settings') {
  const applied = {};
  for (const [purpose, granted] of Object.entries(changes || {})) {
    if (!Object.hasOwn(PURPOSES, purpose) || typeof granted !== 'boolean') continue;
    await db('user_consents').insert({ user_id: userId, purpose, granted, version: CONSENT_VERSION, updated_at: now() }).onConflict(['user_id', 'purpose']).merge();
    applied[purpose] = granted;
  }
  if (Object.keys(applied).length) await db('audit_log').insert({ user_id: userId, action: 'consent_update', meta: JSON.stringify({ ...applied, version: CONSENT_VERSION, source, at: new Date().toISOString() }) });
  return applied;
}

export async function assertConsent(userId, purpose) {
  if (await hasConsent(userId, purpose)) return;
  const p = PURPOSES[purpose];
  throw Object.assign(new Error(`ต้องอนุญาต "${p.label}" ก่อนใช้ฟีเจอร์นี้`), { status: 403, code: 'consent_required', purpose, purpose_label: p.label, purpose_desc: p.desc });
}
