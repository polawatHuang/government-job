# สอบติด.ไทย (ชื่อชั่วคราว) — แพลตฟอร์มหางานราชการ + AI

เว็บรวมประกาศรับสมัครงานภาครัฐ ให้ AI (MiniMax) อ่านและสรุปประกาศ เช็คคุณสมบัติ และค้นหางานใกล้บ้าน
แผนทั้งหมดอยู่ที่ [docs/MASTER_PROMPT.md](docs/MASTER_PROMPT.md) — ตอนนี้ทำ **Phase 1** เสร็จแล้ว

## Phase 1 มีอะไรบ้าง

| โมดูล | สิ่งที่ทำแล้ว |
|---|---|
| M0 สมาชิก | สมัคร/ล็อกอินด้วยอีเมล, onboarding 4 ขั้น (วุฒิ, สาขา/จังหวัด, ภาค ก., เป้าหมาย), ดาวน์โหลด/ลบข้อมูลตาม PDPA |
| M1 รวบรวมประกาศ | scraper แบบ adapter (HTML/RSS) ที่ตั้งค่าจากหน้า admin, เคารพ robots.txt + หน่วงเวลา, อ่าน PDF, AI สกัดข้อมูลเป็น JSON + ตรวจ schema, ประกาศที่ AI ไม่มั่นใจเข้าคิวตรวจ |
| M2 หน้าประกาศ | pre-render เป็น static HTML (SEO + JobPosting schema), AI สรุป, เช็คคุณสมบัติ (กฎ + AI), ถาม AI จากเนื้อหาประกาศ, checklist เอกสาร, ไทม์ไลน์, เพิ่มลงปฏิทิน (.ics) |
| M3 ค้นหา | ค้นข้อความ + ตัวกรอง (จังหวัด/ภาค/ประเภท/วุฒิ/ภาค ก./เงินเดือน/สถานะ), ใกล้ฉัน (geolocation หรือจังหวัดในโปรไฟล์), มุมมองแผนที่, บันทึกการค้นหา |
| M4 Dashboard | KPI, กราฟรายเดือน/ประเภท, แยกภาค/จังหวัด/กระทรวง, ใกล้ปิดรับ, ปฏิทินสอบ, AI Insight รายสัปดาห์ |
| M10 Admin | เพิ่มประกาศจาก URL/PDF, ตรวจ/แก้/เผยแพร่, จัดการแหล่งข้อมูล, ดูการใช้ token และ cron |

ยังไม่ทำ (Phase ถัดไป): AI Smart Search, คลังข้อสอบ, AI ติวเตอร์, gamification, การแจ้งเตือน, ชุมชนเรื่องเล่า

## เริ่มใช้งานบนเครื่อง

```bash
npm install
cp .env.example .env      # แล้วแก้: DB_CLIENT=sqlite, NODE_ENV=development, ADMIN_EMAILS=อีเมลของคุณ
npm run migrate
npm run seed -- --demo    # --demo = ใส่ประกาศตัวอย่าง (ชื่อขึ้นต้นด้วย [ข้อมูลตัวอย่าง]) ไว้ดูหน้าเว็บ
npm run dev               # http://localhost:3000
```

- สมัครสมาชิกด้วยอีเมลที่อยู่ใน `ADMIN_EMAILS` จะได้สิทธิ์ admin (เข้า `/admin.html`)
- ถ้าไม่ใส่ `MINIMAX_API_KEY` เว็บยังใช้ได้ แต่ฟีเจอร์ AI จะปิด และประกาศใหม่จะค้างสถานะ `pending`

## คำสั่ง

| คำสั่ง | ทำอะไร |
|---|---|
| `npm run job:scrape` | ดึงประกาศใหม่จากทุกแหล่ง แล้วให้ AI อ่าน (ครั้งละ 15 ประกาศ) |
| `npm run job:extract` | ให้ AI อ่านประกาศที่ค้าง (`-- --retry-errors` เพื่อลองตัวที่ error ใหม่) |
| `npm run job:build` | สร้างหน้าประกาศ static, sitemap.xml, dashboard.json |
| `npm test` | unit tests |

## โครงสร้าง

```
public/          หน้าเว็บ static (HTML/CSS/JS) — mobile-first
server/          Express API (routes, services, ai, views)
server/ai/       MiniMax client (ตัวเดียวทั้งระบบ) + prompt templates
jobs/            สคริปต์ cron (รันจบในตัว มี lock กันรันซ้อน)
db/              migrations + seeds
docs/            MASTER_PROMPT.md, DEPLOY.md
```

## เรื่องที่ควรรู้

- **AI ใช้ MiniMax เท่านั้น** ผ่าน OpenAI-compatible endpoint (`/v1/chat/completions`) โมเดลตั้งใน `.env` ค่าเริ่มต้น `MiniMax-M3.1-Flash`
  ตรวจสอบจาก [เอกสาร MiniMax](https://platform.minimax.io/docs/api-reference/text-openai-api) — ยังไม่ได้ทดสอบกับ API จริง (ทดสอบกับ mock server)
- AI ถูกเรียกเฉพาะฝั่ง server, ผลลัพธ์ที่ใช้ร่วมกัน (สรุป, คำตอบที่ถามซ้ำ, insight) ถูก cache ใน DB, มีงบ token รายวัน (`AI_DAILY_TOKEN_BUDGET`) และจำกัด 30 คำถาม/คน/วัน
- **แหล่งข้อมูล**: job.ocsc.go.th เป็นเว็บแบบ SPA (ไม่มี HTML ให้อ่าน) จึงยังไม่ได้ทำ adapter เฉพาะ ใช้วิธีเพิ่มแหล่งข้อมูลที่เป็นหน้า HTML/RSS ของหน่วยงาน หรือวาง URL ประกาศในหน้า admin
- ชื่อแบรนด์ "สอบติด.ไทย" เป็นชื่อชั่วคราว, นโยบายความเป็นส่วนตัวและเงื่อนไขเป็นร่างที่ต้องให้นักกฎหมายตรวจ
