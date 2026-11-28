// Outgoing email. MAIL_TRANSPORT=memory keeps messages in an in-process outbox (tests, local dev without SMTP).
import nodemailer from 'nodemailer';
import { config } from '../config.js';
import { escapeHtml } from '../lib/util.js';
import { onSettingsChange } from './settings.js';

const env = (k, d = '') => process.env[k] ?? d;
export const outbox = [];
export const mailEnabled = () => env('MAIL_TRANSPORT') === 'memory' || Boolean(env('SMTP_HOST') && env('MAIL_FROM'));

let transporter;
onSettingsChange(() => { transporter = null; }); // SMTP settings may have changed
export function smtp() {
  transporter ||= nodemailer.createTransport({
    host: env('SMTP_HOST'), port: Number(env('SMTP_PORT', 465)), secure: Number(env('SMTP_PORT', 465)) === 465,
    auth: env('SMTP_USER') ? { user: env('SMTP_USER'), pass: env('SMTP_PASS') } : undefined,
  });
  return transporter;
}

export async function sendMail({ to, subject, text, html }) {
  if (env('MAIL_TRANSPORT') === 'memory') { outbox.push({ to, subject, text, html }); return true; }
  if (!mailEnabled()) {
    if (!config.isProd) console.log(`[mail disabled] to=${to} subject=${subject}\n${text}`);
    return false;
  }
  await smtp().sendMail({ from: env('MAIL_FROM'), to, subject, text, html });
  return true;
}

/** Branded HTML email with one call-to-action button. */
export function layout({ title, lines, button, footer }) {
  const body = lines.map((l) => `<p style="font-size:16px;line-height:1.6;color:#333;margin:0 0 12px">${escapeHtml(l)}</p>`).join('');
  return `<div style="background:#f5f6fb;padding:24px 12px;font-family:sans-serif">
  <div style="max-width:520px;margin:auto;background:#fff;border-radius:16px;padding:28px">
    <div style="font-weight:700;font-size:18px;color:#4338ca;margin-bottom:16px">สอบติด.ไทย</div>
    <h2 style="margin:0 0 14px;color:#12153a">${escapeHtml(title)}</h2>${body}
    ${button ? `<p style="margin:20px 0"><a href="${escapeHtml(button.url)}" style="display:inline-block;padding:13px 22px;background:#6d28d9;color:#fff;border-radius:12px;text-decoration:none;font-weight:700">${escapeHtml(button.label)}</a></p>
    <p style="font-size:12px;color:#888;word-break:break-all">ถ้าปุ่มกดไม่ได้ คัดลอกลิงก์นี้: ${escapeHtml(button.url)}</p>` : ''}
    <p style="font-size:12px;color:#999;margin-top:20px">${escapeHtml(footer || 'ถ้าคุณไม่ได้ทำรายการนี้ ไม่ต้องดำเนินการใดๆ')}</p>
  </div></div>`;
}

export const appLink = (path) => `${config.appUrl}${path}`;
