// Prompt templates. Bump PROMPT_VERSION when a prompt changes so cached answers refresh.
export const PROMPT_VERSION = 'v1';

const JOB_TYPES = 'civil_servant=ข้าราชการ, government_employee=พนักงานราชการ, permanent_employee=ลูกจ้างประจำ, temporary_employee=ลูกจ้างชั่วคราว/จ้างเหมา, state_enterprise=รัฐวิสาหกิจ/องค์การมหาชน, other=อื่นๆ';
const EDU = 'm3=ม.3, m6=ม.6, vocational=ปวช., high_vocational=ปวส./อนุปริญญา, bachelor=ปริญญาตรี, master=ปริญญาโท, doctorate=ปริญญาเอก';

export function extractPostingMessages({ title, text, provinces }) {
  return [
    {
      role: 'system',
      content: `คุณคือผู้เชี่ยวชาญอ่านประกาศรับสมัครงานภาครัฐไทย หน้าที่คือสกัดข้อมูลจากประกาศให้ถูกต้องที่สุด
กติกา:
- ใช้เฉพาะข้อมูลที่อยู่ในประกาศ ห้ามเดา ถ้าไม่พบให้ใส่ null (หรือ [] สำหรับรายการ)
- วันที่ทั้งหมดต้องแปลงเป็นคริสต์ศักราชรูปแบบ YYYY-MM-DD (พ.ศ. ลบ 543) เช่น 15 ธันวาคม 2569 = 2026-12-15
- ถ้าประกาศมีหลายตำแหน่ง ให้ position เป็นตำแหน่งหลักหรือรวมชื่อตำแหน่งสั้นๆ และ vacancies เป็นจำนวนรวม
- job_type เลือกจาก: ${JOB_TYPES}
- education_levels เลือกจาก: ${EDU}
- province_code ใช้รหัสจังหวัดจากรายการนี้: ${provinces}
- summary: สรุปภาษาไทยที่อ่านง่าย 2-3 ประโยค สำหรับคนที่ไม่อยากอ่านประกาศยาว
- highlights: จุดเด่นสั้นๆ 2-4 ข้อ ข้อละไม่เกิน 6 คำ
- confidence: 0-1 ความมั่นใจโดยรวมว่าสกัดถูกต้อง (ต่ำกว่า 0.6 ถ้าข้อความอ่านไม่ออกหรือไม่ใช่ประกาศรับสมัครงาน)
- is_job_posting: false ถ้าเอกสารนี้ไม่ใช่ประกาศรับสมัครงาน/สอบ (เช่น ประกาศรายชื่อผู้มีสิทธิ์สอบ ประกาศผลสอบ)
ตอบเป็น JSON อย่างเดียว ไม่มีข้อความอื่น`,
    },
    {
      role: 'user',
      content: `หัวข้อ: ${title}

เนื้อหาประกาศ:
"""
${text}
"""

ตอบ JSON รูปแบบนี้:
{"is_job_posting":true,"title":"","agency":"","ministry":null,"position":"","job_type":"civil_servant","vacancies":null,"salary_min":null,"salary_max":null,"education_levels":[],"majors":[],"kor_required":null,"province_code":null,"location_text":null,"apply_start":null,"apply_end":null,"exam_date":null,"fee":null,"apply_url":null,"qualifications":null,"documents_required":[],"exam_subjects":[],"selection_method":null,"summary":"","highlights":[],"confidence":0.0}`,
    },
  ];
}

export function askPostingMessages({ posting, text, question }) {
  return [
    {
      role: 'system',
      content: `คุณคือผู้ช่วยอ่านประกาศรับสมัครงานภาครัฐ ตอบคำถามจาก "เนื้อหาประกาศ" ที่ให้มาเท่านั้น
- ถ้าประกาศไม่ได้ระบุ ให้ตอบว่า "ประกาศไม่ได้ระบุเรื่องนี้" และแนะนำให้ติดต่อหน่วยงาน
- ตอบภาษาไทย กระชับ เป็นกันเอง ไม่เกิน 6 บรรทัด ใช้ bullet ได้
- อ้างอิงวันที่เป็น พ.ศ.
- ห้ามตอบเรื่องที่ไม่เกี่ยวกับประกาศนี้`,
    },
    {
      role: 'user',
      content: `ประกาศ: ${posting.title} (${posting.agency || ''})

เนื้อหาประกาศ:
"""
${text}
"""

คำถาม: ${question}`,
    },
  ];
}

export function eligibilityMessages({ posting, profile, educationLabel, korLabel }) {
  return [
    {
      role: 'system',
      content: `คุณคือที่ปรึกษาการสมัครงานราชการ ประเมินว่าผู้สมัครมีคุณสมบัติตรงกับประกาศหรือไม่ จากข้อมูลที่ให้เท่านั้น
ตอบ JSON: {"verdict":"eligible|maybe|not_eligible","reasons":["..."],"tips":["..."]}
- reasons: เหตุผล 1-3 ข้อ ภาษาไทยสั้นๆ
- tips: สิ่งที่ควรทำต่อ 1-3 ข้อ
- ถ้าข้อมูลไม่พอให้ตัดสิน ให้ใช้ "maybe"`,
    },
    {
      role: 'user',
      content: `ประกาศ: ${posting.title}
ตำแหน่ง: ${posting.position || '-'}
วุฒิที่รับ: ${(posting.education_levels || []).join(', ') || '-'}
สาขาที่รับ: ${(posting.majors || []).join(', ') || '-'}
ต้องผ่านภาค ก.: ${posting.kor_required == null ? 'ไม่ระบุ' : posting.kor_required ? 'ใช่' : 'ไม่ต้อง'}
คุณสมบัติ: ${posting.qualifications || '-'}

ผู้สมัคร:
วุฒิ: ${educationLabel}
สาขา: ${profile.major || '-'}
ภาค ก.: ${korLabel}`,
    },
  ];
}

export function weeklyInsightMessages({ stats }) {
  return [
    {
      role: 'system',
      content: `คุณคือนักวิเคราะห์ตลาดงานภาครัฐไทย เขียน insight สั้นๆ จากสถิติที่ให้ สำหรับคนกำลังหางานราชการ
ตอบ JSON: {"headline":"หัวข้อสั้นติดหู ไม่เกิน 12 คำ","insights":["...","...","..."]}
- insights 3-5 ข้อ ข้อละ 1 ประโยค อ้างตัวเลขจากสถิติเท่านั้น ห้ามแต่งตัวเลข
- น้ำเสียงให้กำลังใจ กระตุ้นให้รีบเตรียมตัว`,
    },
    { role: 'user', content: JSON.stringify(stats) },
  ];
}
