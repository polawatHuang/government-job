// Admin-reviewed legal references. The tutor and question generator may cite section numbers
// only from approved entries here, instead of relying on the model's memory.
import { db } from '../db.js';

const norm = (s) => String(s || '').toLowerCase();

/** Top approved references whose keywords or law name appear in the text. */
export async function findRefs(text, limit = 3) {
  const t = norm(text);
  if (!t.trim()) return [];
  const rows = await db('legal_refs').where({ status: 'approved' }).select('id', 'law_name', 'section', 'title', 'content', 'keywords', 'source_url');
  return rows
    .map((r) => {
      const words = [r.law_name, ...String(r.keywords || '').split(',')].map((w) => norm(w).trim()).filter((w) => w.length >= 2);
      const score = words.reduce((n, w) => n + (t.includes(w) ? (w === norm(r.law_name) ? 2 : 1) : 0), 0);
      return { ...r, score };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

export const refLabel = (r) => `${r.law_name}${r.section ? ` ${r.section}` : ''}`;

/** Prompt block listing references the model is allowed to cite. */
export function refsPrompt(refs) {
  if (!refs.length) return '';
  return `\nแหล่งอ้างอิงที่ผู้ดูแลตรวจแล้ว (อ้างเลขมาตราได้เฉพาะจากรายการนี้ และระบุว่าอ้างอิงจากข้อไหน):\n${refs.map((r, i) => `[${i + 1}] ${refLabel(r)}: ${r.title}\n${r.content.slice(0, 1200)}`).join('\n\n')}\n`;
}
