// Small, safe Markdown → HTML for admin-written news: ## headings, - / 1. lists, > notes, **bold**, [text](url).
// Everything is escaped first; links only to site paths (/…) or https URLs.
import { escapeHtml as esc } from './util.js';

const inline = (s) => esc(s)
  .replace(/\[([^\]]{1,120})\]\((\/[^)\s]*|https:\/\/[^)\s]+)\)/g, (_, t, u) => `<a href="${u}"${u.startsWith('http') ? ' target="_blank" rel="noopener"' : ''}>${t}</a>`)
  .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');

export function renderMarkdown(text) {
  const out = []; let list = null;
  const close = () => { if (list) { out.push(`</${list}>`); list = null; } };
  for (const raw of String(text || '').split('\n')) {
    const line = raw.trimEnd();
    let m;
    if ((m = line.match(/^#{2,3}\s+(.*)/))) { close(); out.push(`<h2>${inline(m[1])}</h2>`); continue; }
    if ((m = line.match(/^>\s?(.*)/))) { close(); out.push(`<p class="news-note">${inline(m[1])}</p>`); continue; }
    const ul = line.match(/^\s*[-•*]\s+(.*)/); const ol = line.match(/^\s*\d+[.)]\s+(.*)/);
    if (ul || ol) { const t = ul ? 'ul' : 'ol'; if (list !== t) { close(); out.push(`<${t}>`); list = t; } out.push(`<li>${inline((ul || ol)[1])}</li>`); continue; }
    close();
    if (line.trim()) out.push(`<p>${inline(line)}</p>`);
  }
  close();
  return out.join('\n');
}
