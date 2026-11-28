// Shared gamification widgets: level, streak, missions, readiness, leaderboard, badges.
import { $, api, esc, md, thDate } from './lib.js';

const MISSION_LINK = {
  answer: '/exam.html#start-practice', correct: '/exam.html#start-practice', review: '/exam.html#start-review',
  tutor: '/tutor.html', view_job: '/jobs.html', save_job: '/jobs.html', boss: '/exam.html#start-mock',
};

export function streakPill(streak) {
  const n = streak?.current || 0;
  const title = streak?.active_today ? 'วันนี้ฝึกแล้ว' : n ? 'ฝึกวันนี้เพื่อรักษา streak' : 'เริ่ม streak วันนี้';
  return `<span class="streak-pill ${streak?.active_today ? '' : 'is-cold'}" title="${title}">🔥 ${n}</span>`;
}

export function levelBar(level) {
  return `<div class="level">
    <div class="level__row"><span class="level__name">Lv.${level.level} ${esc(level.name)}</span><span class="muted">${level.xp.toLocaleString('th-TH')}${level.next ? ` / ${level.next.toLocaleString('th-TH')}` : ''} XP</span></div>
    <div class="progress" style="margin:0"><i style="width:${level.progress}%"></i></div></div>`;
}

export function missionsList(missions) {
  return `<div class="missions">${missions.map((m) => {
    const href = m.key === 'weak_category' ? `/exam.html#start-practice-${m.params.category_id}` : MISSION_LINK[m.key] || '/exam.html';
    return `<a class="mission ${m.done ? 'is-done' : ''}" href="${href}">
      <span class="mission__check">${m.done ? '✓' : ''}</span>
      <span><span class="mission__title">${esc(m.title)}</span>${m.target > 1 ? `<div class="progress"><i style="width:${(m.progress / m.target) * 100}%"></i></div>` : ''}</span>
      <span class="mission__xp">${m.done ? '✔' : `+${m.xp}`}</span></a>`;
  }).join('')}</div>`;
}

export function readinessBlock(r) {
  const tone = r.score >= 80 ? '' : r.score >= 60 ? '' : r.score >= 35 ? 'ring--warn' : 'ring--muted';
  return `<div class="ready-wrap">
    <div class="ring ${tone}" style="--p:${r.score}"><div class="ring__inner"><strong>${r.score}</strong><span>ความพร้อม</span></div></div>
    <div><strong>${esc(r.label)}</strong>${r.confidence === 'low' ? ' <span class="small muted">(ทำข้อสอบเพิ่มเพื่อให้แม่นขึ้น)</span>' : ''}
      <ul>${r.focus.slice(0, 3).map((f) => `<li>${esc(f)}</li>`).join('')}</ul></div></div>`;
}

export function badgesGrid(earned, all) {
  const have = new Map(earned.map((b) => [b.key, b]));
  return `<div class="badges">${Object.entries(all).map(([k, b]) => `<div class="badge-tile ${have.has(k) ? '' : 'is-locked'}" title="${esc(b.desc)}"><span>${b.icon}</span><strong>${esc(b.name)}</strong></div>`).join('')}</div>`;
}

export async function leaderboardBlock(el) {
  let scope = 'all';
  const draw = async () => {
    const lb = await api('/game/leaderboard', { query: { scope } });
    const medal = (n) => ['🥇', '🥈', '🥉'][n - 1] || n;
    el.innerHTML = `<div class="section__head"><h2>🏆 อันดับประจำสัปดาห์</h2>
        <div class="view-toggle">${[['all', 'ทั้งหมด'], ['province', 'จังหวัดฉัน'], ['goal', 'เป้าหมายเดียวกัน']].map(([k, l]) => `<button data-scope="${k}" aria-pressed="${k === scope}">${l}</button>`).join('')}</div></div>
      ${lb.top.length ? `<ol class="lb">${lb.top.map((r) => `<li class="${r.is_me ? 'is-me' : ''}"><span class="lb__rank">${medal(r.rank)}</span><span>${esc(r.name)}</span><strong>${r.xp.toLocaleString('th-TH')} XP</strong></li>`).join('')}</ol>` : '<p class="muted">ยังไม่มีใครเก็บ XP สัปดาห์นี้ เป็นคนแรกเลย!</p>'}
      ${lb.me && !lb.top.some((r) => r.is_me) ? `<ol class="lb" style="margin-top:6px"><li class="is-me"><span class="lb__rank">${lb.me.rank}</span><span>${esc(lb.me.name)}</span><strong>${lb.me.xp} XP</strong></li></ol>` : ''}
      <label class="switch small" style="margin-top:8px"><span>ซ่อนชื่อของฉันในอันดับ</span><input type="checkbox" id="lb-hide" ${lb.hidden ? 'checked' : ''}></label>`;
    el.querySelectorAll('[data-scope]').forEach((b) => b.addEventListener('click', () => { scope = b.dataset.scope; draw(); }));
    $('#lb-hide', el).addEventListener('change', async (e) => { await api('/game/leaderboard/privacy', { method: 'PUT', body: { hidden: e.target.checked } }); });
  };
  await draw();
}

export function studyPlanBlock(p) {
  if (!p?.plan) return '';
  return `<p class="muted small">สร้างเมื่อ ${thDate(String(p.created_at).slice(0, 10))} · ความพร้อมตอนนั้น ${p.readiness}/100${p.exam_date ? ` · วันสอบ ${thDate(p.exam_date)}` : ''}</p>
    <div class="md">${md(p.plan.summary)}</div>
    ${p.plan.weeks.map((w) => `<div class="plan-week"><h3>สัปดาห์ที่ ${w.week}: ${esc(w.theme)}</h3>
      ${w.goals.length ? `<p class="small"><strong>เป้าหมาย:</strong> ${w.goals.map(esc).join(' · ')}</p>` : ''}
      <ul>${w.daily.map((d) => `<li>${esc(d)}</li>`).join('')}</ul></div>`).join('')}
    ${p.plan.tips.length ? `<p class="small"><strong>💡 เคล็ดลับ</strong></p><ul class="bullets small">${p.plan.tips.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}`;
}

export function storyCard(s) {
  const img = s.images[0];
  return `<a class="story-card reveal" href="/story.html?id=${s.id}">
    ${img ? `<div class="story-card__img" style="aspect-ratio:${img.width}/${img.height}"><img src="${img.url}" alt="" loading="lazy"></div>` : '<div class="story-card__img story-card__img--empty">🎉</div>'}
    <div class="story-card__body">
      <div class="chips">${s.verified ? '<span class="chip chip--ok">✓ ยืนยันแล้ว</span>' : ''}<span class="chip">${esc(s.agency)}</span></div>
      <h2 class="story-card__title">${esc(s.title)}</h2>
      <p class="muted small">${esc(s.position)}${s.prep_months ? ` · เตรียมตัว ${s.prep_months} เดือน` : ''}</p>
      <div class="story-card__foot"><span class="small">โดย ${esc(s.author)}</span><span class="small">💜 ${s.cheers}</span></div>
    </div></a>`;
}

// Original encouragement lines, one per day (same for everyone that day).
const CHEERS = [
  'ทุกข้อที่ฝึกวันนี้ คือคะแนนที่เพิ่มขึ้นในวันสอบ 💪',
  'ไม่ต้องเก่งที่สุด แค่เก่งกว่าเมื่อวาน ก็พอแล้ว 🌱',
  'ข้อที่ผิดวันนี้ คือข้อที่จะไม่ผิดอีกในวันจริง ✨',
  'วันละ 10 ข้อ 30 วันก็ 300 ข้อแล้วนะ 🔥',
  'เหนื่อยได้ พักได้ แต่อย่าเพิ่งเลิกนะ 🫶',
  'ตำแหน่งในฝันกำลังรอคนที่เตรียมตัวพร้อม และนั่นคือคุณ 🎯',
  'ความสม่ำเสมอชนะพรสวรรค์เสมอ ค่อยๆ ไปด้วยกัน 🐢',
  'อ่านไม่เข้าใจไม่เป็นไร ถามครูติวได้ตลอด 🤖',
  'วันนี้ทำภารกิจครบ พรุ่งนี้ใจฟู ☀️',
  'คนที่สอบติด ก็เคยเริ่มจากข้อแรกเหมือนกัน 🚀',
  'ใจเย็นๆ อ่านโจทย์ให้จบ คำตอบมักซ่อนอยู่ในนั้น 🔍',
  'ทบทวนข้อผิด 5 นาที คุ้มกว่าอ่านใหม่ 1 ชั่วโมง ⏱️',
  'เชื่อในตัวเองนะ น้องติดเชื่อในคุณ 💜',
  'ก้าวเล็กๆ ทุกวัน พาไปถึงเป้าหมายใหญ่ได้จริง 🏔️',
];
export function dailyCheer() {
  const d = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });
  let h = 0;
  for (const c of d) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return CHEERS[h % CHEERS.length];
}
