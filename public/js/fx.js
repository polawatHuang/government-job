// Global interaction effects in the spirit of 21st.dev components, in plain JS:
// 3D tilt + glare cards, cursor spotlight, magnetic buttons, split-text headline reveal.
// Everything is skipped for prefers-reduced-motion, and tilt/magnetic are skipped on touch devices.
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const finePointer = matchMedia('(hover: hover) and (pointer: fine)').matches;

const TILT = '.job-card, .feature, .kpi, .mode-card, .story-card, .plan, .fact, .cat, .badge-tile, .mission, .result-hero, .command__hero';
const SPOT = '.card, .glass, .job-card, .story-card, .mode-card, .feature, .kpi, .plan, .cat';
const MAGNET = '.btn--glow, .btn--line, .cta .btn';

// ---------- 3D tilt with glare (pointer devices) ----------
function bindTilt(el) {
  if (el.dataset.fxTilt) return;
  el.dataset.fxTilt = '1';
  el.classList.add('fx-tilt');
  const max = el.matches('.result-hero, .command__hero, .plan') ? 5 : 9;
  let raf = 0;
  el.addEventListener('pointermove', (e) => {
    const r = el.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width;
    const py = (e.clientY - r.top) / r.height;
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      el.style.setProperty('--rx', `${(0.5 - py) * max}deg`);
      el.style.setProperty('--ry', `${(px - 0.5) * max}deg`);
      el.style.setProperty('--gx', `${px * 100}%`);
      el.style.setProperty('--gy', `${py * 100}%`);
      el.classList.add('is-tilting');
    });
  });
  el.addEventListener('pointerleave', () => {
    cancelAnimationFrame(raf);
    el.classList.remove('is-tilting');
    el.style.setProperty('--rx', '0deg');
    el.style.setProperty('--ry', '0deg');
  });
}

// ---------- spotlight border/glow that follows the cursor (one listener for the page) ----------
function spotlight() {
  let raf = 0;
  document.addEventListener('pointermove', (e) => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      const el = e.target.closest?.(SPOT);
      if (!el) return;
      const r = el.getBoundingClientRect();
      el.style.setProperty('--mx', `${e.clientX - r.left}px`);
      el.style.setProperty('--my', `${e.clientY - r.top}px`);
    });
  }, { passive: true });
}

// ---------- magnetic buttons ----------
function bindMagnet(el) {
  if (el.dataset.fxMag) return;
  el.dataset.fxMag = '1';
  el.addEventListener('pointermove', (e) => {
    const r = el.getBoundingClientRect();
    el.style.transform = `translate(${(e.clientX - r.left - r.width / 2) * 0.18}px, ${(e.clientY - r.top - r.height / 2) * 0.28}px)`;
  });
  el.addEventListener('pointerleave', () => { el.style.transform = ''; });
}

// ---------- split-text reveal for big headlines ----------
function splitHeadline(h) {
  if (h.dataset.fxSplit) return;
  h.dataset.fxSplit = '1';
  let i = 0;
  // Split by word clusters (Thai has no spaces, so split on spaces and <br>, keep gradient spans whole).
  const walk = (node) => {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === Node.TEXT_NODE) {
        const frag = document.createDocumentFragment();
        for (const part of child.textContent.split(/(\s+)/)) {
          if (!part) continue;
          if (/^\s+$/.test(part)) { frag.append(part); continue; }
          const s = document.createElement('span');
          s.className = 'fx-word';
          s.style.setProperty('--i', i++);
          s.textContent = part;
          frag.append(s);
        }
        child.replaceWith(frag);
      } else if (child.nodeType === Node.ELEMENT_NODE && child.tagName !== 'BR') {
        child.classList.add('fx-word');
        child.style.setProperty('--i', i++);
      }
    }
  };
  walk(h);
  h.classList.add('fx-split');
}

// ---------- น้องติด in every empty state (emoji becomes a little speech badge) ----------
function mascotEmpty(root = document) {
  root.querySelectorAll?.('.empty__art:not([data-mascot])').forEach((el) => {
    el.dataset.mascot = '1';
    const emoji = el.textContent.trim();
    el.innerHTML = `<img src="/img/mascot.svg" alt="" width="92" height="92" class="mascot-bounce">${emoji ? `<span class="empty__emoji">${emoji}</span>` : ''}`;
  });
}

function scan(root = document) {
  mascotEmpty(root);
  if (finePointer) {
    root.querySelectorAll(TILT).forEach(bindTilt);
    root.querySelectorAll(MAGNET).forEach(bindMagnet);
  }
}

export function initFx() {
  if (reduced) {
    mascotEmpty();
    new MutationObserver(() => mascotEmpty()).observe(document.body, { childList: true, subtree: true });
    return;
  }
  document.documentElement.classList.add('fx-on');
  document.querySelectorAll('.hero h1, .story-head h1, .result-hero h1').forEach(splitHeadline);
  if (finePointer) spotlight();
  scan();
  // Cards are rendered after API calls; pick them up as they appear.
  new MutationObserver((muts) => {
    for (const m of muts) for (const n of m.addedNodes) if (n.nodeType === 1) { scan(n); if (n.matches?.(TILT) && finePointer) bindTilt(n); }
  }).observe(document.body, { childList: true, subtree: true });
}
