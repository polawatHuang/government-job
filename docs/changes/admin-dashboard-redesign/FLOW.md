# FLOW: admin-dashboard-redesign

> ไฟล์นี้สร้างโดย `npm run tickets:flow` อย่าแก้เอง (แก้ที่ไฟล์ ticket แล้วรันใหม่)

**Can start now:** 02, 04

```mermaid
flowchart LR
  t01["01 เมนูซ้ายแบ่งหมวด และลิงก์ของแต่ละเมนู"]:::done
  t02["02 หน้าแรก 'งานที่ต้องทำ'"]:::ready
  t03["03 ตัวเลขงานค้างบนเมนู อัปเดตทุก 60 วินาที"]:::todo
  t04["04 ค้นหาเมนูและคำสั่งด้วย Ctrl+K"]:::ready
  t01 --> t02
  t02 --> t03
  t01 --> t04
  classDef done fill:#d1fae5,stroke:#059669
  classDef doing fill:#fef3c7,stroke:#d97706
  classDef ready fill:#ede9fe,stroke:#6d28d9,stroke-width:2px
  classDef todo fill:#f3f4f6,stroke:#9ca3af
```

| ใบ | งาน | สถานะ | ต้องรอ |
|---|---|---|---|
| 01 | [เมนูซ้ายแบ่งหมวด และลิงก์ของแต่ละเมนู](issues/01-sidebar-menu.md) | done | — |
| 02 | [หน้าแรก "งานที่ต้องทำ"](issues/02-todo-home.md) | todo · **เริ่มได้เลย** | 01 |
| 03 | [ตัวเลขงานค้างบนเมนู อัปเดตทุก 60 วินาที](issues/03-menu-badges.md) | todo | 02 |
| 04 | [ค้นหาเมนูและคำสั่งด้วย Ctrl+K](issues/04-command-search.md) | todo · **เริ่มได้เลย** | 01 |
