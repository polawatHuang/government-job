// Question-bank structure modelled on the ภาค ก. (ก.พ.) syllabus.
// Verify against the latest OCSC exam announcement when the format changes.
export const SUBJECTS = {
  analytic: { name_th: 'ความสามารถในการคิดวิเคราะห์', icon: '🧠' },
  english: { name_th: 'ภาษาอังกฤษ', icon: '🇬🇧' },
  civil: { name_th: 'ความรู้และลักษณะการเป็นข้าราชการที่ดี', icon: '🏛️' },
};

// [slug, subject, name_th, icon, description]
export const CATEGORIES = [
  ['number-series', 'analytic', 'อนุกรม', '🔢', 'หาตัวเลขถัดไปจากรูปแบบของลำดับ'],
  ['math-problems', 'analytic', 'โจทย์คณิตศาสตร์', '➗', 'ร้อยละ อัตราส่วน งาน เวลา ค่าเฉลี่ย'],
  ['data-tables', 'analytic', 'ตารางและข้อมูล', '📊', 'อ่านและวิเคราะห์ข้อมูลจากตาราง'],
  ['language-logic', 'analytic', 'เงื่อนไขทางภาษา', '🧩', 'สรุปความจากข้อความเงื่อนไข'],
  ['symbol-logic', 'analytic', 'เงื่อนไขสัญลักษณ์', '⚖️', 'สรุปความสัมพันธ์จากเครื่องหมาย > < ='],
  ['analogy', 'analytic', 'อุปมาอุปไมย', '🔗', 'หาความสัมพันธ์ของคำคู่ที่สอดคล้องกัน'],
  ['thai-reading', 'analytic', 'การอ่านจับใจความ', '📖', 'หาใจความสำคัญและตีความบทความ'],
  ['thai-usage', 'analytic', 'การใช้ภาษาไทย', '✍️', 'การสะกดคำ การใช้คำ การเรียงประโยค'],
  ['eng-grammar', 'english', 'Grammar', '✏️', 'โครงสร้างประโยคและไวยากรณ์'],
  ['eng-vocab', 'english', 'Vocabulary', '📚', 'ความหมายและการใช้คำศัพท์'],
  ['eng-conversation', 'english', 'Conversation', '💬', 'บทสนทนาในสถานการณ์ต่างๆ'],
  ['eng-reading', 'english', 'Reading', '📰', 'อ่านจับใจความภาษาอังกฤษ'],
  ['civil-admin-law', 'civil', 'พ.ร.บ.ระเบียบบริหารราชการแผ่นดิน', '🏛️', 'โครงสร้างการบริหารราชการ ส่วนกลาง ภูมิภาค ท้องถิ่น'],
  ['civil-good-governance', 'civil', 'พ.ร.ฎ.การบริหารกิจการบ้านเมืองที่ดี', '🤝', 'หลักธรรมาภิบาลในการบริหารราชการ'],
  ['civil-admin-procedure', 'civil', 'พ.ร.บ.วิธีปฏิบัติราชการทางปกครอง', '📜', 'คำสั่งทางปกครอง การพิจารณาทางปกครอง'],
  ['civil-tort', 'civil', 'พ.ร.บ.ความรับผิดทางละเมิดของเจ้าหน้าที่', '⚠️', 'ความรับผิดเมื่อเจ้าหน้าที่ทำละเมิด'],
  ['civil-ethics', 'civil', 'จริยธรรมและการเป็นข้าราชการที่ดี', '🌟', 'ประมวลจริยธรรม คุณธรรม การวางตัว'],
];
