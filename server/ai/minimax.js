// The single MiniMax client for the whole app (OpenAI-compatible endpoint).
// Docs: https://platform.minimax.io/docs/api-reference/text-openai-api
import { config } from '../config.js';
import { db } from '../db.js';
import { sha256, sleep, todayBangkok } from '../lib/util.js';

export class AiError extends Error {
  constructor(message, { code = 'ai_error', status = 502 } = {}) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

const RETRYABLE_BASE_CODES = new Set([1000, 1001, 1002, 1013, 1027]);

export const aiEnabled = () => Boolean(config.minimax.apiKey);

/** Remove any <think>…</think> block in case reasoning leaks into content. */
export const stripThink = (s) => String(s ?? '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

async function tokensUsedToday() {
  // created_at is stored in UTC; Bangkok midnight is 17:00 UTC the previous day.
  const utcSince = new Date(`${todayBangkok()}T00:00:00+07:00`).toISOString().slice(0, 19).replace('T', ' ');
  const row = await db('ai_usage_log').where('created_at', '>=', utcSince).sum({ t: 'total_tokens' }).first();
  return Number(row?.t || 0);
}

async function logUsage(entry) {
  try { await db('ai_usage_log').insert(entry); } catch (e) { console.error('ai_usage_log insert failed', e.message); }
}

/**
 * Chat completion. Returns { content, usage }.
 * @param {object} opts
 * @param {string} opts.purpose  short label for cost tracking (e.g. "extract_posting")
 * @param {Array}  opts.messages OpenAI-style messages
 * @param {number} [opts.maxTokens]
 * @param {string} [opts.effort] reasoning effort override
 */
export async function chat({ purpose, messages, maxTokens = 2048, effort, timeoutMs = 90_000, model, attempts = 3 }) {
  if (!aiEnabled()) throw new AiError('ระบบ AI ยังไม่พร้อมใช้งาน (ผู้ดูแลยังไม่ได้ตั้งค่า MINIMAX_API_KEY)', { code: 'ai_disabled', status: 503 });
  if ((await tokensUsedToday()) >= config.minimax.dailyTokenBudget) {
    throw new AiError('ใช้ AI ครบงบประมาณของวันนี้แล้ว', { code: 'ai_budget', status: 429 });
  }

  const body = {
    model: model || config.minimax.model,
    messages,
    max_completion_tokens: maxTokens,
    reasoning_effort: effort || config.minimax.reasoningEffort,
  };

  let lastErr;
  for (let attempt = 0; attempt < attempts; attempt++) {
    const started = Date.now();
    try {
      const res = await fetch(`${config.minimax.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${config.minimax.apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const json = await res.json().catch(() => ({}));
      const baseCode = json?.base_resp?.status_code ?? 0;
      if (!res.ok || baseCode !== 0) {
        const msg = json?.base_resp?.status_msg || json?.error?.message || `HTTP ${res.status}`;
        const retry = res.status >= 500 || res.status === 429 || RETRYABLE_BASE_CODES.has(baseCode);
        throw Object.assign(new AiError(`MiniMax: ${msg}`), { retry });
      }
      const usage = json.usage || {};
      const content = stripThink(json.choices?.[0]?.message?.content);
      await logUsage({
        purpose, model: body.model, ok: true, duration_ms: Date.now() - started,
        prompt_tokens: usage.prompt_tokens || 0, completion_tokens: usage.completion_tokens || 0, total_tokens: usage.total_tokens || 0,
      });
      if (!content) throw Object.assign(new AiError('MiniMax ตอบกลับว่างเปล่า'), { retry: true });
      return { content, usage, finishReason: json.choices?.[0]?.finish_reason };
    } catch (e) {
      lastErr = e;
      const retry = e.retry ?? (e.name === 'TimeoutError' || e.name === 'TypeError');
      await logUsage({ purpose, model: body.model, ok: false, duration_ms: Date.now() - started, error: String(e.message).slice(0, 500) });
      if (!retry || attempt === attempts - 1) break;
      await sleep(1000 * 2 ** attempt);
    }
  }
  throw lastErr instanceof AiError ? lastErr : new AiError(lastErr?.message || 'MiniMax error');
}

/** Pull the first JSON object/array out of a model reply (handles ```json fences). */
export function extractJson(text) {
  const s = stripThink(text).replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '');
  const start = s.search(/[[{]/);
  if (start < 0) throw new AiError('AI ไม่ได้ตอบเป็น JSON');
  const open = s[start];
  const close = open === '{' ? '}' : ']';
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === open) depth++;
    else if (c === close && --depth === 0) return JSON.parse(s.slice(start, i + 1));
  }
  // Cut off by the token limit: keep every element that finished and close the brackets.
  const repaired = repairTruncatedJson(s.slice(start));
  if (repaired !== undefined) return repaired;
  throw new AiError('JSON จาก AI ไม่สมบูรณ์');
}

/** Best-effort recovery of a JSON document that stops mid-way (e.g. finish_reason "length"). */
export function repairTruncatedJson(text) {
  // Walk back to boundaries just after a completed value and try closing what is still open.
  for (let end = text.length, tries = 0; end > 1 && tries < 400; end--, tries++) {
    const ch = text[end - 1];
    if (!'}]"0123456789eltruf'.includes(ch)) continue;
    const head = text.slice(0, end).replace(/,\s*$/, '');
    const stack = [];
    let inStr = false, esc = false;
    for (const c of head) {
      if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
      if (c === '"') inStr = true;
      else if (c === '{' || c === '[') stack.push(c);
      else if (c === '}' || c === ']') stack.pop();
    }
    if (inStr) continue;
    const closing = stack.reverse().map((c) => (c === '{' ? '}' : ']')).join('');
    try { return JSON.parse(head + closing); } catch { /* try an earlier boundary */ }
  }
  return undefined;
}

/**
 * Ask for JSON and validate with a zod schema. Retries once with the validation error.
 */
export async function chatJson({ purpose, messages, schema, maxTokens = 3000, effort, model, timeoutMs, attempts, fixTries = 2 }) {
  let msgs = messages;
  for (let attempt = 0; attempt < fixTries; attempt++) {
    const { content } = await chat({ purpose, messages: msgs, maxTokens, effort, model, timeoutMs, attempts });
    try {
      return schema.parse(extractJson(content));
    } catch (e) {
      if (attempt === fixTries - 1) throw new AiError(`ผลลัพธ์จาก AI ไม่ตรงรูปแบบ: ${String(e.message).slice(0, 300)}`);
      msgs = [
        ...messages,
        { role: 'assistant', content },
        { role: 'user', content: `JSON ไม่ถูกต้อง: ${String(e.message).slice(0, 500)}\nตอบใหม่เป็น JSON อย่างเดียวตามรูปแบบที่กำหนด` },
      ];
    }
  }
}

/** Get-or-compute a cached AI result (shared data like summaries and answers). */
export async function cached(purpose, keyParts, compute) {
  const cache_key = sha256(`${purpose}:${JSON.stringify(keyParts)}`);
  const hit = await db('ai_cache').where({ cache_key }).first();
  if (hit) return JSON.parse(hit.value);
  const value = await compute();
  const row = { cache_key, purpose, value: JSON.stringify(value) };
  await db('ai_cache').insert(row).onConflict('cache_key').merge();
  return value;
}

/**
 * Streaming chat completion (SSE from MiniMax). Calls onDelta(text) for each content chunk.
 * Reasoning arrives in delta.reasoning_content and is ignored. Returns the full text.
 */
export async function chatStream({ purpose, messages, maxTokens = 1500, effort, onDelta, signal, model }) {
  if (!aiEnabled()) throw new AiError('ระบบ AI ยังไม่พร้อมใช้งาน (ผู้ดูแลยังไม่ได้ตั้งค่า MINIMAX_API_KEY)', { code: 'ai_disabled', status: 503 });
  if ((await tokensUsedToday()) >= config.minimax.dailyTokenBudget) throw new AiError('ใช้ AI ครบงบประมาณของวันนี้แล้ว', { code: 'ai_budget', status: 429 });
  const started = Date.now();
  let usage = {};
  let full = '';
  try {
    const res = await fetch(`${config.minimax.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.minimax.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: model || config.minimax.model, messages, stream: true, stream_options: { include_usage: true },
        max_completion_tokens: maxTokens, reasoning_effort: effort || config.minimax.reasoningEffort,
      }),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(120_000)]) : AbortSignal.timeout(120_000),
    });
    if (!res.ok || !res.body) {
      const j = await res.json().catch(() => ({}));
      throw new AiError(`MiniMax: ${j?.base_resp?.status_msg || j?.error?.message || `HTTP ${res.status}`}`);
    }
    const decoder = new TextDecoder();
    let buf = '';
    let raw = '';
    for await (const chunk of res.body) {
      buf += decoder.decode(chunk, { stream: true });
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (!data || data === '[DONE]') continue;
        let json;
        try { json = JSON.parse(data); } catch { continue; }
        if (json.base_resp && json.base_resp.status_code) throw new AiError(`MiniMax: ${json.base_resp.status_msg}`);
        if (json.usage) usage = json.usage;
        const piece = json.choices?.[0]?.delta?.content || '';
        if (!piece) continue;
        raw += piece;
        // Defensive: hide <think>…</think> if reasoning ever arrives inside content.
        let visible = raw.replace(/<think>[\s\S]*?<\/think>/gi, '');
        const open = visible.search(/<think>/i);
        if (open >= 0) visible = visible.slice(0, open);
        if (visible.length > full.length) { const text = visible.slice(full.length); full = visible; onDelta?.(text); }
      }
    }
    await logUsage({ purpose, model: model || config.minimax.model, ok: true, duration_ms: Date.now() - started, prompt_tokens: usage.prompt_tokens || 0, completion_tokens: usage.completion_tokens || 0, total_tokens: usage.total_tokens || 0 });
    return stripThink(full);
  } catch (e) {
    await logUsage({ purpose, model: config.minimax.model, ok: false, duration_ms: Date.now() - started, error: String(e.message).slice(0, 500) });
    throw e instanceof AiError ? e : new AiError(e.name === 'AbortError' ? 'ยกเลิกแล้ว' : `MiniMax: ${e.message}`);
  }
}
