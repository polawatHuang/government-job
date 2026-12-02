---
name: implement
description: ลงมือทำ ticket หนึ่งใบของสอบติด.ไทยแบบ test-first ตรวจทั้งโปรเจกต์ ทบทวนโค้ด แล้ว commit และเปลี่ยนสถานะเป็น done ใช้เมื่อผู้ใช้พิมพ์ /implement เท่านั้น
disable-model-invocation: true
argument-hint: <docs/changes/<เรื่อง>/issues/NN-....md>
---

# /implement — ทำทีละ ticket

ทำ **ใบเดียว** ที่ผู้ใช้ระบุ ห้ามทำใบอื่นไปด้วย ถ้าพบสิ่งที่ควรทำนอกใบ ให้จดไว้ในรายงานท้ายงาน

## 0. เตรียม
1. อ่าน AGENTS.md, ticket, spec.md ของเรื่องนั้น และ FLOW.md
2. ตรวจว่าใบที่ต้องรอ (`depends_on`) เป็น `done` ครบแล้ว ถ้าไม่ครบให้หยุดและบอกผู้ใช้
3. เปลี่ยน `status: doing` ใน ticket

## 1. เขียนการทดสอบก่อน
- แปลงเกณฑ์ยอมรับที่ไม่ใช่ (manual) เป็นเทสต์ทีละข้อ
  - logic → `test/<เรื่อง>.test.js` (node:test, ใช้ `useTestDb()` จาก `test/_testdb.js`)
  - หน้าเว็บ → `test/e2e/<เรื่อง>.e2e.js` (ใช้ `startServer()` จาก `test/e2e/_server.js`)
- รันให้เห็นว่า **ล้ม** ด้วยเหตุผลที่ถูก (ไม่ใช่ล้มเพราะ import ผิด)

## 2. เขียนโค้ดจนผ่าน ทีละข้อ
- ทำตาม AGENTS.md:
  - migration ใหม่ (ห้ามแก้ไฟล์เก่า)
  - route ใช้ `ah()` + zod
  - frontend เรียกผ่าน `api()`
  - ข้อความภาษาไทย
  - mobile-first
- แก้ CSS → เพิ่ม ASSET_VERSION และ `?v=` ทุกหน้า และ `VERSION` ใน `public/sw.js`

## 3. รันการตรวจทั้งหมด
```
npm run check
npm test
npm run test:e2e        # ถ้าแตะ public/ หรือ route ที่หน้าเว็บใช้
npm run test:mysql      # ถ้าแตะ SQL / migration
```
ทุกตัวต้องผ่าน ถ้าเทสต์เดิมพัง ให้แก้โค้ด ห้ามแก้เทสต์ให้ผ่านโดยไม่มีเหตุผลที่เขียนไว้

## 4. ทบทวนโค้ดของตัวเอง
อ่าน diff ทั้งหมดอีกรอบ (ใช้ skill code-review ถ้ามี) และหา:
- บั๊ก
- กรณีข้อมูลว่างหรือซ้ำ
- SQL ที่ใช้ได้แค่ SQLite
- ข้อความ error ที่ผู้ใช้อ่านไม่เข้าใจ
- ช่องโหว่สิทธิ์ (ผู้ใช้ A เห็นข้อมูลของ B)
- PDPA

## 5. ปิดงาน
1. ติ๊กเกณฑ์ยอมรับที่ผ่านใน ticket แล้วเปลี่ยน `status: done` (ข้อ manual ปล่อยไว้ให้คนตรวจ)
2. `npm run tickets:flow`
3. อัปเดต README / docs ถ้าพฤติกรรมที่ผู้ใช้เห็นเปลี่ยน
4. commit เดียว ข้อความบอกเลขใบ ว่าเปลี่ยนอะไร และทำไม
5. รายงานผู้ใช้:
   - ทำอะไร
   - ผลการตรวจแต่ละตัว
   - ข้อ (manual) ที่ต้องลองเอง และวิธีลอง (`npm run dev` → หน้าไหน)
   - ใบที่เริ่มได้ต่อ
6. แนะนำผู้ใช้: `/clear` แล้ว `npm run tickets:flow` ก่อนเริ่มใบต่อไป
