---
id: 02
title: หน้าแรก "งานที่ต้องทำ"
status: done
depends_on: [01]
---

## เป้าหมาย
ผู้ดูแลเปิดหลังบ้านแล้วเห็นทันทีว่ามีงานค้างอะไร กดการ์ดเดียวก็ไปถึงงานนั้น และเห็นสถานะระบบสั้นๆ

## เกณฑ์ยอมรับ
- [x] `GET /api/admin/overview` มีฟิลด์ใหม่ (ฟิลด์เดิมยังอยู่ครบ):
  - `todo` นับตามตาราง "นิยามงานค้าง" ใน spec: `postings_review`, `postings_error`, `line_unread`, `line_handoff`, `payments_failed`, `stories_pending`, `stories_verify`, `comments_pending`, `reports_open`, `questions_review`
  - `harvest_last` (สถานะ เวลาเริ่ม และข้อผิดพลาดของรอบดึงประกาศล่าสุด)
  - `billing_enabled`
- [x] สลิปตรวจไม่ผ่านนับเฉพาะ `status = 'pending'`, `attempts > 0`, มี `error` และสร้างไม่เกิน 24 ชั่วโมง
- [x] ผู้ใช้ทั่วไปและผู้ที่ไม่ล็อกอินเรียก `/api/admin/overview` ไม่ได้ (403 / 401)
- [x] หน้า `#home`:
  - การ์ดงานค้างพร้อมตัวเลข กดแล้วไปหน้าที่ตรงกัน (เช่น ประกาศรอตรวจ → `#postings/needs_review`, หลักฐานรอตรวจ → `#community`)
  - การ์ดที่เป็น 0 แสดงแบบจางและบอกว่า "ไม่มีงานค้าง"
  - ถ้าไม่มีงานค้างเลย แสดงข้อความ "วันนี้ไม่มีงานค้าง 🎉"
- [x] สถานะระบบ:
  - AI พร้อม / ยังไม่ตั้งค่า
  - token วันนี้
  - รอบดึงประกาศล่าสุด (เวลา และสำเร็จ/ล้มเหลว พร้อมลิงก์ `#harvest`)
  - ระบบชำระเงินเปิด / ยังไม่ตั้งค่า (ลิงก์ `#settings`)
- [x] ตัวเลข 4 ช่องแบบเดิมด้านบนหายไป (ข้อมูลย้ายมาอยู่ในหน้าแรก)
- [ ] (manual) ลองบนเว็บจริงแล้วตัวเลขตรงกับสิ่งที่เห็นในแต่ละหน้า

## การทดสอบ
- integration `test/admin-overview.test.js`
  - สร้างข้อมูลทุกประเภท (รวมสลิปที่ไม่ควรนับ: ผ่านแล้ว, ยังไม่ส่งสลิป, เกิน 24 ชั่วโมง) แล้วตรวจตัวเลข `todo` ทุกช่อง
  - ตรวจสิทธิ์ 401/403
  - รันทั้ง SQLite และ `npm run test:mysql`
- E2E `test/e2e/admin.e2e.js`
  - การ์ดแสดงตัวเลขตรงกับข้อมูล
  - กดการ์ดแล้วไปหน้าที่ถูก

## ไฟล์ที่น่าจะแตะ
- `server/routes/admin.js` (หรือแยก `server/services/admin-overview.js`)
- `public/js/pages/admin-shell.js`
- `public/css/app.css` (+ เวอร์ชัน)
- `test/admin-overview.test.js`
- `test/e2e/admin.e2e.js`
- `scripts/test-mysql.js` (ถ้าต้องเพิ่มไฟล์เทสต์ในรายการ)

## ผลการทำ
- การนับอยู่ที่ `server/services/admin-overview.js` (`todoCounts`, `harvestLast`)
- `/api/admin/overview` เพิ่มฟิลด์ `todo`, `harvest_last`, `billing_enabled` และฟิลด์เดิมยังอยู่ครบ
- เทสต์:
  - `test/admin-overview.test.js` (ผ่านทั้ง SQLite และ MariaDB และเพิ่มในรายการของ `npm run test:mysql`)
  - `test/e2e/admin.e2e.js` (หน้าแรก 3 ข้อ)
- ตัวเลขแชต LINE บนเมนูยังเป็นสีเดิม (ส้ม) แม้มีคนรอเจ้าหน้าที่ ใบ 03 จะเปลี่ยนเป็นแดงตาม spec
