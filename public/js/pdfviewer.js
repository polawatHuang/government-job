// In-page PDF viewer (PDF.js, same-origin worker). Pages render lazily as they scroll into view.
const LIB = '/vendor/pdfjs/pdf.min.mjs';
const WORKER = '/vendor/pdfjs/pdf.worker.min.mjs';

export async function openPdf(url, { title = 'ประกาศฉบับเต็ม', sourceUrl } = {}) {
  const dlg = document.createElement('dialog');
  dlg.className = 'modal pdf-modal';
  dlg.innerHTML = `
    <div class="pdf-bar">
      <strong class="pdf-title">📄 ${title.replace(/[<>&"]/g, '')}</strong>
      <span class="small muted" id="pdf-count">กำลังโหลด…</span>
      <button class="btn btn--ghost btn--sm btn--icon" data-z="-1" aria-label="ย่อ">－</button>
      <button class="btn btn--ghost btn--sm btn--icon" data-z="1" aria-label="ขยาย">＋</button>
      <a class="btn btn--ghost btn--sm btn--icon" href="${url}" download aria-label="ดาวน์โหลด">⬇</a>
      <button class="btn btn--ghost btn--sm btn--icon" data-close aria-label="ปิด">✕</button>
    </div>
    <div class="pdf-pages" id="pdf-pages"><div class="skel" style="height:70vh;margin:16px"></div></div>`;
  document.body.append(dlg);
  dlg.showModal();
  const close = () => { dlg.close(); dlg.outerHTML = ''; };
  dlg.querySelector('[data-close]').addEventListener('click', close);
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });

  const pagesEl = dlg.querySelector('#pdf-pages');
  try {
    const pdfjs = await import(LIB);
    pdfjs.GlobalWorkerOptions.workerSrc = WORKER;
    const doc = await pdfjs.getDocument({ url, isEvalSupported: false }).promise;
    dlg.querySelector('#pdf-count').textContent = `${doc.numPages} หน้า`;
    let zoom = 1;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const holders = [];
    pagesEl.innerHTML = '';
    for (let n = 1; n <= doc.numPages; n++) {
      const h = document.createElement('div');
      h.className = 'pdf-page';
      h.dataset.n = n;
      h.innerHTML = `<span class="pdf-page__n">${n}</span>`;
      pagesEl.append(h);
      holders.push(h);
    }
    const render = async (h) => {
      const page = await doc.getPage(Number(h.dataset.n));
      const base = page.getViewport({ scale: 1 });
      const width = Math.min(pagesEl.clientWidth - 24, 900) * zoom;
      const vp = page.getViewport({ scale: (width / base.width) * dpr });
      const canvas = document.createElement('canvas');
      canvas.width = vp.width;
      canvas.height = vp.height;
      canvas.style.width = `${vp.width / dpr}px`;
      canvas.style.height = `${vp.height / dpr}px`;
      await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
      h.querySelector('canvas')?.replaceWith(canvas) ?? h.prepend(canvas);
      h.dataset.done = String(zoom);
    };
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting && e.target.dataset.done !== String(zoom)) render(e.target);
    }, { root: pagesEl, rootMargin: '600px 0px' });
    holders.forEach((h) => io.observe(h));
    dlg.querySelectorAll('[data-z]').forEach((b) => b.addEventListener('click', () => {
      zoom = Math.min(2.5, Math.max(0.6, zoom + Number(b.dataset.z) * 0.25));
      holders.forEach((h) => { io.unobserve(h); io.observe(h); });
    }));
  } catch (e) {
    console.warn('pdf viewer', e);
    pagesEl.innerHTML = `<div class="empty"><div class="empty__art">😵‍💫</div><p>เปิดไฟล์ในหน้านี้ไม่ได้ (${String(e.message || e).slice(0, 80)})</p>
      ${sourceUrl ? `<a class="btn btn--primary" href="${sourceUrl}" target="_blank" rel="noopener nofollow">เปิดไฟล์ต้นฉบับจากหน่วยงาน ↗</a>` : ''}</div>`;
  }
}
