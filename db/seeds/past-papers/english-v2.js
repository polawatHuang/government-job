// English v2 (ป.ตรี style seen in 2567–2569): a dialogue with 5 blanks, and an email/notice with 5 questions.
// แต่งใหม่โดยทีมสอบติด.ไทย
// DIALOGUES: { lines: dialogue text with (1)…(5), blanks: [[choices], answer, explanation] × 5 }
export const DIALOGUES = [
  { lv: 3, lines: 'Officer: Good morning. How can I help you?\nVisitor: Good morning. I\'d like to renew my passport. ___(1)___\nOfficer: Yes, we do. Please take a queue number from the machine.\nVisitor: Thank you. ___(2)___\nOfficer: About twenty minutes today. It\'s not very busy.\nVisitor: Great. Do I need to fill in a form?\nOfficer: ___(3)___ You can do it on the tablet at the counter.\nVisitor: I see. By the way, ___(4)___ pay by credit card?\nOfficer: Of course. ___(5)___',
    blanks: [
      [['Do you provide this service here?', 'Where do you live?', 'Is it your passport?', 'Can you renew it for free?'], 0, 'คำตอบ "Yes, we do." ต้องตอบคำถามว่ามีบริการนี้หรือไม่'],
      [['How long is the wait?', 'How old are you?', 'How much is it?', 'How far is it?'], 0, 'คำตอบ "About twenty minutes" ตอบเรื่องระยะเวลารอ'],
      [['No, it\'s all done online now.', 'Yes, I\'m fine.', 'I don\'t know you.', 'You\'re welcome.'], 0, 'ประโยคต่อไปบอกให้กรอกในแท็บเล็ต จึงตอบว่าไม่ต้องกรอกกระดาษ'],
      [['can I', 'did I', 'have I', 'was I'], 0, 'ขออนุญาตทำสิ่งใดใช้ can I'],
      [['We accept all major cards.', 'We don\'t take money.', 'It\'s my card.', 'Cards are expensive.'], 0, 'ยืนยันว่าชำระด้วยบัตรได้'],
    ] },
  { lv: 3, lines: 'Somchai: Hi Jane! ___(1)___\nJane: I\'m great, thanks. I just got back from Chiang Mai.\nSomchai: Really? ___(2)___\nJane: It was amazing. The weather was cool and the food was delicious.\nSomchai: I\'m planning to go there next month. ___(3)___ visiting Doi Inthanon?\nJane: Definitely! But leave early in the morning. ___(4)___\nSomchai: Thanks for the tip. Let\'s have lunch sometime and you can tell me more.\nJane: ___(5)___ How about Friday?',
    blanks: [
      [['How have you been?', 'What is it?', 'Where are you from?', 'Who are you?'], 0, 'คำตอบ "I\'m great, thanks" ตอบการทักทายถามสารทุกข์'],
      [['How was your trip?', 'Why did you go?', 'When did you leave?', 'Who did you meet?'], 0, 'คำตอบบรรยายความประทับใจของการเดินทาง'],
      [['What do you think about', 'I don\'t think', 'I want', 'Do you mind me'], 0, 'ขอความเห็นเรื่องการไปเที่ยว ตามด้วย V-ing'],
      [['The traffic gets heavy later.', 'The mountain closes forever.', 'It\'s too cheap.', 'I don\'t like mornings.'], 0, 'ให้เหตุผลที่ควรออกเช้า'],
      [['That sounds fun!', 'That\'s not possible!', 'Sound weird!', 'What is your reason?'], 0, 'ตอบรับคำชวนอย่างเต็มใจก่อนเสนอวัน'],
    ] },
  { lv: 3, lines: 'Manager: Have you finished the monthly report?\nStaff: Not yet. ___(1)___\nManager: That\'s fine, but I need it by tomorrow afternoon.\nStaff: ___(2)___ I\'ll stay late tonight.\nManager: Don\'t work too hard. ___(3)___\nStaff: Actually, could Somsri check the figures? She\'s good with numbers.\nManager: Good idea. ___(4)___\nStaff: Thank you. I\'ll send it to you as soon as ___(5)___.',
    blanks: [
      [['I\'m still waiting for data from the finance team.', 'I finished it last year.', 'I don\'t like reports.', 'It\'s on holiday.'], 0, 'อธิบายเหตุผลที่ยังทำไม่เสร็จ'],
      [['No problem.', 'Never mind me.', 'You\'re welcome.', 'Bless you.'], 0, 'ตอบรับกำหนดเวลา'],
      [['Do you need any help?', 'Are you hungry?', 'Where is your car?', 'What time is it?'], 0, 'ผู้จัดการเสนอความช่วยเหลือ ประโยคถัดไปขอให้คนช่วยตรวจตัวเลข'],
      [['I\'ll ask her to help you.', 'I\'ll go home now.', 'She is on the phone.', 'Numbers are boring.'], 0, 'ตอบรับข้อเสนอ'],
      [['it is ready', 'it was ready', 'it will be ready', 'it readies'], 0, 'หลัง as soon as ใช้ present simple แม้ความหมายเป็นอนาคต'],
    ] },
  { lv: 3, lines: 'Receptionist: Good afternoon, City Hospital. ___(1)___\nCaller: Hello. I\'d like to make an appointment with a dentist.\nReceptionist: Certainly. ___(2)___\nCaller: My name is Wipa Srisuk.\nReceptionist: Thank you, Ms. Wipa. Is this your first visit?\nCaller: ___(3)___ I came here last year.\nReceptionist: We have an opening on Thursday at 10 a.m. ___(4)___\nCaller: That\'s perfect. ___(5)___\nReceptionist: See you on Thursday.',
    blanks: [
      [['How may I help you?', 'Who are you?', 'What do you want?', 'Why are you calling?'], 0, 'คำทักทายทางโทรศัพท์อย่างสุภาพของพนักงานต้อนรับ'],
      [['May I have your name, please?', 'Where is your tooth?', 'How old is the dentist?', 'Do you like hospitals?'], 0, 'ผู้โทรตอบชื่อ จึงต้องเป็นการขอชื่อ'],
      [['No, it isn\'t.', 'Yes, it is.', 'No, I don\'t.', 'Yes, I do.'], 0, 'ถามว่า Is this your first visit? แล้วบอกว่าเคยมาแล้ว จึงตอบ No, it isn\'t.'],
      [['Does that work for you?', 'Do you work here?', 'Is it working?', 'What is your work?'], 0, 'ถามว่าเวลาที่เสนอสะดวกหรือไม่'],
      [['Thank you very much.', 'Sorry to hear that.', 'Congratulations.', 'Same to you.'], 0, 'ขอบคุณก่อนจบการสนทนา'],
    ] },
  { lv: 3, lines: 'Ann: Did you hear about the new training course for staff?\nBen: No, I didn\'t. ___(1)___\nAnn: It\'s about using data to improve public services.\nBen: That sounds useful. ___(2)___\nAnn: It starts on the first of next month and lasts three days.\nBen: ___(3)___ register?\nAnn: You can sign up on the intranet. The deadline is this Friday.\nBen: I\'d better do it today, ___(4)___ I might forget.\nAnn: Good idea. ___(5)___',
    blanks: [
      [['What is it about?', 'Where is it?', 'Who are you?', 'Why not?'], 0, 'คำตอบบอกเนื้อหาของหลักสูตร'],
      [['When does it start?', 'How old is it?', 'Who made it?', 'Is it expensive food?'], 0, 'คำตอบบอกวันเริ่มและระยะเวลา'],
      [['How can I', 'Why should I', 'When did I', 'What do I'], 0, 'ถามวิธีลงทะเบียน คำตอบบอกช่องทางสมัคร'],
      [['otherwise', 'because of', 'although', 'despite'], 0, 'otherwise = มิฉะนั้น เชื่อมกับ "อาจลืม"'],
      [['See you in class!', 'Get well soon!', 'Sorry for your loss!', 'Happy birthday!'], 0, 'ปิดบทสนทนาเกี่ยวกับการเข้าอบรม'],
    ] },
];

// Emails and notices (สไตล์ข้อสอบ 2569: อีเมลของบริษัท/หน่วยงาน) { lv, passage, qs }
export const NOTICES = [
  { lv: 3, passage: 'To: All Staff\nFrom: Human Resources\nSubject: Flexible Working Hours Pilot\n\nDear colleagues,\nFrom 1 March, the department will run a three-month pilot of flexible working hours. Staff may start work at any time between 7.00 and 9.30 a.m., provided they complete eight hours a day. Core hours, when everyone must be available, are 10.00 a.m. to 3.00 p.m. The pilot does not apply to front-desk staff, who will continue their current shifts to ensure public services are not affected. Please inform your supervisor of your chosen start time by 20 February. Questions can be sent to hr@department.example.\nBest regards,\nHuman Resources',
    qs: [
      ['What is the main purpose of this email?', ['To announce a trial of flexible working hours', 'To close the department for three months', 'To hire new front-desk staff', 'To change the salary system'], 0, 'อีเมลแจ้งโครงการนำร่องเวลาทำงานยืดหยุ่น'],
      ['What are "core hours"?', ['Hours when all staff must be available', 'Hours for lunch', 'Overtime hours', 'Hours when the office is closed'], 0, 'อธิบายไว้ว่า when everyone must be available'],
      ['Who is NOT included in the pilot?', ['Front-desk staff', 'Supervisors', 'HR staff', 'New employees'], 0, 'The pilot does not apply to front-desk staff'],
      ['What must staff do by 20 February?', ['Tell their supervisor their start time', 'Send their CV to HR', 'Work eight extra hours', 'Choose a holiday date'], 0, 'inform your supervisor of your chosen start time by 20 February'],
      ['The word "provided" in the email is closest in meaning to ___.', ['on condition that', 'because', 'although', 'until'], 0, 'provided (that) = โดยมีเงื่อนไขว่า'],
    ] },
  { lv: 3, passage: 'NOTICE TO RESIDENTS\n\nWater Supply Interruption\nThe Provincial Waterworks Office will replace old pipes on Rama Road on Saturday, 12 April, from 8.00 a.m. to 6.00 p.m. During this time, homes and shops in Soi 3 to Soi 15 will have no water supply. Residents are advised to store enough water in advance. Water trucks will be parked in front of the community hall from 9.00 a.m. for anyone who needs extra water. Supply is expected to return by 7.00 p.m. at the latest. We apologise for the inconvenience. For more information, call 1662.',
    qs: [
      ['Why will the water supply be stopped?', ['Old pipes will be replaced.', 'There is a drought.', 'Residents did not pay their bills.', 'A new road will be built.'], 0, 'replace old pipes'],
      ['Which area will be affected?', ['Soi 3 to Soi 15 on Rama Road', 'The whole province', 'Only the community hall', 'Soi 1 and Soi 2 only'], 0, 'homes and shops in Soi 3 to Soi 15'],
      ['What are residents advised to do?', ['Store water in advance', 'Leave their homes', 'Call the office every hour', 'Buy new pipes'], 0, 'store enough water in advance'],
      ['Where can people get extra water?', ['In front of the community hall', 'At the waterworks office', 'At the hospital', 'From neighbouring provinces'], 0, 'Water trucks will be parked in front of the community hall'],
      ['The phrase "at the latest" means ___.', ['no later than that time', 'very early', 'maybe never', 'at any time'], 0, 'at the latest = ไม่ช้ากว่าเวลานั้น'],
    ] },
  { lv: 3, passage: 'Subject: Invitation to the Public Hearing on the New Park Project\n\nDear Residents,\nThe Municipality invites you to a public hearing on the proposed riverside park on Sunday, 4 May, at 1.30 p.m. in the Municipal Meeting Room. The project includes walking paths, a children\'s playground and an outdoor exercise area. Before a final decision is made, we would like to hear your opinions, especially about safety, lighting and parking. Those who cannot attend may submit comments through the Municipality\'s website until 10 May. All comments will be summarised and published within 30 days after the hearing.\nYours sincerely,\nThe Mayor',
    qs: [
      ['What is the email mainly about?', ['Inviting residents to give opinions on a park project', 'Announcing that the park is already finished', 'Asking for donations to build a park', 'Closing the riverside area'], 0, 'เชิญประชาชนมาให้ความเห็นต่อโครงการ'],
      ['Which feature is NOT part of the project?', ['A swimming pool', 'Walking paths', 'A children\'s playground', 'An outdoor exercise area'], 0, 'ไม่ได้กล่าวถึงสระว่ายน้ำ'],
      ['How can people who cannot attend take part?', ['Submit comments online by 10 May', 'Call the Mayor at home', 'Send a letter after June', 'They cannot take part'], 0, 'submit comments through the website until 10 May'],
      ['What will happen to the comments?', ['They will be summarised and published within 30 days.', 'They will be kept secret.', 'They will be deleted.', 'Only the Mayor will read them.'], 0, 'summarised and published within 30 days after the hearing'],
      ['This hearing best reflects which principle?', ['Public participation', 'Centralisation of power', 'Cost cutting', 'Secrecy'], 0, 'การรับฟังความคิดเห็นของประชาชน = public participation'],
    ] },
  { lv: 3, passage: 'To: Branch Managers\nFrom: IT Security Team\nSubject: Phishing Emails\n\nWe have noticed an increase in fake emails that appear to come from our bank partners. These messages ask staff to click a link and "verify" their passwords. Please remind your teams of the following: never share passwords by email or phone; check the sender\'s address carefully; and report suspicious messages to it-security@agency.example instead of deleting them, so that we can block similar emails. A short online training session will be compulsory for all staff and must be completed by the end of this month.\nThank you for your cooperation.',
    qs: [
      ['What problem does the email describe?', ['Fake emails asking for passwords', 'Slow internet connection', 'A broken printer', 'A bank closing its branches'], 0, 'fake emails ... verify their passwords'],
      ['What should staff do with a suspicious email?', ['Report it to the IT Security Team', 'Delete it immediately', 'Reply and ask who sent it', 'Forward it to all colleagues'], 0, 'report suspicious messages ... instead of deleting them'],
      ['Why should staff report rather than delete such emails?', ['So that similar emails can be blocked', 'To save storage space', 'To get a reward', 'Because deleting is not allowed by law'], 0, 'so that we can block similar emails'],
      ['Which statement is TRUE according to the email?', ['The online training is compulsory.', 'Staff may share passwords by phone.', 'The training is optional.', 'Only managers must be trained.'], 0, 'compulsory for all staff'],
      ['The word "compulsory" is closest in meaning to ___.', ['required', 'free', 'difficult', 'short'], 0, 'compulsory = ภาคบังคับ'],
    ] },
  { lv: 3, passage: 'Article: Why Short Walks Matter\n\nMany office workers sit for more than eight hours a day. Research suggests that long periods of sitting are linked to back pain, weight gain and poor concentration. The good news is that the solution does not have to be complicated. Experts recommend standing up and walking for two to three minutes every half hour. Such short breaks improve blood circulation and help people return to their tasks with a clearer mind. Some organisations now encourage "walking meetings" for small groups, which combine exercise with discussion. However, experts add that short walks cannot replace regular exercise; they work best as part of a generally active lifestyle.',
    qs: [
      ['What is the main idea of the article?', ['Short, regular walks reduce the harm of sitting for long periods.', 'Office workers should stop working.', 'Walking meetings are a waste of time.', 'Exercise is only for young people.'], 0, 'ทั้งบทความเสนอว่าการเดินสั้น ๆ บ่อย ๆ ช่วยลดผลเสียของการนั่งนาน'],
      ['How often do experts recommend a short walk?', ['Every half hour', 'Once a day', 'Every three hours', 'Once a week'], 0, 'every half hour'],
      ['Which is NOT mentioned as a problem of long sitting?', ['Hearing loss', 'Back pain', 'Weight gain', 'Poor concentration'], 0, 'ไม่ได้กล่าวถึงปัญหาการได้ยิน'],
      ['What do the experts say about short walks and regular exercise?', ['Short walks cannot replace regular exercise.', 'Short walks are better than exercise.', 'Exercise is no longer necessary.', 'Walking meetings replace exercise.'], 0, 'short walks cannot replace regular exercise'],
      ['The word "combine" is closest in meaning to ___.', ['join together', 'separate', 'cancel', 'repeat'], 0, 'combine = รวมเข้าด้วยกัน'],
    ] },
];
