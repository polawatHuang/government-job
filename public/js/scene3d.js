// Three.js scenes: hero "glass blob" with orbiting shapes, and a 3D province bar map.
// Loaded on demand; pauses when off-screen or the tab is hidden; static frame for reduced motion.
const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.min.js';
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

let threePromise;
const loadThree = () => (threePromise ||= import(/* @vite-ignore */ THREE_URL));

function webglOk() {
  try { const c = document.createElement('canvas'); return Boolean(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; }
}

const isDark = () => document.documentElement.dataset.theme === 'dark' || (document.documentElement.dataset.theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);

/** Shared render loop that only runs while the container is visible and the tab is active. */
function loop(container, renderer, frame) {
  let visible = true;
  let raf = 0;
  const tick = (t) => { raf = requestAnimationFrame(tick); frame(t / 1000); };
  const start = () => { if (!raf && visible && !document.hidden && !reduced) raf = requestAnimationFrame(tick); };
  const stop = () => { cancelAnimationFrame(raf); raf = 0; };
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) start(); else stop(); }).observe(container);
  document.addEventListener('visibilitychange', () => (document.hidden ? stop() : start()));
  frame(0); // first (and, for reduced motion, only) frame
  start();
  const ro = new ResizeObserver(() => frame(null, true));
  ro.observe(container);
}

// ---------------------------------------------------------------- hero blob
export async function mountHero(container, { compact = false, stage = false } = {}) {
  if (!container || !webglOk()) return;
  const THREE = await loadThree();
  const mobile = innerWidth < 760;
  const renderer = new THREE.WebGLRenderer({ antialias: !mobile, alpha: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, mobile ? 1.5 : 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  container.append(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
  camera.position.set(0, 0, compact ? 9 : 7.5);

  // Lights tuned to the brand gradient (indigo → violet → pink).
  scene.add(new THREE.AmbientLight(0xffffff, isDark() ? 0.35 : 0.7));
  const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(3, 4, 5); scene.add(key);
  const pink = new THREE.PointLight(0xec4899, 40, 20); pink.position.set(-4, -2, 3); scene.add(pink);
  const indigo = new THREE.PointLight(0x6366f1, 50, 20); indigo.position.set(4, 1, 2); scene.add(indigo);
  const teal = new THREE.PointLight(0x22d3ee, 25, 20); teal.position.set(0, -4, -2); scene.add(teal);

  // Main blob: an icosphere whose vertices breathe with layered sine "noise".
  const geo = new THREE.IcosahedronGeometry(1.55, mobile ? 24 : 48);
  const base = geo.attributes.position.array.slice();
  const blob = new THREE.Mesh(geo, new THREE.MeshPhysicalMaterial({
    color: 0x8b5cf6, metalness: 0.15, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.08,
    iridescence: 1, iridescenceIOR: 1.6, sheen: 1, sheenColor: new THREE.Color(0xf0abfc), sheenRoughness: 0.3,
  }));
  scene.add(blob);

  // Orbiting shapes: little "exam" icons as abstract geometry.
  const group = new THREE.Group();
  scene.add(group);
  const palette = [0x6366f1, 0xa855f7, 0xec4899, 0xf59e0b, 0x10b981, 0x22d3ee];
  const shapes = [new THREE.TorusGeometry(0.22, 0.08, 16, 40), new THREE.OctahedronGeometry(0.24), new THREE.BoxGeometry(0.3, 0.3, 0.3), new THREE.SphereGeometry(0.17, 24, 24), new THREE.TetrahedronGeometry(0.26)];
  const orbiters = [];
  const count = compact || mobile ? 9 : 14;
  for (let i = 0; i < count; i++) {
    const m = new THREE.Mesh(shapes[i % shapes.length], new THREE.MeshStandardMaterial({ color: palette[i % palette.length], metalness: 0.35, roughness: 0.25, emissive: palette[i % palette.length], emissiveIntensity: 0.12 }));
    const radius = 2.3 + (i % 4) * 0.45;
    orbiters.push({ m, radius, speed: 0.12 + (i % 5) * 0.05, phase: (i / count) * Math.PI * 2, tilt: (i % 3 - 1) * 0.5, spin: 0.4 + (i % 4) * 0.3 });
    group.add(m);
  }

  // Stage mode (home hero): halo rings and a drifting sparkle field around the blob.
  const rings = [];
  let sparkles = null;
  if (stage) {
    const ringDefs = [[2.35, 0x8b5cf6, 1.15, 0.25], [2.95, 0xec4899, -0.5, -0.35], [3.5, 0x22d3ee, 0.35, 0.9]];
    for (const [r, c, rx, ry] of ringDefs) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.018, 12, 160), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.55 }));
      ring.rotation.set(rx, ry, 0);
      group.add(ring);
      rings.push(ring);
    }
    const n = mobile ? 120 : 260;
    const pts = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const r = 2 + Math.random() * 2.6;
      const th = Math.random() * Math.PI * 2;
      const ph = Math.acos(2 * Math.random() - 1);
      pts.set([r * Math.sin(ph) * Math.cos(th), r * Math.cos(ph) * 0.8, r * Math.sin(ph) * Math.sin(th)], i * 3);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(pts, 3));
    sparkles = new THREE.Points(sg, new THREE.PointsMaterial({ color: isDark() ? 0xf0abfc : 0xa855f7, size: 0.045, transparent: true, opacity: 0.8, depthWrite: false }));
    group.add(sparkles);
  }

  // Pointer parallax (desktop) and scroll drift.
  const target = { x: 0, y: 0 };
  addEventListener('pointermove', (e) => { target.x = (e.clientX / innerWidth - 0.5) * 0.6; target.y = (e.clientY / innerHeight - 0.5) * 0.4; }, { passive: true });

  let size = { w: 0, h: 0 };
  const resize = () => {
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (!w || !h || (w === size.w && h === size.h)) return;
    size = { w, h };
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // Keep the headline readable: blob sits to the right on wide screens, above the text on phones.
    const wide = camera.aspect > 1.15;
    const visibleW = 2 * Math.tan((camera.fov * Math.PI) / 360) * camera.position.z * camera.aspect;
    const visibleH = visibleW / camera.aspect;
    let offsetX = wide ? Math.min(visibleW * 0.35, 4.6) : 0;
    let offsetY = wide ? -visibleH * 0.04 : visibleH * 0.3;
    // Size the blob relative to the visible height so it never gets clipped.
    let scale = Math.min(wide ? 0.62 : 0.5, (visibleH * (wide ? 0.2 : 0.16)) / 1.55);
    if (stage) { offsetX = 0; offsetY = 0; scale = (Math.min(visibleW, visibleH) * 0.46) / 3.6; } // fill its own column
    blob.position.set(offsetX, offsetY, 0);
    blob.scale.setScalar(scale);
    group.position.set(offsetX, offsetY, 0);
    group.scale.setScalar(scale * 1.05);
    if (!stage) camera.position.z = (compact ? 9 : 7.5) * (camera.aspect < 0.8 ? 1.25 : 1);
    camera.updateProjectionMatrix();
  };

  const pos = geo.attributes.position;
  loop(container, renderer, (t, onlyResize) => {
    resize();
    if (onlyResize) { renderer.render(scene, camera); return; }
    const time = t ?? 0;
    for (let i = 0; i < pos.count; i++) {
      const x = base[i * 3], y = base[i * 3 + 1], z = base[i * 3 + 2];
      const n = Math.sin(x * 2.1 + time * 0.9) * 0.07 + Math.sin(y * 2.7 + time * 1.3) * 0.06 + Math.sin(z * 3.1 + time * 0.7) * 0.05;
      pos.setXYZ(i, x * (1 + n), y * (1 + n), z * (1 + n));
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
    blob.rotation.y = time * 0.15 + target.x;
    blob.rotation.x = Math.sin(time * 0.2) * 0.2 + target.y;
    for (const o of orbiters) {
      const a = o.phase + time * o.speed;
      o.m.position.set(Math.cos(a) * o.radius, Math.sin(a * 1.3) * 0.6 + Math.sin(a) * o.tilt, Math.sin(a) * o.radius * 0.55);
      o.m.rotation.x = time * o.spin;
      o.m.rotation.y = time * o.spin * 0.7;
    }
    group.rotation.x = target.y * (stage ? 0.9 : 0.5);
    group.rotation.y = target.x * (stage ? 0.9 : 0.5);
    if (stage) {
      const bob = Math.sin(time * 0.8) * 0.08;
      blob.position.y = bob;
      rings.forEach((r, i) => { r.rotation.z = time * (0.12 + i * 0.05) * (i % 2 ? -1 : 1); });
      if (sparkles) sparkles.rotation.y = time * 0.04;
    }
    camera.position.y = -Math.min(scrollY, 600) * 0.0012;
    renderer.render(scene, camera);
  });
  container.classList.add('is-ready');
}

// ---------------------------------------------------------------- 3D province bar map
/**
 * @param {HTMLElement} container
 * @param {Array<{code,name,lat,lng,count}>} provinces
 */
export async function mountMap3d(container, provinces) {
  if (!container || !webglOk()) return false;
  const THREE = await loadThree();
  const mobile = innerWidth < 760;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, mobile ? 1.5 : 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  container.append(renderer.domElement);
  const tip = document.createElement('div');
  tip.className = 'map3d__tip';
  container.append(tip);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 200);
  scene.add(new THREE.AmbientLight(0xffffff, isDark() ? 0.5 : 0.9));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(-6, 14, 8); scene.add(sun);

  // Project lat/lng onto a flat board centred on Thailand (~13.0N, 101.0E).
  const project = (lat, lng) => [(lng - 101) * 1.0, (lat - 13) * -1.05];
  const max = Math.max(1, ...provinces.map((p) => p.count));

  // Dots for every province (base map), bars where there are openings.
  const dotGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.06, 18);
  const dotMat = new THREE.MeshStandardMaterial({ color: isDark() ? 0x3b3f7a : 0xc7c9f0, roughness: 0.8 });
  const barGeo = new THREE.BoxGeometry(0.34, 1, 0.34);
  barGeo.translate(0, 0.5, 0);
  const lowColor = new THREE.Color(0x6366f1);
  const highColor = new THREE.Color(0xec4899);
  const bars = [];
  const board = new THREE.Group();
  scene.add(board);
  for (const p of provinces) {
    const [x, z] = project(p.lat, p.lng);
    const dot = new THREE.Mesh(dotGeo, dotMat);
    dot.position.set(x, 0, z);
    board.add(dot);
    if (!p.count) continue;
    const k = p.count / max;
    const mat = new THREE.MeshStandardMaterial({ color: lowColor.clone().lerp(highColor, k), emissive: lowColor.clone().lerp(highColor, k), emissiveIntensity: 0.15, roughness: 0.35, metalness: 0.1 });
    const bar = new THREE.Mesh(barGeo, mat);
    bar.position.set(x, 0, z);
    bar.userData = { ...p, height: 0.6 + k * 5.5 };
    bar.scale.y = 0.001;
    board.add(bar);
    bars.push(bar);
  }

  let size = { w: 0, h: 0 };
  const resize = () => {
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (!w || !h || (w === size.w && h === size.h)) return;
    size = { w, h };
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };

  // Drag to rotate (horizontal), pinch-free so vertical scrolling still works on phones.
  let angle = -0.35;
  let dragging = false;
  let lastX = 0;
  let autoRotate = !reduced;
  container.addEventListener('pointerdown', (e) => { dragging = true; lastX = e.clientX; autoRotate = false; });
  addEventListener('pointerup', () => { dragging = false; });
  container.addEventListener('pointermove', (e) => {
    if (dragging) { angle += (e.clientX - lastX) * 0.008; lastX = e.clientX; }
    hover(e);
  });

  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  function hover(e) {
    const r = container.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(bars)[0];
    if (hit) {
      const d = hit.object.userData;
      tip.textContent = `${d.name}: ${d.count} ประกาศ`;
      tip.style.left = `${e.clientX - r.left}px`;
      tip.style.top = `${e.clientY - r.top}px`;
      tip.style.opacity = '1';
      container.style.cursor = 'pointer';
    } else { tip.style.opacity = '0'; container.style.cursor = dragging ? 'grabbing' : 'grab'; }
  }
  container.addEventListener('click', () => {
    const hit = ray.intersectObjects(bars)[0];
    if (hit) location.href = `/jobs.html?province=${hit.object.userData.code}`;
  });

  let grown = 0;
  loop(container, renderer, (t, onlyResize) => {
    resize();
    if (!onlyResize) {
      const time = t ?? 0;
      if (autoRotate) angle = -0.35 + Math.sin(time * 0.25) * 0.5;
      grown = reduced ? 1 : Math.min(1, grown + 0.025);
      const ease = 1 - (1 - grown) ** 3;
      for (const b of bars) b.scale.y = b.userData.height * ease;
    } else if (reduced) for (const b of bars) b.scale.y = b.userData.height;
    const dist = camera.aspect < 0.9 ? 24 : 19;
    camera.position.set(Math.sin(angle) * dist, 13, Math.cos(angle) * dist);
    camera.lookAt(0, 0, -0.5);
    renderer.render(scene, camera);
  });
  container.classList.add('is-ready');
  return true;
}
