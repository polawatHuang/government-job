// npm run tickets:flow / npm run check: ตรวจรูปแบบ ticket และบอกใบที่เริ่มได้
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { canStart, loadChanges } from '../scripts/tickets-flow.js';

const ticket = (id, status, deps = [], title = `งาน ${id}`) => `---\nid: ${id}\ntitle: ${title}\nstatus: ${status}   # todo | doing | done\ndepends_on: [${deps.join(', ')}]\n---\n\n## เป้าหมาย\n`;
function make(files) {
  const root = mkdtempSync(path.join(tmpdir(), 'tickets-'));
  for (const [rel, body] of Object.entries(files)) { const p = path.join(root, rel); mkdirSync(path.dirname(p), { recursive: true }); writeFileSync(p, body); }
  return root;
}

test('ใบที่เริ่มได้ = todo และใบที่ต้องรอเสร็จหมดแล้ว', () => {
  const root = make({
    'room/issues/01-add-rooms.md': ticket('01', 'done'),
    'room/issues/02-book.md': ticket('02', 'todo', ['01']),
    'room/issues/03-no-overlap.md': ticket('03', 'todo', ['02']),
    'room/issues/04-cancel.md': ticket('04', 'todo', ['01']),
    '_template/issues/01-x.md': 'ไม่ถูกนับ',
  });
  const { changes, errors } = loadChanges(root);
  assert.deepEqual(errors, []);
  assert.equal(changes.length, 1);
  assert.deepEqual(canStart(changes[0].tickets).map((t) => t.id), ['02', '04']);
});

test('จับ ticket ที่ผิดรูปแบบได้ทุกแบบ', () => {
  const root = make({
    'a/issues/01-x.md': ticket('01', 'finished'),
    'a/issues/02-y.md': ticket('02', 'todo', ['09']),
    'a/issues/03-z.md': '# ไม่มี front matter',
    'a/issues/05-w.md': ticket('04', 'todo'),
    'b/issues/01-p.md': ticket('01', 'todo', ['02']),
    'b/issues/02-q.md': ticket('02', 'todo', ['01']),
    'c/issues/01-p.md': ticket('01', 'todo'),
    'c/issues/02-q.md': ticket('02', 'done', ['01']),
  });
  const text = loadChanges(root).errors.join('\n');
  assert.match(text, /01-x\.md: status ต้องเป็น/);
  assert.match(text, /02-y\.md: depends_on 09 ไม่มีอยู่/);
  assert.match(text, /03-z\.md: ไม่มี front matter/);
  assert.match(text, /05-w\.md: ชื่อไฟล์ต้องขึ้นต้นด้วย "04-"/);
  assert.match(text, /b: ลำดับงานวนกัน/);
  assert.match(text, /c\/issues\/02-q\.md: done แล้วแต่ 01/);
});

test('ticket จริงใน docs/changes ถูกรูปแบบ', () => {
  assert.deepEqual(loadChanges().errors, []);
});
