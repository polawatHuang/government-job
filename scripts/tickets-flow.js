// แผนภาพงาน (FLOW.md) ของทุกเรื่องใน docs/changes/<เรื่อง>/issues/*.md
//   npm run tickets:flow            -> เขียน FLOW.md ของทุกเรื่อง และพิมพ์ว่าใบไหนเริ่มได้เลย
//   npm run tickets:flow -- --check -> ตรวจรูปแบบ ticket อย่างเดียว (ใช้ใน CI) ไม่เขียนไฟล์
//
// ticket หนึ่งใบคือไฟล์ markdown ที่ขึ้นต้นด้วย front matter:
//   ---
//   id: 03
//   title: ห้ามจองซ้อน
//   status: todo        # todo | doing | done
//   depends_on: [01, 02]
//   ---
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const STATUSES = ['todo', 'doing', 'done'];
const ROOT = path.resolve('docs/changes');

function frontMatter(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return null;
  const out = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([a-z_]+):\s*(.*?)\s*(#.*)?$/);
    if (!kv) continue;
    let v = kv[2];
    if (/^\[.*\]$/.test(v)) v = v.slice(1, -1).split(',').map((s) => s.trim()).filter(Boolean);
    out[kv[1]] = v;
  }
  return out;
}

/** อ่านทุกเรื่องและทุก ticket คืน { changes: [{ slug, tickets }], errors: [] } */
export function loadChanges(root = ROOT) {
  const errors = [];
  const changes = [];
  if (!existsSync(root)) return { changes, errors };
  for (const slug of readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('_')).map((d) => d.name).sort()) {
    const dir = path.join(root, slug, 'issues');
    if (!existsSync(dir)) continue;
    const tickets = [];
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.md')).sort()) {
      const where = `docs/changes/${slug}/issues/${file}`;
      const fm = frontMatter(readFileSync(path.join(dir, file), 'utf8'));
      if (!fm) { errors.push(`${where}: ไม่มี front matter (--- id/title/status/depends_on ---)`); continue; }
      const t = { file, where, id: String(fm.id ?? '').padStart(2, '0'), title: fm.title || '', status: fm.status || '', deps: (Array.isArray(fm.depends_on) ? fm.depends_on : []).map((d) => String(d).padStart(2, '0')) };
      if (!/^\d{2,}$/.test(t.id)) errors.push(`${where}: id ต้องเป็นตัวเลข`);
      if (!file.startsWith(`${t.id}-`)) errors.push(`${where}: ชื่อไฟล์ต้องขึ้นต้นด้วย "${t.id}-"`);
      if (!t.title) errors.push(`${where}: ไม่มี title`);
      if (!STATUSES.includes(t.status)) errors.push(`${where}: status ต้องเป็น ${STATUSES.join(' | ')}`);
      tickets.push(t);
    }
    const ids = new Map(tickets.map((t) => [t.id, t]));
    if (ids.size !== tickets.length) errors.push(`docs/changes/${slug}: มี id ซ้ำกัน`);
    for (const t of tickets) {
      for (const d of t.deps) {
        if (!ids.has(d)) errors.push(`${t.where}: depends_on ${d} ไม่มีอยู่`);
        else if (t.status === 'done' && ids.get(d).status !== 'done') errors.push(`${t.where}: done แล้วแต่ ${d} ที่ต้องทำก่อนยังไม่ done`);
      }
    }
    // วงวน: A ต้องรอ B และ B ต้องรอ A
    const state = new Map();
    const visit = (id, trail) => {
      if (state.get(id) === 2 || !ids.has(id)) return;
      if (state.get(id) === 1) { errors.push(`docs/changes/${slug}: ลำดับงานวนกัน ${[...trail, id].join(' → ')}`); return; }
      state.set(id, 1);
      for (const d of ids.get(id).deps) visit(d, [...trail, id]);
      state.set(id, 2);
    };
    for (const t of tickets) visit(t.id, []);
    changes.push({ slug, tickets });
  }
  return { changes, errors };
}

export const canStart = (tickets) => {
  const done = new Set(tickets.filter((t) => t.status === 'done').map((t) => t.id));
  return tickets.filter((t) => t.status === 'todo' && t.deps.every((d) => done.has(d)));
};

function flowMarkdown({ slug, tickets }) {
  const ready = new Set(canStart(tickets).map((t) => t.id));
  const label = (t) => `${t.id} ${t.title}`.replace(/"/g, "'");
  const lines = [
    `# FLOW: ${slug}`,
    '',
    '> ไฟล์นี้สร้างโดย `npm run tickets:flow` อย่าแก้เอง (แก้ที่ไฟล์ ticket แล้วรันใหม่)',
    '',
    `**Can start now:** ${ready.size ? [...ready].join(', ') : '— (ไม่มี)'}`,
    '',
    '```mermaid',
    'flowchart LR',
    ...tickets.map((t) => `  t${t.id}["${label(t)}"]:::${ready.has(t.id) ? 'ready' : t.status}`),
    ...tickets.flatMap((t) => t.deps.map((d) => `  t${d} --> t${t.id}`)),
    '  classDef done fill:#d1fae5,stroke:#059669',
    '  classDef doing fill:#fef3c7,stroke:#d97706',
    '  classDef ready fill:#ede9fe,stroke:#6d28d9,stroke-width:2px',
    '  classDef todo fill:#f3f4f6,stroke:#9ca3af',
    '```',
    '',
    '| ใบ | งาน | สถานะ | ต้องรอ |',
    '|---|---|---|---|',
    ...tickets.map((t) => `| ${t.id} | [${t.title}](issues/${t.file}) | ${ready.has(t.id) ? 'todo · **เริ่มได้เลย**' : t.status} | ${t.deps.join(', ') || '—'} |`),
    '',
  ];
  return lines.join('\n');
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isMain) {
  const { changes, errors } = loadChanges();
  if (errors.length) { console.error(errors.map((e) => `✗ ${e}`).join('\n')); process.exit(1); }
  if (process.argv.includes('--check')) {
    console.log(`ticket ถูกรูปแบบ: ${changes.reduce((n, c) => n + c.tickets.length, 0)} ใบ ใน ${changes.length} เรื่อง`);
  } else {
    for (const c of changes) {
      writeFileSync(path.join(ROOT, c.slug, 'FLOW.md'), flowMarkdown(c));
      const done = c.tickets.filter((t) => t.status === 'done').length;
      const ready = canStart(c.tickets);
      console.log(`${c.slug}: เสร็จ ${done}/${c.tickets.length} · เริ่มได้เลย: ${ready.map((t) => `${t.id} ${t.title}`).join(', ') || '—'}`);
    }
    if (!changes.length) console.log('ยังไม่มีเรื่องใน docs/changes (เริ่มด้วย /grilling แล้ว /to-spec, /to-tickets)');
  }
}
