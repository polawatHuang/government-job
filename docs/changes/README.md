# docs/changes — หนึ่งโฟลเดอร์ต่อหนึ่งเรื่อง

```
docs/changes/<ชื่อเรื่อง-ภาษาอังกฤษ-ขีดกลาง>/
  spec.md            สร้างโดย /to-spec   (ปัญหา ทางแก้ user story การตัดสินใจ สิ่งที่ไม่ทำ)
  issues/NN-*.md     สร้างโดย /to-tickets ใบละงาน ลองใช้ได้เมื่อเสร็จ
  FLOW.md            สร้างโดย npm run tickets:flow (อย่าแก้เอง)
```

- เริ่มเรื่องใหม่: `/grilling <สิ่งที่อยากได้>` → `/to-spec` → `/to-tickets` → `/implement docs/changes/<เรื่อง>/issues/01-....md`
- ก่อนทำใบต่อไป: `/clear` แล้ว `npm run tickets:flow` ดูว่าใบไหนเริ่มได้
- แบบฟอร์มอยู่ที่ [_template/](_template/) (โฟลเดอร์ที่ขึ้นต้นด้วย `_` ไม่ถูกนับเป็นเรื่อง)
- ตัวอย่างจริง: [project-template-workflow/](project-template-workflow/)

## front matter ของ ticket
```
---
id: 03                 # ตัวเลข 2 หลัก ตรงกับต้นชื่อไฟล์ (03-....md)
title: ห้ามจองซ้อน
status: todo           # todo | doing | done
depends_on: [01, 02]   # ต้องเสร็จก่อนจึงเริ่มใบนี้ได้
---
```
`npm run check` (และ CI) ตรวจว่ารูปแบบถูก ใบที่ต้องรอมีอยู่จริง ลำดับไม่วนกัน และใบที่ done ไม่ได้รอใบที่ยังไม่เสร็จ
