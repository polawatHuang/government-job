// Global interaction effects in the spirit of 21st.dev components, in plain JS:
// 3D tilt + glare cards, cursor spotlight, magnetic buttons, split-text headline reveal.
// Everything is skipped for prefers-reduced-motion, and tilt/magnetic are skipped on touch devices.
import { burst, confetti } from './lib.js';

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

// ---------- reading progress line at the top of every page ----------
function scrollProgress() {
  const bar = document.createElement('div');
  bar.className = 'scroll-progress';
  bar.setAttribute('aria-hidden', 'true');
  document.body.append(bar);
  let raf = 0;
  const update = () => {
    const max = document.documentElement.scrollHeight - innerHeight;
    bar.style.transform = `scaleX(${max > 40 ? Math.min(1, scrollY / max) : 0})`;
  };
  addEventListener('scroll', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(update); }, { passive: true });
  addEventListener('resize', update, { passive: true });
  update();
}

// ---------- soft colour aura that trails the cursor (desktop) ----------
function cursorAura() {
  const aura = document.createElement('div');
  aura.className = 'cursor-aura';
  aura.setAttribute('aria-hidden', 'true');
  document.body.append(aura);
  let x = innerWidth / 2, y = innerHeight / 3, tx = x, ty = y, raf = 0;
  const step = () => {
    x += (tx - x) * 0.12;
    y += (ty - y) * 0.12;
    aura.style.transform = `translate(${x}px, ${y}px)`;
    raf = Math.abs(tx - x) + Math.abs(ty - y) > 0.5 ? requestAnimationFrame(step) : 0;
  };
  addEventListener('pointermove', (e) => { tx = e.clientX; ty = e.clientY; aura.classList.add('is-on'); if (!raf) raf = requestAnimationFrame(step); }, { passive: true });
  document.addEventListener('pointerleave', () => aura.classList.remove('is-on'));
}

// ---------- sparkle burst when a primary button is pressed ----------
function buttonSparkles() {
  document.addEventListener('pointerdown', (e) => {
    const b = e.target.closest?.('.btn--primary, .btn--glow');
    if (!b || b.disabled) return;
    const s = document.createElement('span');
    s.className = 'btn-ripple';
    const r = b.getBoundingClientRect();
    s.style.left = `${e.clientX - r.left}px`;
    s.style.top = `${e.clientY - r.top}px`;
    b.append(s);
    setTimeout(() => s.remove(), 650);
  }, { passive: true });
}

// ---------- น้องติด looks toward the cursor ----------
function mascotGaze() {
  let raf = 0;
  addEventListener('pointermove', (e) => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      document.querySelectorAll('.mascot-bounce, .bot-fab img, .auth-card .logo__mark').forEach((m) => {
        const r = m.getBoundingClientRect();
        if (r.bottom < 0 || r.top > innerHeight) return;
        const dx = (e.clientX - (r.left + r.width / 2)) / innerWidth;
        const dy = (e.clientY - (r.top + r.height / 2)) / innerHeight;
        m.style.setProperty('--look-x', `${(dx * 18).toFixed(1)}deg`);
        m.style.setProperty('--look-y', `${(-dy * 14).toFixed(1)}deg`);
      });
    });
  }, { passive: true });
}

// ---------- celebrate right answers and great results wherever they appear ----------
function celebrateOnRender(node) {
  // A just-answered question renders its correct choice with the pop animation (review lists set animation:none).
  node.querySelectorAll?.('.choice.is-correct:not([style])').forEach((c) => {
    if (c.dataset.fxBurst || !c.closest('#qcard')) return;
    c.dataset.fxBurst = '1';
    if (c.parentElement.querySelector('.is-wrong')) return; // only when the user got it right
    requestAnimationFrame(() => burst(c));
  });
  node.querySelectorAll?.('.result-hero .ring').forEach((ring) => {
    if (ring.dataset.fxParty) return;
    ring.dataset.fxParty = '1';
    if (Number(ring.style.getPropertyValue('--p')) >= 60) setTimeout(() => confetti({ count: 140 }), 500);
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
  scrollProgress();
  buttonSparkles();
  if (finePointer) { spotlight(); cursorAura(); mascotGaze(); }
  scan();
  // Cards are rendered after API calls; pick them up as they appear.
  new MutationObserver((muts) => {
    for (const m of muts) {
      if (m.type === 'attributes') { if (m.target.matches('[data-step="done"].is-active') && !m.target.dataset.fxParty) { m.target.dataset.fxParty = '1'; confetti(); } continue; }
      for (const n of m.addedNodes) if (n.nodeType === 1) { scan(n); celebrateOnRender(n); if (n.matches?.(TILT) && finePointer) bindTilt(n); }
    }
  }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
}
