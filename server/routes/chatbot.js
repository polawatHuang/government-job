// Site assistant ("น้องติด"): stateless streaming chat. The browser keeps the conversation;
// nothing is stored server-side except token usage.
import { Router } from 'express';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import { ah } from '../middleware/http.js';
import { aiEnabled, chatStream } from '../ai/minimax.js';
import { chatbotSystemPrompt } from '../ai/prompts.js';
import { consumeQuota, refundQuota } from '../services/plans.js';
import { config } from '../config.js';
import { todayBangkok } from '../lib/util.js';

const r = Router();

// Guests get a small daily allowance per IP; signed-in users use their tier quota.
const guestLimiter = rateLimit({
  windowMs: 24 * 3600000, limit: 8, standardHeaders: 'draft-8', legacyHeaders: false,
  skip: (req) => Boolean(req.user),
  message: { ok: false, error: { code: 'quota_exceeded', message: 'วันนี้คุยกับน้องติดครบแล้ว 😊 เข้าสู่ระบบเพื่อคุยต่อได้อีกเยอะเลย' } },
});
const burst = rateLimit({ windowMs: 60000, limit: 12, standardHeaders: 'draft-8', legacyHeaders: false,
  message: { ok: false, error: { code: 'rate_limited', message: 'พิมพ์เร็วจัง ขอพักหายใจแป๊บนึงนะ 😅' } } });

const Body = z.object({
  messages: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().trim().min(1).max(1500) })).min(1).max(12),
  page: z.string().max(200).optional(),
});

r.post('/', burst, guestLimiter, ah(async (req, res) => {
  if (!aiEnabled()) return res.status(503).json({ ok: false, error: { code: 'ai_disabled', message: 'น้องติดยังไม่พร้อมใช้งาน (ผู้ดูแลยังไม่ได้ตั้งค่า AI)' } });
  const { messages, page } = Body.parse(req.body);
  if (messages.at(-1).role !== 'user') return res.status(400).json({ ok: false, error: { code: 'validation', message: 'ข้อความไม่ถูกต้อง' } });
  if (req.user) await consumeQuota(req.user.id, 'chatbot');

  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  const send = (o) => res.write(`data: ${JSON.stringify(o)}\n\n`);
  const abort = new AbortController();
  res.on('close', () => abort.abort());
  try {
    await chatStream({
      purpose: 'chatbot', model: config.minimax.chatbotModel, maxTokens: 900, effort: 'low', signal: abort.signal,
      messages: [{ role: 'system', content: chatbotSystemPrompt({ name: req.user?.display_name, page, today: todayBangkok() }) }, ...messages.slice(-10)],
      onDelta: (t) => send({ delta: t }),
    });
    send({ done: true });
  } catch (e) {
    if (req.user) await refundQuota(req.user.id, 'chatbot');
    send({ error: e.message || 'ขอโทษนะ ตอนนี้ตอบไม่ได้ ลองใหม่อีกครั้ง' });
  }
  res.end();
}));

export default r;
