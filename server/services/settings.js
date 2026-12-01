// Admin-editable service settings. Values saved here override .env and are applied to
// process.env so every module (which reads env at call time) picks them up without a restart.
// Secrets are encrypted at rest with AES-256-GCM and never sent back to the browser.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { db, now } from '../db.js';

/** Whitelist of editable keys. Database credentials and SESSION_SECRET are deliberately absent. */
export const SETTINGS = [
  { group: 'minimax', title: 'MiniMax (AI)', icon: '✦', fields: [
    { key: 'MINIMAX_API_KEY', label: 'API Key', secret: true },
    { key: 'MINIMAX_BASE_URL', label: 'Base URL', placeholder: 'https://api.minimax.io/v1' },
    { key: 'MINIMAX_MODEL_CHAT', label: 'โมเดลหลัก (อ่านประกาศ, ติวเตอร์)', placeholder: 'MiniMax-M3.1-Flash' },
    { key: 'MINIMAX_MODEL_CHATBOT', label: 'โมเดล Chatbot มุมขวาล่าง', placeholder: 'MiniMax-M3.1-Flash' },
    { key: 'MINIMAX_REASONING_EFFORT', label: 'Reasoning effort', placeholder: 'low', options: ['low', 'medium', 'high', 'xhigh', 'max'] },
    { key: 'AI_DAILY_TOKEN_BUDGET', label: 'งบ token ต่อวัน', placeholder: '2000000', type: 'number' },
  ] },
  { group: 'slip2go', title: 'Slip2Go (ตรวจสลิป)', icon: '🧾', fields: [
    { key: 'SLIP2GO_API_URL', label: 'API URL', placeholder: 'คัดลอกจาก dashboard ของ Slip2Go' },
    { key: 'SLIP2GO_SECRET_KEY', label: 'Secret Key', secret: true },
  ] },
  { group: 'payment', title: 'รับชำระเงิน / พร้อมเพย์', icon: '💳', fields: [
    { key: 'PROMPTPAY_ID', label: 'PromptPay ID (เบอร์/เลขประจำตัว)' },
    { key: 'PAYMENT_RECEIVER_ACCOUNT_TYPE', label: 'ประเภทบัญชีผู้รับ (Slip2Go accountType)', placeholder: '02001' },
    { key: 'PAYMENT_RECEIVER_ACCOUNT', label: 'เลขบัญชี/พร้อมเพย์ผู้รับ' },
    { key: 'PAYMENT_RECEIVER_NAME_TH', label: 'ชื่อบัญชีผู้รับ (ไทย)' },
    { key: 'PAYMENT_RECEIVER_NAME_EN', label: 'ชื่อบัญชีผู้รับ (อังกฤษ)' },
    { key: 'PAYMENT_DISPLAY_NAME', label: 'ชื่อที่แสดงใต้ QR' },
    { key: 'PLAN_PRO_MONTHLY_PRICE', label: 'ราคา Pro รายเดือน (บาท)', type: 'number', placeholder: '99' },
    { key: 'PLAN_PRO_QUARTERLY_PRICE', label: 'ราคา Pro 3 เดือน (บาท)', type: 'number', placeholder: '249' },
  ] },
  { group: 'email', title: 'อีเมล (SMTP)', icon: '📧', fields: [
    { key: 'SMTP_HOST', label: 'SMTP Host' },
    { key: 'SMTP_PORT', label: 'Port', type: 'number', placeholder: '465' },
    { key: 'SMTP_USER', label: 'Username' },
    { key: 'SMTP_PASS', label: 'Password', secret: true },
    { key: 'MAIL_FROM', label: 'ผู้ส่ง (From)', placeholder: 'สอบติด.ไทย <noreply@domain>' },
  ] },
  { group: 'push', title: 'Web Push (VAPID)', icon: '📲', fields: [
    { key: 'VAPID_PUBLIC_KEY', label: 'Public Key' },
    { key: 'VAPID_PRIVATE_KEY', label: 'Private Key', secret: true },
    { key: 'VAPID_SUBJECT', label: 'Subject', placeholder: 'mailto:admin@domain' },
  ] },
  { group: 'line_oa', title: 'LINE Official Account', icon: '💚', fields: [
    { key: 'LINE_CHANNEL_SECRET', label: 'Channel Secret', secret: true },
    { key: 'LINE_CHANNEL_ACCESS_TOKEN', label: 'Channel Access Token', secret: true },
    { key: 'LINE_OA_ID', label: 'Basic ID', placeholder: '@xxxxxxx' },
    { key: 'LINE_AI_REPLY', label: 'ให้ AI ตอบแชทใน LINE OA', placeholder: 'on', options: ['on', 'off'] },
    { key: 'LINE_AI_DAILY_LIMIT', label: 'จำนวนคำถาม AI ต่อวัน (ผู้ที่ยังไม่เชื่อมบัญชี)', type: 'number', placeholder: '15' },
    { key: 'LINE_HANDOFF_HOURS', label: 'พัก AI กี่ชั่วโมงหลังเจ้าหน้าที่ตอบ/ผู้ใช้ขอคุยกับเจ้าหน้าที่ (0 = จนกว่าจะเปิดเอง)', type: 'number', placeholder: '12' },
  ] },
  { group: 'line_login', title: 'LINE Login', icon: '🔐', fields: [
    { key: 'LINE_LOGIN_CHANNEL_ID', label: 'Channel ID' },
    { key: 'LINE_LOGIN_CHANNEL_SECRET', label: 'Channel Secret', secret: true },
  ] },
  { group: 'other', title: 'อื่นๆ', icon: '⚙️', fields: [
    { key: 'SCRAPER_USER_AGENT', label: 'User-Agent ของ scraper' },
    { key: 'GEOCODER_URL', label: 'Geocoder URL (Nominatim)', placeholder: 'https://nominatim.openstreetmap.org/search' },
  ] },
];
const FIELDS = new Map(SETTINGS.flatMap((g) => g.fields.map((f) => [f.key, f])));

// Values that came from .env at boot, so clearing a DB override restores them.
const envDefaults = new Map([...FIELDS.keys()].map((k) => [k, process.env[k]]));
const listeners = [];
export const onSettingsChange = (fn) => listeners.push(fn);

function encKey() {
  const secret = process.env.SETTINGS_KEY || process.env.SESSION_SECRET || 'dev-secret';
  return createHash('sha256').update(`settings:${secret}`).digest();
}
export function encrypt(text) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', encKey(), iv);
  const data = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), data].map((b) => b.toString('base64url')).join('.');
}
export function decrypt(value) {
  const [iv, tag, data] = String(value).split('.').map((s) => Buffer.from(s, 'base64url'));
  const d = createDecipheriv('aes-256-gcm', encKey(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(data), d.final()]).toString('utf8');
}

let dbKeys = new Set();
let stamp = null;

/** Load overrides from the DB into process.env. Safe to call often (cheap when nothing changed). */
export async function loadSettings({ force = false } = {}) {
  let rows;
  try {
    const latest = await db('app_settings').max({ t: 'updated_at' }).count({ n: 'key' }).first();
    const sig = `${latest?.t}|${latest?.n}`;
    if (!force && sig === stamp) return;
    stamp = sig;
    rows = await db('app_settings').select('key', 'value_enc');
  } catch { return; } // table not migrated yet
  const next = new Set();
  for (const r of rows) {
    if (!FIELDS.has(r.key)) continue;
    try { process.env[r.key] = decrypt(r.value_enc); next.add(r.key); } catch { console.error(`settings: cannot decrypt ${r.key} (SETTINGS_KEY changed?)`); }
  }
  for (const k of dbKeys) if (!next.has(k)) { if (envDefaults.get(k) == null) delete process.env[k]; else process.env[k] = envDefaults.get(k); }
  dbKeys = next;
  for (const fn of listeners) { try { fn(); } catch (e) { console.error('settings listener', e.message); } }
}

/** Keep every process in sync when an admin saves (Passenger may run several). */
export function watchSettings(intervalMs = 60_000) {
  const t = setInterval(() => loadSettings().catch(() => {}), intervalMs);
  t.unref?.();
}

const mask = (v) => (v.length <= 4 ? '••••' : `••••${v.slice(-4)}`);

/** What the admin page sees: secrets only as "set + last 4 chars". */
export function describeSettings() {
  return SETTINGS.map((g) => ({
    ...g,
    fields: g.fields.map((f) => {
      const value = process.env[f.key];
      const source = dbKeys.has(f.key) ? 'db' : value ? 'env' : 'unset';
      return { ...f, source, set: Boolean(value), value: f.secret ? null : value ?? '', preview: f.secret && value ? mask(value) : null };
    }),
  }));
}

/**
 * Save changes. `changes` maps key -> string (set) or null (remove the override, fall back to .env).
 * Empty strings for secrets are ignored so an untouched password box never wipes a key.
 */
export async function saveSettings(changes, userId) {
  const touched = [];
  for (const [key, raw] of Object.entries(changes)) {
    const f = FIELDS.get(key);
    if (!f) throw Object.assign(new Error(`ไม่รู้จักค่า ${key}`), { status: 400 });
    if (raw === null) { await db('app_settings').where({ key }).del(); touched.push(key); continue; }
    const value = String(raw).trim();
    if (!value) { if (f.secret) continue; await db('app_settings').where({ key }).del(); touched.push(key); continue; }
    if (value.length > 4000 || /[\r\n]/.test(value) && !f.secret) throw Object.assign(new Error(`ค่า ${f.label} ไม่ถูกต้อง`), { status: 400 });
    if (f.type === 'number' && !/^\d+(\.\d+)?$/.test(value)) throw Object.assign(new Error(`${f.label} ต้องเป็นตัวเลข`), { status: 400 });
    if (f.options && !f.options.includes(value)) throw Object.assign(new Error(`${f.label} ต้องเป็น ${f.options.join(', ')}`), { status: 400 });
    if (/URL$/.test(key) && !/^https?:\/\//.test(value)) throw Object.assign(new Error(`${f.label} ต้องขึ้นต้นด้วย http(s)://`), { status: 400 });
    await db('app_settings').insert({ key, value_enc: encrypt(value), updated_by: userId, updated_at: now() }).onConflict('key').merge();
    touched.push(key);
  }
  await loadSettings({ force: true });
  return touched;
}
