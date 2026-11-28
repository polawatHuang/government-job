// Starter list of official Thai government sites for the one-click nationwide harvest.
// Each becomes an "auto" source: the crawler reads the page, follows the agency's own
// "รับสมัครงาน" section, and (with MiniMax) picks out the individual recruitment notices.
// Admins can add, disable or delete any of them in the แหล่งข้อมูล tab.
import { db } from '../db.js';
import { SAMUT_PRAKAN, SAMUT_PRAKAN_HUB, SAMUT_PRAKAN_PROVINCE } from './catalog-samutprakan.js';

export const CATALOG = [
  // Central job hubs
  ['ศูนย์สรรหาและเลือกสรร สำนักงาน ก.พ.', 'https://job.ocsc.go.th/'],
  ['กรมการจัดหางาน', 'https://www.doe.go.th/'],
  // Ministries
  ['กระทรวงศึกษาธิการ', 'https://www.moe.go.th/'],
  ['กระทรวงมหาดไทย', 'https://www.moi.go.th/'],
  ['กระทรวงการคลัง', 'https://www.mof.go.th/'],
  ['กระทรวงเกษตรและสหกรณ์', 'https://www.moac.go.th/'],
  ['กระทรวงคมนาคม', 'https://www.mot.go.th/'],
  ['กระทรวงการต่างประเทศ', 'https://www.mfa.go.th/'],
  ['กระทรวงสาธารณสุข', 'https://www.moph.go.th/'],
  ['กระทรวงยุติธรรม', 'https://www.moj.go.th/'],
  ['กระทรวงแรงงาน', 'https://www.mol.go.th/'],
  ['กระทรวงพาณิชย์', 'https://www.moc.go.th/'],
  ['กระทรวงอุตสาหกรรม', 'https://www.industry.go.th/'],
  ['กระทรวงทรัพยากรธรรมชาติและสิ่งแวดล้อม', 'https://www.mnre.go.th/'],
  ['กระทรวงการพัฒนาสังคมและความมั่นคงของมนุษย์', 'https://www.m-society.go.th/'],
  ['กระทรวงวัฒนธรรม', 'https://www.m-culture.go.th/'],
  ['กระทรวงการท่องเที่ยวและกีฬา', 'https://www.mots.go.th/'],
  ['กระทรวงดิจิทัลเพื่อเศรษฐกิจและสังคม', 'https://www.mdes.go.th/'],
  ['กระทรวงการอุดมศึกษา วิทยาศาสตร์ วิจัยและนวัตกรรม', 'https://www.mhesi.go.th/'],
  ['กระทรวงพลังงาน', 'https://energy.go.th/'],
  // Departments with frequent recruitment
  ['กรมศุลกากร', 'https://www.customs.go.th/'],
  ['กรมสรรพากร', 'https://www.rd.go.th/'],
  ['กรมบัญชีกลาง', 'https://www.cgd.go.th/'],
  ['กรมส่งเสริมการปกครองท้องถิ่น', 'https://www.dla.go.th/'],
  ['กรมการปกครอง', 'https://www.dopa.go.th/'],
  ['กรมราชทัณฑ์', 'https://www.correct.go.th/'],
  ['กรมสุขภาพจิต', 'https://www.dmh.go.th/'],
  ['สำนักงานตำรวจแห่งชาติ', 'https://www.royalthaipolice.go.th/'],
  ['สำนักงานคณะกรรมการการศึกษาขั้นพื้นฐาน (สพฐ.)', 'https://www.obec.go.th/'],
  ['สำนักงานหลักประกันสุขภาพแห่งชาติ', 'https://www.nhso.go.th/'],
  ['กองทัพเรือ', 'https://www.navy.mi.th/'],
  ['กองทัพอากาศ', 'https://www.rtaf.mi.th/'],
  // State enterprises
  ['การไฟฟ้าฝ่ายผลิตแห่งประเทศไทย', 'https://www.egat.co.th/'],
  ['การไฟฟ้าส่วนภูมิภาค', 'https://www.pea.co.th/'],
  ['การไฟฟ้านครหลวง', 'https://www.mea.or.th/'],
  ['การประปาส่วนภูมิภาค', 'https://www.pwa.co.th/'],
  ['การประปานครหลวง', 'https://www.mwa.co.th/'],
  ['ธนาคารแห่งประเทศไทย', 'https://www.bot.or.th/'],
];

// Crawl order: the Samut Prakan job-news hub first, then every Samut Prakan agency, then the rest.
export const PRIORITY = { hub: 100, samutprakan: 50, national: 0 };

/** Every catalog entry as a source row. */
export function catalogRows() {
  const row = (name, url, priority, province = null, extra = {}) => ({
    name: name.slice(0, 191), url, type: 'auto', enabled: true, priority, province_code: province,
    config: JSON.stringify({ catalog: true, ...extra }),
  });
  return [
    row(SAMUT_PRAKAN_HUB[0], SAMUT_PRAKAN_HUB[1], PRIORITY.hub, SAMUT_PRAKAN_PROVINCE, { group: 'จังหวัดสมุทรปราการ' }),
    ...SAMUT_PRAKAN.map(([name, url, group]) => row(name, url, PRIORITY.samutprakan, SAMUT_PRAKAN_PROVINCE, { group })),
    ...CATALOG.map(([name, url]) => row(name, url, PRIORITY.national)),
  ];
}

/** Add catalog sites that are not yet sources (matched by URL) and keep catalog priorities current. */
export async function ensureCatalog() {
  const existing = new Map((await db('sources').select('id', 'url', 'priority', 'province_code')).map((r) => [r.url, r]));
  const add = [];
  const seen = new Set();
  for (const r of catalogRows()) {
    if (seen.has(r.url)) continue;
    seen.add(r.url);
    const have = existing.get(r.url);
    if (!have) add.push(r);
    else if (have.priority !== r.priority || (r.province_code && have.province_code !== r.province_code)) {
      await db('sources').where({ id: have.id }).update({ priority: r.priority, province_code: r.province_code });
    }
  }
  for (let i = 0; i < add.length; i += 50) await db('sources').insert(add.slice(i, i + 50));
  return add.length;
}
