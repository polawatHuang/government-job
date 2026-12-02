---
id: 01
title: กันบันทึกซ้ำด้วย Idempotency-Key
status: done
depends_on: []
---

## เป้าหมาย
กดปุ่มซ้ำ หรือเน็ตหลุดแล้วลองใหม่ ต้องไม่สร้างข้อมูลซ้ำ

## เกณฑ์ยอมรับ
- [x] key เดียวกันส่งซ้ำ: ข้อมูล 1 แถว คำตอบที่สองเหมือนคำตอบแรก และมีหัว `Idempotent-Replayed: true`
- [x] ส่งพร้อมกัน 3 คำขอด้วย key เดียวกัน: ข้อมูล 1 แถว
- [x] ใช้ key เดิมกับ body อื่นได้ 422 ส่วน key ผิดรูปแบบได้ 400
- [x] browser: กดซ้ำระหว่างคำขอแรกยังไม่เสร็จ ส่งคำขอเดียว

## การทดสอบ
- `test/idempotency.test.js`
- `test/e2e/exam.e2e.js` (กด "ฝึกทีละข้อ" สองครั้ง)

## ไฟล์
- `db/migrations/20261214_020_idempotency.js`
- `server/middleware/idempotency.js`
- `public/js/lib.js`
