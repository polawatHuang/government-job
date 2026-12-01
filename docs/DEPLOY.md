# Deploy บน Atom hosting

## แบบ Plesk (Websites & Domains → Node.js)
| ช่อง | ค่าที่ถูกต้อง |
|---|---|
| Node.js Version | 22.x |
| Application Root | โฟลเดอร์ที่ clone repo ไว้ (มี `package.json`, `server/`, `public/`) |
| Document Root | `<application root>/public` |
| Application Startup File | **`app.cjs`** (ไม่ใช่ `app.js` หรือ `server/index.js`: Passenger โหลดด้วย require() จึงต้องใช้ไฟล์ CommonJS ตัวนี้) |
| Application Mode | production |

ขั้นตอน:
1. **Databases** → Add Database (จด host, ชื่อ DB, user, password)
2. สร้างไฟล์ `.env` ใน Application Root (ดู `.env.example`) อย่างน้อย: `NODE_ENV=production`, `APP_URL=https://โดเมน`, `DB_CLIENT=mysql`, `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `SESSION_SECRET`, `SETTINGS_KEY` (หรือใส่ในแท็บ Environment ของ Plesk ซึ่งมีผลเหนือ .env)
3. กด **NPM install**
4. แท็บ **Run Node.js commands**: รัน `run migrate` → `run seed` → `run job:build`
5. กด **Restart App** แล้วเปิดเว็บ สมัครด้วยอีเมลใน `ADMIN_EMAILS` → **Admin → 🔑 ตั้งค่า API** ใส่ key แล้วกดทดสอบทีละบริการ
6. **Scheduled Tasks** (Cron) ของ Plesk: ใช้ node ของ Plesk เช่น `/opt/plesk/node/22/bin/node` (เช็ค path ในหน้า Node.js)
   ```
   cd /var/www/vhosts/<โดเมนหลัก>/<application root> && /opt/plesk/node/22/bin/node jobs/scrape.js && /opt/plesk/node/22/bin/node jobs/build-static.js
   ```
   และ `jobs/notify.js` ทุกชั่วโมง, `jobs/build-static.js` ทุกเช้า

หมายเหตุ:
- ถ้าเซิร์ฟเวอร์ใช้ **MariaDB** (ไม่มี ngram parser) ระบบจะข้ามดัชนี FULLTEXT ภาษาไทยอัตโนมัติ และค้นหาด้วย LIKE แทน (ทำงานได้ แต่ช้ากว่าเมื่อประกาศมีจำนวนมาก) ถ้าเลือกได้ใช้ MySQL 8 ดีกว่า
- ไฟล์ใน `public/` Apache/nginx เสิร์ฟตรง ส่วน `.env` และ `storage/` อยู่นอก Document Root จึงไม่หลุดออกเว็บ

## แบบ cPanel (Setup Node.js App)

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
| Application startup file | `app.cjs` |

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

## ผู้ดูแลระบบ (admin)

- ใส่อีเมลใน `ADMIN_EMAILS` แล้วสมัคร/เข้าสู่ระบบที่ `/auth.html` ตามปกติ ระบบจะพาเข้า `/admin.html`
- ตั้ง/รีเซ็ตรหัสผ่าน admin ด้วย SQL: Run Node.js commands → `run admin:password -- you@example.com`
  (สุ่มรหัสให้ หรือใส่รหัสเองต่อท้าย) แล้วนำ SQL ที่ได้ไปวางใน phpMyAdmin → SQL
  หรือเติม `--apply` เพื่อเขียนลงฐานข้อมูลให้ทันที

## ดึงประกาศทั่วประเทศด้วยปุ่มเดียว

หน้า admin → **🚀 เริ่มดึงประกาศ** ระบบจะ
1. เพิ่มรายชื่อเว็บไซต์หน่วยงานรัฐตั้งต้น (กระทรวง กรม รัฐวิสาหกิจ ~40 แห่ง) เป็นแหล่งข้อมูลแบบ `auto` ถ้ายังไม่มี
2. เข้าแต่ละเว็บ (เคารพ robots.txt) ตามไปหน้า "ข่าวรับสมัครงาน" ของหน่วยงาน แล้วให้ MiniMax คัดลิงก์ที่เป็นประกาศรับสมัครจริง
3. ให้ MiniMax อ่านและสรุปประกาศใหม่ (สูงสุด `HARVEST_AI_LIMIT` ฉบับต่อรอบ ค่าเริ่มต้น 60) ที่ผ่านเกณฑ์จะเผยแพร่ทันที ที่ไม่แน่ใจจะไปอยู่แท็บ "รอตรวจ"

MiniMax ไม่ได้ท่องเว็บเอง ระบบเป็นผู้ดาวน์โหลดหน้าเว็บแล้วส่งให้ AI คัดและอ่าน
บางเว็บปิดกั้นบอท (403) หรือห้ามใน robots.txt จะแสดงเป็น "เว็บที่เข้าไม่ได้" เพิ่มเว็บอื่นได้ที่แท็บ แหล่งข้อมูล (เลือกแบบ "อัตโนมัติด้วย AI" แล้วใส่แค่ URL)
cron `job:scrape` ยังทำงานแบบเดียวกันตามรอบเวลา

## LINE OA + LINE Login + AI ตอบแชท

ตั้งค่าทั้งหมดได้ที่ admin → 🔑 ตั้งค่า API (มีขั้นตอนและปุ่มคัดลอก URL ในการ์ด LINE)
- Webhook URL: `https://โดเมน/webhooks/line` · Callback URL (LINE Login): `https://โดเมน/auth/line/callback`
- ใน LINE OA Manager ปิด "ข้อความตอบกลับอัตโนมัติ" และเปิด Webhook
- น้องติด (MiniMax) ตอบทุกข้อความในแชท 1:1 จำบทสนทนาล่าสุด ดึงประกาศจริงจากระบบมาแสดงเป็นการ์ด Flex ปัดได้ พร้อมปุ่ม quick reply
- ในกลุ่ม: พิมพ์ "น้องติด ..." เพื่อเรียก · พิมพ์ "เริ่มใหม่" เพื่อล้างบทสนทนา
- ผู้ที่เชื่อมบัญชีเว็บแล้วใช้โควตา chatbot ตามแพ็กเกจ ผู้ที่ยังไม่เชื่อมจำกัด `LINE_AI_DAILY_LIMIT` ข้อความ/วัน (ค่าเริ่มต้น 15)
- ปิด AI ตอบแชทได้ด้วย `LINE_AI_REPLY=off`
- **รวมแชต LINE** (admin → 💬 แชท LINE): ทุกแชท 1:1 เก็บไว้ในฐานข้อมูล (ตาราง `line_contacts`, `line_chat_messages`, สูงสุด 2,000 ข้อความต่อคน) แอดมินอ่านและตอบเองได้ เมื่อแอดมินตอบหรือผู้ใช้พิมพ์ "คุยกับเจ้าหน้าที่" AI จะพักในแชทนั้น `LINE_HANDOFF_HOURS` ชั่วโมง (ค่าเริ่มต้น 12, 0 = จนกว่าจะเปิดเอง)
- ข้อความที่แอดมินตอบภายในราว 1 นาทีหลังผู้ใช้ทักใช้ reply token (ฟรี) นอกนั้นส่งแบบ push ซึ่งนับรวมในโควตาข้อความรายเดือนของแพ็กเกจ LINE OA
- นโยบายความเป็นส่วนตัวควรระบุว่าเก็บประวัติแชท LINE เพื่อให้เจ้าหน้าที่ตอบคำถามและดูแลบริการ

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
