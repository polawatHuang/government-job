import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkEligibility } from '../server/services/eligibility.js';
import { ExtractionSchema, focusText, jobStatus } from '../server/services/postings.js';
import { parseRobots, isAllowed } from '../server/services/fetcher.js';
import { parseHtmlList, parseRss } from '../server/services/scraper.js';
import { extractJson, stripThink } from '../server/ai/minimax.js';
import { slugify, haversineKm } from '../server/lib/util.js';
import { db } from '../server/db.js';

test.after(() => db.destroy());

test('eligibility: matching degree, major and ภาค ก.', () => {
  const posting = { education_levels: ['bachelor'], majors: ['วิทยาการคอมพิวเตอร์'], kor_required: true };
  const r = checkEligibility(posting, { education_level: 'bachelor', major: 'วิทยาการคอมพิวเตอร์', kor_status: 'passed_bachelor' });
  assert.equal(r.verdict, 'eligible');
});

test('eligibility: missing ภาค ก. is not eligible', () => {
  const posting = { education_levels: ['bachelor'], majors: ['ทุกสาขาวิชา'], kor_required: true };
  assert.equal(checkEligibility(posting, { education_level: 'bachelor', kor_status: 'none' }).verdict, 'not_eligible');
});

test('eligibility: lower degree is not eligible, any-major passes', () => {
  const posting = { education_levels: ['bachelor'], majors: ['ทุกสาขาวิชา'], kor_required: false };
  assert.equal(checkEligibility(posting, { education_level: 'high_vocational', kor_status: 'none' }).verdict, 'not_eligible');
  assert.equal(checkEligibility(posting, { education_level: 'bachelor', major: 'ศิลปะ', kor_status: 'none' }).verdict, 'eligible');
});

test('eligibility: different major is "maybe", no profile is "unknown"', () => {
  const posting = { education_levels: ['bachelor'], majors: ['การบัญชี'], kor_required: false };
  assert.equal(checkEligibility(posting, { education_level: 'bachelor', major: 'ประวัติศาสตร์', kor_status: 'none' }).verdict, 'maybe');
  assert.equal(checkEligibility(posting, null).verdict, 'unknown');
});

test('extraction schema converts Buddhist-era dates and cleans values', () => {
  const r = ExtractionSchema.parse({
    title: ' ประกาศ ', job_type: 'nonsense', apply_end: '2569-12-15', apply_start: '2026-12-01', exam_date: 'ไม่ระบุ',
    salary_min: '15,000 บาท', province_code: 10, education_levels: ['bachelor', 'phd'], confidence: '0.8', apply_url: 'javascript:alert(1)',
  });
  assert.equal(r.apply_end, '2026-12-15');
  assert.equal(r.apply_start, '2026-12-01');
  assert.equal(r.exam_date, null);
  assert.equal(r.salary_min, 15000);
  assert.equal(r.job_type, 'other');
  assert.equal(r.province_code, '10');
  assert.deepEqual(r.education_levels, ['bachelor']);
  assert.equal(r.confidence, 0.8);
  assert.equal(r.apply_url, null);
});

test('an AI answer cut off by the token limit keeps every finished part', () => {
  const full = JSON.stringify({ summary: 'แผน', weeks: [{ week: 1, theme: 'ก', daily: ['x'] }, { week: 2, theme: 'ข', daily: ['y', 'z'] }], tips: ['t'] });
  const r = extractJson(full.slice(0, full.indexOf('"tips"') - 12));
  assert.equal(r.summary, 'แผน');
  assert.equal(r.weeks[0].theme, 'ก');
  assert.throws(() => extractJson('{"summary": "ตัดกลางคำ'));
});

test('long notices are trimmed for the AI but keep the dates and pay lines', () => {
  const long = `ประกาศรับสมัคร ตำแหน่งนักวิชาการ\n${'รายละเอียดทั่วไป\n'.repeat(3000)}รับสมัครตั้งแต่วันที่ 1 ธันวาคม 2569 ถึงวันที่ 15 ธันวาคม 2569\nเงินเดือน 15,000 บาท\n${'แบบฟอร์ม\n'.repeat(3000)}`;
  const short = focusText(long, 14000);
  assert.ok(short.length <= 14100);
  assert.ok(short.startsWith('ประกาศรับสมัคร ตำแหน่งนักวิชาการ'));
  assert.match(short, /ถึงวันที่ 15 ธันวาคม 2569/);
  assert.match(short, /เงินเดือน 15,000 บาท/);
  assert.equal(focusText('สั้นๆ'), 'สั้นๆ');
});

test('jobStatus: upcoming / open / closing / closed', () => {
  const today = '2026-11-27';
  assert.equal(jobStatus({ apply_start: '2026-12-01', apply_end: '2026-12-10' }, today), 'upcoming');
  assert.equal(jobStatus({ apply_start: '2026-11-01', apply_end: '2026-12-10' }, today), 'open');
  assert.equal(jobStatus({ apply_end: '2026-11-29' }, today), 'closing');
  assert.equal(jobStatus({ apply_end: '2026-11-26' }, today), 'closed');
});

test('robots.txt parsing honours the most specific rule', () => {
  const rules = parseRobots('User-agent: *\nDisallow: /private\nAllow: /private/jobs\n\nUser-agent: BadBot\nDisallow: /', 'GovJobBot');
  assert.equal(isAllowed(rules, '/jobs'), true);
  assert.equal(isAllowed(rules, '/private/x'), false);
  assert.equal(isAllowed(rules, '/private/jobs/1'), true);
  assert.deepEqual(parseRobots('User-agency: Bingbot\nDisallow: /'), []); // malformed -> no rules
});

test('robots.txt wildcards and "$" anchors are honoured; "allow only named bots" blocks us', () => {
  const rules = parseRobots('User-agent: *\nDisallow: /*.pdf$\nDisallow: /private\nAllow: /private/jobs', 'GovJobBot');
  assert.equal(isAllowed(rules, '/files/notice.pdf'), false);
  assert.equal(isAllowed(rules, '/private/jobs/1'), true);
  assert.equal(isAllowed(rules, '/news?id=1'), true);
  const named = parseRobots('User-agent: Googlebot\nUser-agent: Bingbot\nAllow: /\n\nUser-Agent: *\nDisallow: /', 'GovJobBot');
  assert.equal(isAllowed(named, '/'), false);
});

test('html list parser keeps recruitment notices only', () => {
  const html = `<ul>
    <li class="n"><a href="/a.pdf">ประกาศรับสมัครสอบแข่งขันเพื่อบรรจุ</a></li>
    <li class="n"><a href="/b">ประกาศรายชื่อผู้มีสิทธิสอบ</a></li>
    <li class="n"><a href="https://x.go.th/c">ข่าวประชาสัมพันธ์ทั่วไป</a></li>
    <li class="n"><a href="/a.pdf">ประกาศรับสมัครสอบแข่งขันเพื่อบรรจุ (ซ้ำ)</a></li></ul>`;
  const items = parseHtmlList(html, 'https://agency.go.th/news/', { itemSelector: 'li.n' });
  assert.deepEqual(items, [{ title: 'ประกาศรับสมัครสอบแข่งขันเพื่อบรรจุ', url: 'https://agency.go.th/a.pdf' }]);
});

test('rss parser', () => {
  const xml = '<rss><channel><item><title>รับสมัครพนักงานราชการ</title><link>https://a.go.th/1</link></item><item><title>อื่นๆ</title><link>https://a.go.th/2</link></item></channel></rss>';
  assert.deepEqual(parseRss(xml, {}), [{ title: 'รับสมัครพนักงานราชการ', url: 'https://a.go.th/1' }]);
});

test('AI JSON extraction handles fences, think blocks and trailing text', () => {
  assert.deepEqual(extractJson('<think>hmm {"x":0}</think>```json\n{"a": "}", "b": [1]}\n```\nเพิ่มเติม'), { a: '}', b: [1] });
  assert.equal(stripThink('<think>x</think> คำตอบ'), 'คำตอบ');
  assert.throws(() => extractJson('ไม่มี JSON'));
});

test('slugify keeps Thai; haversine is sane', () => {
  assert.equal(slugify('นักวิชาการ คอมพิวเตอร์ (ปฏิบัติการ)'), 'นักวิชาการ-คอมพิวเตอร์-ปฏิบัติการ');
  const bkkCnx = haversineKm(13.7563, 100.5018, 18.7883, 98.9853);
  assert.ok(bkkCnx > 570 && bkkCnx < 600, String(bkkCnx));
});
