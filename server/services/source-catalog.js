// Starter list of official Thai government sites for the one-click nationwide harvest.
// Each becomes an "auto" source: the crawler reads the page, follows the agency's own
// "รับสมัครงาน" section, and (with MiniMax) picks out the individual recruitment notices.
// Admins can add, disable or delete any of them in the แหล่งข้อมูล tab.
import { db } from '../db.js';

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

/** Add catalog sites that are not yet sources (matched by URL). Returns how many were added. */
export async function ensureCatalog() {
  const have = new Set((await db('sources').select('url')).map((r) => r.url));
  const rows = CATALOG.filter(([, url]) => !have.has(url))
    .map(([name, url]) => ({ name, url, type: 'auto', config: JSON.stringify({ catalog: true }), enabled: true }));
  if (rows.length) await db('sources').insert(rows);
  return rows.length;
}
