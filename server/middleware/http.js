import { ZodError } from 'zod';
import { config } from '../config.js';

export const ok = (res, data, status = 200) => res.status(status).json({ ok: true, data });

export class HttpError extends Error {
  constructor(status, message, code = 'error') { super(message); this.status = status; this.code = code; }
}

/** Wrap async handlers so errors reach the error middleware. */
export const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/**
 * CSRF guard for state-changing requests: cookie is SameSite=Lax, and we additionally
 * require a custom header (cannot be sent cross-site without CORS) and a matching Origin.
 */
export function csrfGuard(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.get('origin');
  const allowed = new Set([config.appUrl, `${req.protocol}://${req.get('host')}`]);
  if (req.get('x-requested-with') !== 'fetch' || (origin && !allowed.has(origin))) {
    return res.status(403).json({ ok: false, error: { code: 'csrf', message: 'คำขอไม่ถูกต้อง' } });
  }
  next();
}

export function errorHandler(err, _req, res, _next) {
  if (err instanceof ZodError) {
    return res.status(400).json({ ok: false, error: { code: 'validation', message: 'ข้อมูลไม่ถูกต้อง', issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) } });
  }
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({
    ok: false,
    error: {
      code: err.code || 'server_error', message: status >= 500 && !err.code?.startsWith('ai_') ? 'เกิดข้อผิดพลาดในระบบ' : err.message,
      ...(err.code === 'consent_required' ? { purpose: err.purpose, purpose_label: err.purpose_label, purpose_desc: err.purpose_desc } : {}),
    },
  });
}
