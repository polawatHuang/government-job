import { config } from '../config.js';
import { escapeHtml as e } from '../lib/util.js';

export const ASSET_VERSION = '23';

/** Shared <head> + body wrapper used by server-rendered pages (job pages). */
export function pageShell({ title, description, path, body, jsonLd, page = '' }) {
  const url = `${config.appUrl}${path}`;
  return `<!doctype html>
<html lang="th">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${e(title)}</title>
<meta name="description" content="${e(description)}">
<link rel="canonical" href="${e(url)}">
<meta property="og:type" content="article">
<meta property="og:title" content="${e(title)}">
<meta property="og:description" content="${e(description)}">
<meta property="og:url" content="${e(url)}">
<meta property="og:image" content="${e(config.appUrl)}/img/og.svg">
<meta name="theme-color" content="#0b1033">
<link rel="icon" href="/img/logo.svg" type="image/svg+xml">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="apple-touch-icon" href="/img/apple-touch-icon.png">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="สอบติด">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Anuphan:wght@400;500;600;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/css/app.css?v=${ASSET_VERSION}">
${jsonLd ? `<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>` : ''}
</head>
<body data-page="${e(page)}">
<div class="aurora" aria-hidden="true"><span></span><span></span><span></span></div>
<header id="app-header"></header>
<main id="main">${body}</main>
<footer id="app-footer"></footer>
<nav id="app-tabbar" aria-label="เมนูหลัก"></nav>
<script type="module" src="/js/app.js?v=${ASSET_VERSION}"></script>
</body>
</html>`;
}
