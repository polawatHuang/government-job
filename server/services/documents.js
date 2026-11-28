// Turn fetched documents (PDF / HTML) into plain text for the AI.
import * as cheerio from 'cheerio';
import { PDFParse } from 'pdf-parse';

export const isPdf = (buffer, contentType = '') =>
  contentType.includes('pdf') || buffer.subarray(0, 5).toString() === '%PDF-';

export async function pdfToText(buffer, { maxPages } = {}) {
  const parser = new PDFParse({ data: new Uint8Array(buffer) });
  try {
    const { text } = await parser.getText(maxPages ? { first: maxPages } : undefined);
    return normalizeText(text);
  } finally {
    await parser.destroy();
  }
}

export function normalizeText(t) {
  return String(t || '')
    .normalize('NFC')
    // Thai PDFs often put stray spaces before vowels/tone marks.
    .replace(/ +([ัิ-ฺ็-๎])/g, '$1')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Main readable text + document links from an HTML page. */
export function htmlToText(html, baseUrl) {
  const $ = cheerio.load(html);
  $('script, style, noscript, nav, footer, header, iframe, form').remove();
  const title = $('h1').first().text().trim() || $('title').text().trim();
  const root = $('article').first().length ? $('article').first() : $('main').first().length ? $('main').first() : $('body');
  const text = normalizeText(root.text().replace(/\s*\n\s*/g, '\n'));
  const pdfLinks = [];
  $('a[href]').each((_, a) => {
    const href = $(a).attr('href');
    try {
      const abs = new URL(href, baseUrl).href;
      if (/\.pdf($|\?)/i.test(abs)) pdfLinks.push({ url: abs, text: $(a).text().trim() });
    } catch { /* bad href */ }
  });
  return { title, text, pdfLinks };
}

/** Scanned PDFs have little extractable text; flag them so admins can review. */
export const looksScanned = (text) => (text || '').replace(/\s/g, '').length < 200;
