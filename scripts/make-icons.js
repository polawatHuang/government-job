// Generates PWA PNG icons with no image libraries: gradient tile + white check mark, 4x supersampled.
// Usage: node scripts/make-icons.js
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public/img');
const STOPS = [[0x43, 0x38, 0xca], [0x7c, 0x3a, 0xed], [0xdb, 0x27, 0x77]];

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, rgba) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) { raw[y * (size * 4 + 1)] = 0; rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4); }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
const lerp = (a, b, t) => a + (b - a) * t;
function gradient(t) {
  const [i, f] = t < 0.5 ? [0, t / 0.5] : [1, (t - 0.5) / 0.5];
  return STOPS[i].map((c, k) => lerp(c, STOPS[i + 1][k], f));
}
function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}
function draw(size, { maskable }) {
  const ss = 4;
  const rgba = Buffer.alloc(size * size * 4);
  const radius = maskable ? 0 : 0.22;
  const scale = maskable ? 0.62 : 0.78; // keep the mark inside the maskable safe zone
  const stroke = 0.085;
  // Check mark in unit space, centred.
  const A = [0.30, 0.53], B = [0.44, 0.67], C = [0.72, 0.36];
  const map = ([x, y]) => [0.5 + (x - 0.5) * scale / 0.78 * 1.0, 0.5 + (y - 0.5) * scale / 0.78];
  const [a, b, c] = [A, B, C].map(map);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, bl = 0, al = 0;
      for (let sy = 0; sy < ss; sy++) for (let sx = 0; sx < ss; sx++) {
        const u = (x + (sx + 0.5) / ss) / size;
        const v = (y + (sy + 0.5) / ss) / size;
        // Rounded square coverage.
        const qx = Math.max(Math.abs(u - 0.5) - (0.5 - radius), 0);
        const qy = Math.max(Math.abs(v - 0.5) - (0.5 - radius), 0);
        if (radius && Math.hypot(qx, qy) > radius) continue;
        let [cr, cg, cb] = gradient((u + v) / 2);
        const d = Math.min(distToSegment(u, v, ...a, ...b), distToSegment(u, v, ...b, ...c));
        if (d < stroke * scale / 0.78 / 2) { cr = 255; cg = 255; cb = 255; }
        r += cr; g += cg; bl += cb; al += 255;
      }
      const n = ss * ss;
      const i = (y * size + x) * 4;
      const cov = al / n / 255;
      rgba[i] = cov ? r / (al / 255) : 0; rgba[i + 1] = cov ? g / (al / 255) : 0; rgba[i + 2] = cov ? bl / (al / 255) : 0; rgba[i + 3] = Math.round(al / n);
    }
  }
  return png(size, rgba);
}

for (const [name, size, maskable] of [['icon-192.png', 192, false], ['icon-512.png', 512, false], ['icon-maskable-512.png', 512, true], ['apple-touch-icon.png', 180, true]]) {
  writeFileSync(path.join(out, name), draw(size, { maskable }));
  console.log('wrote', name);
}
