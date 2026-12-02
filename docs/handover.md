# handover.md — เอกสารส่งมอบงาน

อ่านไฟล์นี้ก่อนรับช่วงงานต่อ (ทั้งคนและ AI) แล้วอ่าน [AGENTS.md](../AGENTS.md)

## สถานะตอนนี้ (ธ.ค. 2569)
- ทำครบ 4 Phase ตาม [MASTER_PROMPT.md](MASTER_PROMPT.md) รายละเอียดฟีเจอร์อยู่ใน [README.md](../README.md)
- ระบบที่ใช้งานอยู่: gro.cipacmeeting.com บน shared hosting (Passenger + MariaDB) วิธี deploy อยู่ที่ [DEPLOY.md](DEPLOY.md)
- เนื้อหาข้อสอบ:
  - แนวข้อสอบตามปี 2559–2570 รวม 16 ชุด ชุดละ 100 ข้อ
  - คลังข้อสอบรายหมวด 18 หมวด
  - สรุปเนื้อหา 12 บท
  - ทั้งหมดแต่งใหม่ ไม่ใช่ข้อสอบจริง
- งานที่ทำตามขั้นตอน docs/changes (เสร็จแล้วทั้งคู่):
  - [project-template-workflow](changes/project-template-workflow/FLOW.md)
  - [admin-dashboard-redesign](changes/admin-dashboard-redesign/FLOW.md) จัดหน้า admin ใหม่: เมนูซ้าย, งานที่ต้องทำ, ตัวเลขงานค้าง, Ctrl+K

## เริ่มบนเครื่องเปล่า
```
npm install
cp .env.example .env          # แก้ DB_CLIENT=sqlite, NODE_ENV=development, ADMIN_EMAILS=อีเมลของคุณ
npm run db:migrate
npm run db:seed -- --demo
npm run dev                   # http://localhost:3000
npm test && npm run check     # ต้องผ่านก่อนเริ่มงาน
```
- สมัครด้วยอีเมลที่อยู่ใน `ADMIN_EMAILS` จะได้สิทธิ์ admin (เปิด `/admin.html`)
- ถ้าไม่ใส่ `MINIMAX_API_KEY` ฟีเจอร์ AI จะปิด แต่ส่วนอื่นใช้ได้
- E2E ต้องมี Chromium ของ Playwright 1.63.0 (`npx playwright install chromium` ครั้งเดียว)

## ทำงานต่ออย่างไร
1. `npm run tickets:flow` ดูว่ามีเรื่องไหนค้างและใบไหนเริ่มได้
2. เรื่องใหม่: `/grilling` → `/to-spec` → `/to-tickets` → `/implement` ทีละใบ
3. งานเล็กหรือบั๊ก: `/tdd` หรือ `/diagnosing-bugs`
4. push ขึ้น GitHub แล้วดูผล CI ในแท็บ Actions

## การตัดสินใจสำคัญที่ผ่านมา
| เรื่อง | ตัดสินใจ | เหตุผล |
|---|---|---|
| ฐานข้อมูล | MySQL/MariaDB บน production และ SQLite ตอนพัฒนา | hosting มีแค่ MySQL ส่วน SQLite ทำให้เทสต์เร็วและไม่ต้องติดตั้ง |
| Frontend | HTML/JS ล้วน ไม่มี build | deploy บน shared hosting ง่าย นักพัฒนาคนเดียวดูแลได้ |
| AI | MiniMax เท่านั้น เรียกจาก server | ข้อกำหนดของเจ้าของโปรเจกต์ คุมงบและ key ได้ |
| ข้อสอบ | แต่งใหม่ทั้งหมด พร้อมตัวตรวจเฉลยอิสระใน test | เลี่ยงปัญหาลิขสิทธิ์ เฉลยต้องถูกและมีคำตอบเดียว |
| ข้อสอบเลิกใช้ | สถานะ `retired` ไม่ลบ | ประวัติการสอบของผู้ใช้ต้องเปิดดูได้ |
| กันบันทึกซ้ำ | Idempotency-Key ทั้งฝั่ง browser และ server | กดซ้ำหรือเน็ตหลุดแล้วไม่เกิดข้อมูลซ้ำ |
| ไม่ทำ | ย้ายไป PostgreSQL/Vite, สลับภาษาไทย/อังกฤษ | ไม่เข้ากับ hosting และผู้ใช้หลักใช้ภาษาไทย (ดู spec ของ project-template-workflow) |

## ข้อจำกัดที่รู้อยู่
- **เนื้อหากฎหมาย**: สรุปและข้อสอบหมวดกฎหมาย (รวมประมวลกฎหมายอาญา ม.147–166) ยังไม่ได้ให้นักกฎหมายตรวจทาน
- **โครงสร้างแนวข้อสอบปี 2570**: เป็นการประมาณจากประกาศที่มี ก.พ. ยังไม่ประกาศสัดส่วนรายหัวข้ออย่างเป็นทางการ
- **MiniMax**: ชื่อโมเดลและ endpoint ตั้งตามเอกสาร แต่ยังไม่ได้ทดสอบกับ API จริงในเทสต์อัตโนมัติ (เทสต์ใช้ตัวจำลอง)
- **job.ocsc.go.th**: เป็น SPA จึงยังไม่มี adapter ดึงประกาศเฉพาะ
- **cache หน้าเว็บ**: ทุกครั้งที่แก้ไฟล์ใน `public/` ต้องเปลี่ยน `VERSION` ใน `public/sw.js` เอง โปรแกรมยังตรวจไม่ได้
- **ตาราง `idempotency_keys`**: ลบแถวที่เกิน 24 ชั่วโมงแบบสุ่ม (ราว 2% ของคำขอ) ถ้าผู้ใช้เยอะมากอาจย้ายไปทำใน cron
