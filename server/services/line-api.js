// Thin LINE Messaging API client. Docs: https://developers.line.biz/en/reference/messaging-api/
const env = (k, d = '') => process.env[k] ?? d;
export const lineEnabled = () => Boolean(env('LINE_CHANNEL_SECRET') && env('LINE_CHANNEL_ACCESS_TOKEN'));
const auth = () => ({ Authorization: `Bearer ${env('LINE_CHANNEL_ACCESS_TOKEN')}` });

export class LineApiError extends Error {
  constructor(path, status, body) { super(`LINE ${path} HTTP ${status}: ${body.slice(0, 200)}`); this.status = status; }
}

async function lineApi(path, body) {
  const res = await fetch(`https://api.line.me/v2/bot/message/${path}`, {
    method: 'POST',
    headers: { ...auth(), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new LineApiError(path, res.status, await res.text());
}
export const replyMessages = (replyToken, messages) => lineApi('reply', { replyToken, messages: messages.slice(0, 5) });
export const pushMessages = (to, messages) => lineApi('push', { to, messages: messages.slice(0, 5) });

/** "typing…" dots in a 1:1 chat while the AI thinks (best effort). */
export async function showLoading(chatId, seconds = 20) {
  try {
    await fetch('https://api.line.me/v2/bot/chat/loading/start', {
      method: 'POST',
      headers: { ...auth(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ chatId, loadingSeconds: seconds }),
      signal: AbortSignal.timeout(5_000),
    });
  } catch { /* cosmetic only */ }
}

/** { displayName, pictureUrl } of a user who added the OA as a friend, or null. */
export async function getProfile(lineUserId) {
  const res = await fetch(`https://api.line.me/v2/bot/profile/${encodeURIComponent(lineUserId)}`, { headers: auth(), signal: AbortSignal.timeout(5_000) });
  if (!res.ok) return null;
  return res.json();
}

/** Image/video/audio/file a user sent (LINE keeps it for a limited time). Returns the fetch Response. */
export const getContent = (messageId) =>
  fetch(`https://api-data.line.me/v2/bot/message/${encodeURIComponent(messageId)}/content`, { headers: auth(), signal: AbortSignal.timeout(20_000) });
