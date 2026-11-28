// Image uploads: JPEG only (the browser re-encodes to JPEG first), metadata stripped, stored outside public/.
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.js';
import { randomToken } from '../lib/util.js';

export const MAX_IMAGE_BYTES = 2.5 * 1024 * 1024;
const DIRS = { stories: 'stories', proofs: 'proofs', pdf: 'pdf' };

/**
 * Remove APP1..APP15 segments (EXIF incl. GPS, XMP, IPTC, ICC) and comments from a JPEG.
 * Keeps APP0 (JFIF) and all image data. Returns { buffer, width, height }.
 */
export function stripJpeg(buf) {
  if (buf[0] !== 0xff || buf[1] !== 0xd8) throw new Error('ไม่ใช่ไฟล์ JPEG');
  const out = [buf.subarray(0, 2)];
  let i = 2;
  let width = null;
  let height = null;
  while (i < buf.length) {
    if (buf[i] !== 0xff) throw new Error('ไฟล์ JPEG เสียหาย');
    const marker = buf[i + 1];
    if (marker === 0xd9) { out.push(buf.subarray(i, i + 2)); break; } // EOI
    if (marker === 0xda) { out.push(buf.subarray(i)); break; } // SOS: rest is entropy-coded data
    if (marker >= 0xd0 && marker <= 0xd7) { out.push(buf.subarray(i, i + 2)); i += 2; continue; }
    const len = buf.readUInt16BE(i + 2);
    const seg = buf.subarray(i, i + 2 + len);
    // SOF0..SOF15 (except DHT/JPG/DAC) carry the dimensions.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      height = buf.readUInt16BE(i + 5);
      width = buf.readUInt16BE(i + 7);
    }
    const isAppN = marker >= 0xe1 && marker <= 0xef;
    const isComment = marker === 0xfe;
    if (!isAppN && !isComment) out.push(seg);
    i += 2 + len;
  }
  if (!width || !height) throw new Error('อ่านขนาดรูปไม่ได้');
  return { buffer: Buffer.concat(out), width, height };
}

export function decodeDataUrl(dataUrl) {
  const m = String(dataUrl).match(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/);
  if (!m) throw Object.assign(new Error('รองรับเฉพาะรูป JPEG'), { status: 400 });
  const buf = Buffer.from(m[1], 'base64');
  if (buf.length > MAX_IMAGE_BYTES) throw Object.assign(new Error('รูปใหญ่เกินไป'), { status: 400 });
  return buf;
}

export async function saveImage(dataUrl, kind) {
  const { buffer, width, height } = stripJpeg(decodeDataUrl(dataUrl));
  if (width > 4000 || height > 4000) throw Object.assign(new Error('รูปใหญ่เกินไป'), { status: 400 });
  const dir = path.join(config.storageDir, DIRS[kind]);
  await mkdir(dir, { recursive: true });
  const file = `${randomToken(18)}.jpg`;
  await writeFile(path.join(dir, file), buffer);
  return { file, width, height };
}

const safeName = (file) => /^[A-Za-z0-9_-]+\.jpg$/.test(file);

export async function readImage(kind, file) {
  if (!safeName(file)) return null;
  try { return await readFile(path.join(config.storageDir, DIRS[kind], file)); } catch { return null; }
}

export async function deleteImage(kind, file) {
  if (!file || !safeName(file)) return;
  try { await unlink(path.join(config.storageDir, DIRS[kind], file)); } catch { /* already gone */ }
}

/** Keep a copy of a notice PDF (served to the in-page viewer). */
export async function savePdf(buffer) {
  if (buffer.subarray(0, 5).toString() !== '%PDF-') throw new Error('ไม่ใช่ไฟล์ PDF');
  const dir = path.join(config.storageDir, DIRS.pdf);
  await mkdir(dir, { recursive: true });
  const file = `${randomToken(18)}.pdf`;
  await writeFile(path.join(dir, file), buffer);
  return file;
}
export async function readPdf(file) {
  if (!/^[A-Za-z0-9_-]+\.pdf$/.test(String(file))) return null;
  try { return await readFile(path.join(config.storageDir, DIRS.pdf, file)); } catch { return null; }
}
