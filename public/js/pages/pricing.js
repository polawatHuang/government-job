// Plans, current tier/usage, and PromptPay checkout with slip verification.
import { $, api, esc, getMe, loadScript, money, reveal, thDate, toast } from '../lib.js';

const QR_LIB = 'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js';
const me = await getMe();
const { tiers, features, plans, billing_enabled: billingOn, billing_missing: billingMissing } = await api('/billing/plans');
let mine = me ? await api('/billing/me').catch(() => null) : null;

const limitText = (v) => (v == null ? 'ไม่จำกัด' : `${v} ครั้ง/วัน`);
const featureList = (tier) => Object.entries(features).map(([k, label]) => `<li>${esc(label)}: <strong>${limitText(tiers[tier].limits[k])}</strong></li>`).join('');

function renderPlans() {
  const isPro = mine?.tier === 'pro';
  const proCards = Object.entries(plans).map(([key, p], i) => {
    const perMonth = Math.round((p.price / p.days) * 30);
    return `<article class="plan ${i === 0 ? 'plan--pro' : 'glass'} reveal">
      ${i === 0 ? '<span class="ribbon">⭐ ยอดนิยม</span>' : `<span class="ribbon" style="background:var(--ok)">ประหยัดกว่า · ตกเดือนละ ${money(perMonth)} บาท</span>`}
      <h2>${esc(p.label)}</h2>
      <div class="plan__price">฿${money(p.price)} <small>/ ${p.days} วัน</small></div>
      <ul>
        <li>ฝึกข้อสอบและทบทวนข้อผิด <strong>ไม่จำกัด</strong></li>
        ${featureList('pro')}
        <li>สนับสนุนให้เราพัฒนาข้อสอบใหม่ทุกสัปดาห์</li>
      </ul>
      ${billingOn
    ? `<button class="btn btn--primary btn--glow btn--block" data-buy="${key}">${isPro ? 'ต่ออายุ' : 'อัปเกรดเลย'}</button>`
    : '<button class="btn btn--block" type="button" disabled aria-disabled="true">เปิดให้ชำระเงินเร็วๆ นี้</button>'}
    </article>`;
  }).join('');
  $('#plans').innerHTML = `<article class="plan glass reveal">
      <h2>Free</h2>
      <div class="plan__price">฿0 <small>ตลอดไป</small></div>
      <ul>
        <li>ค้นหางาน แผนที่ dashboard <strong>ไม่จำกัด</strong></li>
        <li>ฝึกข้อสอบและทบทวนข้อผิด <strong>ไม่จำกัด</strong></li>
        ${featureList('free')}
      </ul>
      <a class="btn btn--ghost btn--block" href="${me ? '/exam.html' : '/auth.html?mode=register'}">${me ? (isPro ? 'แพ็กเกจพื้นฐาน' : 'ใช้งานอยู่') : 'สมัครฟรี'}</a>
    </article>${proCards}`;
}

function renderMine() {
  if (!mine) return;
  const box = $('#my-plan');
  box.classList.remove('hidden');
  const usage = Object.entries(features).map(([k, label]) => {
    const limit = mine.limits[k];
    const used = mine.usage[k] || 0;
    return `<div class="usage-row"><span>${esc(label)}</span><strong>${used}${limit == null ? '' : `/${limit}`}</strong>
      ${limit == null ? '' : `<div class="progress"><i style="width:${Math.min(100, (used / limit) * 100)}%"></i></div>`}</div>`;
  }).join('');
  box.innerHTML = `<div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center">
      <h2 style="margin:0">แพ็กเกจของคุณ: ${mine.tier === 'pro' ? '<span class="pro-badge">PRO</span>' : 'Free'}</h2>
      ${mine.subscription ? `<span class="muted small">ใช้ได้ถึง ${thDate(mine.subscription.expires_at.slice(0, 10))}</span>` : ''}
    </div>
    <p class="small muted" style="margin-top:6px">การใช้งานวันนี้ (รีเซ็ตเที่ยงคืน)</p>${usage}
    ${mine.payments.length ? `<details><summary class="small">ประวัติการชำระเงิน</summary><div class="table-wrap" style="margin-top:8px"><table><tbody>${mine.payments.map((p) => `<tr><td>${esc(p.plan_label || p.plan)}</td><td>฿${money(p.amount)}</td><td><span class="chip chip--${p.status === 'paid' ? 'ok' : p.status === 'pending' ? 'info' : 'muted'}">${p.status}</span></td><td class="small muted">${thDate(String(p.paid_at || p.created_at).slice(0, 10))}</td></tr>`).join('')}</tbody></table></div></details>` : ''}`;
}

// ---------- checkout ----------
async function checkout(planKey) {
  if (!me) { location.href = '/auth.html?mode=register&next=/pricing.html'; return; }
  if (!billingOn) { toast('ระบบชำระเงินยังไม่เปิดใช้งาน', 'error'); return; }
  let p;
  try { p = await api('/billing/checkout', { method: 'POST', body: { plan: planKey } }); } catch (e) { toast(e.message, 'error'); return; }
  const box = $('#checkout');
  box.classList.remove('hidden');
  box.innerHTML = `<h2>ชำระเงิน: ${esc(p.plan_label)}</h2>
    <div class="checkout">
      <div class="qr-box">
        <span class="pp-logo">PromptPay · พร้อมเพย์</span>
        <div id="qr" aria-label="QR พร้อมเพย์"></div>
        <strong style="font-size:1.6rem">฿${money(p.amount)}</strong>
        <span class="small">${esc(p.promptpay?.name || '')}</span>
        <span class="small" style="color:#555">สแกนด้วยแอปธนาคาร โอน <b>ยอดตรงตามนี้</b></span>
      </div>
      <div>
        <ol class="bullets" style="margin-bottom:14px">
          <li>สแกน QR และโอน ฿${money(p.amount)} (ห้ามแก้ยอด)</li>
          <li>บันทึกสลิปจากแอปธนาคาร</li>
          <li>อัปโหลดสลิปด้านล่าง ระบบตรวจและเปิด Pro ให้ทันที</li>
        </ol>
        <label class="dropzone" id="drop">
          <input type="file" accept="image/*" id="slip" hidden>
          <span style="font-size:2rem">🧾</span>
          <strong>แตะเพื่อเลือกรูปสลิป</strong>
          <span class="small muted">หรือลากไฟล์มาวาง · JPG/PNG</span>
        </label>
        <p class="form-error" id="slip-error" role="alert"></p>
        <p class="small muted">QR นี้ใช้ได้ 24 ชั่วโมง สลิปหนึ่งใบใช้ได้ครั้งเดียว</p>
      </div>
    </div>`;
  box.scrollIntoView({ behavior: 'smooth', block: 'start' });
  if (p.promptpay) {
    await loadScript(QR_LIB);
    // eslint-disable-next-line no-new
    new window.QRCode($('#qr'), { text: p.promptpay.payload, width: 240, height: 240, correctLevel: window.QRCode.CorrectLevel.M });
  } else {
    $('#qr').innerHTML = '<p>ยังไม่ได้ตั้งค่าพร้อมเพย์</p>';
  }
  const drop = $('#drop');
  const fileInput = $('#slip');
  fileInput.onchange = () => fileInput.files[0] && upload(p, fileInput.files[0]);
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('is-over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('is-over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('is-over'); if (e.dataTransfer.files[0]) upload(p, e.dataTransfer.files[0]); });
}

/** Shrink the slip in the browser (keeps the QR readable, keeps uploads small). */
async function toDataUrl(file) {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.88);
}

async function upload(p, file) {
  const err = $('#slip-error');
  const drop = $('#drop');
  err.textContent = '';
  if (!file.type.startsWith('image/')) { err.textContent = 'กรุณาเลือกไฟล์รูปภาพ'; return; }
  let dataUrl;
  try { dataUrl = await toDataUrl(file); } catch { err.textContent = 'อ่านรูปไม่ได้ ลองไฟล์อื่น'; return; }
  drop.innerHTML = `<img src="${dataUrl}" alt="สลิป"><strong class="ai-badge">กำลังตรวจสลิปกับธนาคาร…</strong>`;
  try {
    const r = await api(`/billing/payments/${p.id}/slip`, { method: 'POST', body: { image: dataUrl } });
    if (r.ok) {
      $('#checkout').innerHTML = `<div class="empty"><div class="empty__art">🎉</div><h2>ยินดีต้อนรับสู่ Pro!</h2><p class="muted">ใช้งานได้ถึง ${thDate((r.expires_at || '').slice(0, 10))}</p><a class="btn btn--primary btn--glow" href="/exam.html">เริ่มติวเต็มที่ →</a></div>`;
      mine = await api('/billing/me');
      renderMine();
      renderPlans();
      reveal();
      return;
    }
    err.textContent = r.message + (r.retryable ? ' (ลองอีกครั้งได้)' : '');
  } catch (e) { err.textContent = e.message; }
  drop.innerHTML = '<span style="font-size:2rem">🧾</span><strong>ลองอัปโหลดสลิปอีกครั้ง</strong>';
  drop.prepend(Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*', hidden: true, id: 'slip', onchange: (ev) => ev.target.files[0] && upload(p, ev.target.files[0]) }));
}

renderPlans();
renderMine();
document.addEventListener('click', (e) => { const b = e.target.closest('[data-buy]'); if (b) checkout(b.dataset.buy); });
if (!billingOn) {
  // ผู้ดูแลเห็นว่าขาดค่าไหน และไปกรอกได้ทันที ส่วนผู้ใช้ทั่วไปเห็นแค่ว่ายังไม่เปิด
  const adminNote = billingMissing?.length
    ? `<div class="card billing-setup" role="note"><strong>สำหรับผู้ดูแลระบบ: ยังเปิดรับชำระเงินไม่ได้ เพราะยังไม่ได้ตั้งค่า</strong>
        <ul>${billingMissing.map((m) => `<li>${esc(m.label)}</li>`).join('')}</ul>
        <a class="btn btn--primary btn--sm" href="/admin.html#settings">ไปที่ ตั้งค่า API</a>
        <p class="small muted">กรอกครบแล้วระบบเปิดให้ชำระเงินทันที ไม่ต้องรีสตาร์ท (ดูวิธีสมัคร Slip2Go ใน README หัวข้อ "ตั้งค่า Tier และ Slip2Go")</p></div>`
    : '';
  $('#plans').insertAdjacentHTML('afterend', `<p class="small muted" style="text-align:center">ระบบชำระเงินจะเปิดให้บริการเร็วๆ นี้</p>${adminNote}`);
}
reveal();
