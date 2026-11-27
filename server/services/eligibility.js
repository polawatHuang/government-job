// Rule-based eligibility check (free, instant). AI explanation is layered on top in routes.
export const EDUCATION_LEVELS = {
  m3: { rank: 1, label: 'ม.3' },
  m6: { rank: 2, label: 'ม.6' },
  vocational: { rank: 3, label: 'ปวช.' },
  high_vocational: { rank: 4, label: 'ปวส./อนุปริญญา' },
  bachelor: { rank: 5, label: 'ปริญญาตรี' },
  master: { rank: 6, label: 'ปริญญาโท' },
  doctorate: { rank: 7, label: 'ปริญญาเอก' },
};

export const KOR_STATUS = {
  none: 'ยังไม่ผ่านภาค ก.',
  passed_vocational: 'ผ่านภาค ก. ระดับ ปวช./ปวส.',
  passed_bachelor: 'ผ่านภาค ก. ระดับปริญญาตรี',
  passed_master: 'ผ่านภาค ก. ระดับปริญญาโท',
};

const KOR_RANK = { none: 0, passed_vocational: 1, passed_bachelor: 2, passed_master: 3 };
const ANY_MAJOR = /ทุกสาขา|ไม่จำกัดสาขา|สาขาใดก็ได้/;

/**
 * @returns {{verdict:'eligible'|'maybe'|'not_eligible'|'unknown', reasons:string[]}}
 */
export function checkEligibility(posting, profile) {
  if (!profile?.education_level) return { verdict: 'unknown', reasons: ['กรอกโปรไฟล์ (วุฒิการศึกษา) ก่อนเพื่อเช็คคุณสมบัติ'] };
  const reasons = [];
  let verdict = 'eligible';
  const downgrade = (v) => {
    const order = { eligible: 0, maybe: 1, not_eligible: 2 };
    if (order[v] > order[verdict]) verdict = v;
  };

  const userRank = EDUCATION_LEVELS[profile.education_level]?.rank ?? 0;
  const levels = posting.education_levels || [];
  if (levels.length) {
    const ok = levels.some((l) => EDUCATION_LEVELS[l]?.rank === userRank);
    const higher = levels.every((l) => (EDUCATION_LEVELS[l]?.rank ?? 0) < userRank);
    if (ok) reasons.push(`วุฒิ ${EDUCATION_LEVELS[profile.education_level].label} ตรงกับที่ประกาศรับ`);
    else if (higher) { downgrade('maybe'); reasons.push('วุฒิของคุณสูงกว่าที่ประกาศรับ บางตำแหน่งรับได้ บางตำแหน่งไม่รับ ตรวจสอบประกาศ'); }
    else { downgrade('not_eligible'); reasons.push(`ประกาศรับวุฒิ ${levels.map((l) => EDUCATION_LEVELS[l]?.label || l).join(', ')}`); }
  } else {
    downgrade('maybe');
    reasons.push('ประกาศไม่ได้ระบุวุฒิชัดเจน');
  }

  const majors = posting.majors || [];
  if (majors.length && !majors.some((m) => ANY_MAJOR.test(m))) {
    const mine = (profile.major || '').trim();
    const hit = mine && majors.some((m) => m.includes(mine) || mine.includes(m));
    if (hit) reasons.push(`สาขา ${mine} ตรงกับที่ประกาศรับ`);
    else { downgrade('maybe'); reasons.push(`ประกาศรับสาขา: ${majors.slice(0, 4).join(', ')}${majors.length > 4 ? ' ฯลฯ' : ''}`); }
  }

  if (posting.kor_required) {
    const need = levels.includes('master') ? 3 : levels.includes('bachelor') ? 2 : 1;
    const have = KOR_RANK[profile.kor_status] ?? 0;
    if (have >= need) reasons.push('ผ่านภาค ก. ตามที่ประกาศกำหนด');
    else { downgrade('not_eligible'); reasons.push('ตำแหน่งนี้ต้องผ่านภาค ก. ของ ก.พ. ในระดับที่กำหนด'); }
  }

  return { verdict, reasons };
}
