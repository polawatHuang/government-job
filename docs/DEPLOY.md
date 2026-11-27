# Deploy บน Atom hosting (cPanel + Node.js)

> ขั้นตอนนี้อิงจาก cPanel ที่มีเมนู **Setup Node.js App** (Phusion Passenger) ชื่อเมนูอาจต่างกันเล็กน้อยตามแพ็กเกจ
> ก่อนเริ่มให้ตรวจกับผู้ให้บริการว่าแพ็กเกจรองรับ **Node.js 22**, **Cron Jobs** และ **MySQL/MariaDB 5.7+/10.3+** (ต้องใช้ ngram FULLTEXT)

## 1. ฐานข้อมูล
1. cPanel → **MySQL Databases** → สร้าง database + user แล้วให้สิทธิ์ ALL
2. จดชื่อ DB, user, password ไว้ใส่ `.env`

## 2. อัปโหลดโค้ด
- วิธีที่แนะนำ: cPanel → **Git Version Control** → clone repo นี้ไปที่ `~/government-job`
- หรืออัปโหลด zip (ไม่ต้องรวม `node_modules`, `.env`, `storage/`, `dev.sqlite3`)

## 3. สร้าง Node.js App
cPanel → **Setup Node.js App** → Create Application
| ช่อง | ค่า |
|---|---|
| Node.js version | 22.x |
| Application mode | Production |
| Application root | `government-job` |
| Application URL | โดเมนของคุณ |
| Application startup file | `server/index.js` |

กด Create แล้วกด **Run NPM Install** (ติดตั้งเฉพาะ dependencies; `better-sqlite3` เป็น devDependency ไม่ถูกติดตั้ง)

## 4. ตั้งค่า `.env`
สร้างไฟล์ `~/government-job/.env` จาก `.env.example`:
```
NODE_ENV=production
APP_URL=https://โดเมนของคุณ
SESSION_SECRET=<สุ่มยาวๆ>
ADMIN_EMAILS=<อีเมล admin>
DB_CLIENT=mysql
DB_HOST=localhost
DB_USER=...
DB_PASSWORD=...
DB_NAME=...
MINIMAX_API_KEY=...
# Tier/ชำระเงิน (ดู README หัวข้อ "ตั้งค่า Tier และ Slip2Go")
SLIP2GO_API_URL=...
SLIP2GO_SECRET_KEY=...
PROMPTPAY_ID=...
PAYMENT_RECEIVER_ACCOUNT_TYPE=02001
PAYMENT_RECEIVER_ACCOUNT=...
PAYMENT_RECEIVER_NAME_TH=...
# แจ้งเตือน
SMTP_HOST=mail.โดเมนของคุณ
SMTP_PORT=465
SMTP_USER=noreply@โดเมนของคุณ
SMTP_PASS=...
MAIL_FROM=สอบติด.ไทย <noreply@โดเมนของคุณ>
VAPID_PUBLIC_KEY=...   # npm run vapid
VAPID_PRIVATE_KEY=...
LINE_CHANNEL_SECRET=...
LINE_CHANNEL_ACCESS_TOKEN=...
LINE_OA_ID=@...
LINE_LOGIN_CHANNEL_ID=...
LINE_LOGIN_CHANNEL_SECRET=...
SCRAPER_USER_AGENT=GovJobBot/0.1 (+https://โดเมนของคุณ/bot)
```
ห้าม commit `.env`

## 5. สร้างตารางและข้อมูลตั้งต้น
ในหน้า Node.js App จะมีคำสั่ง `source ~/nodevenv/government-job/22/bin/activate && cd ~/government-job` ให้คัดลอกไปรันใน **Terminal** ของ cPanel แล้วรัน:
```bash
npm run migrate
npm run seed        # ไม่ใส่ --demo บน production
npm run job:build
```
แล้วกด **Restart** ที่หน้า Node.js App

## 6. Cron Jobs
cPanel → **Cron Jobs** (เปลี่ยน `USER` เป็นชื่อบัญชี cPanel และเช็ค path ของ node จากหน้า Node.js App)
```
# ดึงประกาศ + AI อ่าน + สร้างหน้า static ทุก 4 ชั่วโมง
0 */4 * * *  cd /home/USER/government-job && /home/USER/nodevenv/government-job/22/bin/node jobs/scrape.js && /home/USER/nodevenv/government-job/22/bin/node jobs/build-static.js >> /home/USER/logs/govjob.log 2>&1

# แจ้งเตือน (ประกาศใหม่, ใกล้ปิดรับ, ใกล้สอบ, เตือน streak ช่วง 18:00-21:00) ทุกชั่วโมง
5 * * * *    cd /home/USER/government-job && /home/USER/nodevenv/government-job/22/bin/node jobs/notify.js >> /home/USER/logs/govjob.log 2>&1

# อัปเดต dashboard/สถานะเปิด-ปิดทุกเช้า 00:10 (เวลาไทย — ตรวจ timezone ของ server)
10 0 * * *   cd /home/USER/government-job && /home/USER/nodevenv/government-job/22/bin/node jobs/build-static.js >> /home/USER/logs/govjob.log 2>&1

# สำรองฐานข้อมูลทุกวัน
30 3 * * *   mysqldump -u DBUSER -p'DBPASS' DBNAME | gzip > /home/USER/backups/govjob-$(date +\%F).sql.gz
```
สคริปต์ cron มี lock ใน DB (`job_locks`) กันรันซ้อน และบันทึกผลใน `cron_runs` ดูได้ที่ admin → "ระบบ & AI"

## อัปเดตเวอร์ชัน
หลัง pull โค้ดใหม่ทุกครั้ง: `npm install --omit=dev && npm run migrate && npm run seed && npm run job:build` แล้วกด Restart
(`npm run seed` ปลอดภัยที่จะรันซ้ำ จะเพิ่มหมวดข้อสอบใหม่โดยไม่ลบข้อมูลเดิม)

## หมายเหตุ Slip2Go และ streaming
- ตั้ง IP whitelist ใน Slip2Go เป็น IP ขาออกของ hosting (ถามผู้ให้บริการ) ถ้าไม่ตรงจะได้ error 401007
- ครูติว AI ส่งคำตอบแบบ stream (Server-Sent Events) ถ้า proxy ของ hosting buffer ไว้ คำตอบจะแสดงทีเดียวตอนจบ (ยังใช้งานได้ แค่ไม่ไหลทีละคำ)

## รูปภาพและพื้นที่เก็บไฟล์
รูปเรื่องเล่าเก็บที่ `STORAGE_DIR` (ค่าเริ่มต้น `./storage`, อยู่นอก public_html) ควรรวมโฟลเดอร์นี้ในการสำรองข้อมูลด้วย:
```
45 3 * * *   tar czf /home/USER/backups/govjob-storage-$(date +\%F).tgz -C /home/USER/government-job storage
```

## 7. ตรวจหลัง deploy
- เปิดหน้าแรก, `/jobs.html`, `/dashboard.html`
- สมัครด้วยอีเมลใน `ADMIN_EMAILS` → `/admin.html` → เพิ่มประกาศจาก URL ทดสอบ 1 ประกาศ
- ส่ง `https://โดเมน/sitemap.xml` ใน Google Search Console

## ข้อจำกัดของ shared hosting
- ไม่มี headless browser: scraper อ่านได้เฉพาะหน้า HTML/RSS/PDF ธรรมดา (เว็บที่เป็น SPA ต้องหา RSS/API สาธารณะ หรือเพิ่มประกาศทาง admin)
- PDF ที่เป็นภาพสแกนอ่านข้อความไม่ได้ ระบบจะส่งเข้าคิว "รอตรวจ"
- ถ้าโตขึ้นจนชน limit ของ CPU/RAM ให้ย้ายไป VPS ได้ทันที (config ทั้งหมดอยู่ใน `.env`)
