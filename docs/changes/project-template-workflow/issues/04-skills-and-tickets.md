---
id: 04
title: skill และ tickets:flow
status: done
depends_on: [03]
---

## เป้าหมาย
สั่งงานด้วยคำสั่งที่ขึ้นต้นด้วย / แล้ว AI เดินขั้นตอนเดิมทุกครั้ง

## เกณฑ์ยอมรับ
- [x] `.claude/skills/` มี grilling, to-spec, to-tickets, implement, tdd, diagnosing-bugs, codebase-design
- [x] `npm run tickets:flow` เขียน FLOW.md และบอกว่าใบไหนเริ่มได้
- [ ] (manual) เจ้าของโปรเจกต์ลองสั่ง `/grilling` กับเรื่องจริงหนึ่งเรื่อง
