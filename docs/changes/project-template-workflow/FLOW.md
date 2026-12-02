# FLOW: project-template-workflow

> ไฟล์นี้สร้างโดย `npm run tickets:flow` อย่าแก้เอง (แก้ที่ไฟล์ ticket แล้วรันใหม่)

**Can start now:** — (ไม่มี)

```mermaid
flowchart LR
  t01["01 กันบันทึกซ้ำด้วย Idempotency-Key"]:::done
  t02["02 E2E ด้วย Playwright"]:::done
  t03["03 AGENTS.md และกฎที่ตรวจด้วยโปรแกรม"]:::done
  t04["04 skill และ tickets:flow"]:::done
  t05["05 CI บน GitHub Actions"]:::done
  t01 --> t02
  t03 --> t04
  t02 --> t05
  t03 --> t05
  classDef done fill:#d1fae5,stroke:#059669
  classDef doing fill:#fef3c7,stroke:#d97706
  classDef ready fill:#ede9fe,stroke:#6d28d9,stroke-width:2px
  classDef todo fill:#f3f4f6,stroke:#9ca3af
```

| ใบ | งาน | สถานะ | ต้องรอ |
|---|---|---|---|
| 01 | [กันบันทึกซ้ำด้วย Idempotency-Key](issues/01-idempotency-key.md) | done | — |
| 02 | [E2E ด้วย Playwright](issues/02-e2e-playwright.md) | done | 01 |
| 03 | [AGENTS.md และกฎที่ตรวจด้วยโปรแกรม](issues/03-project-rules.md) | done | — |
| 04 | [skill และ tickets:flow](issues/04-skills-and-tickets.md) | done | 03 |
| 05 | [CI บน GitHub Actions](issues/05-ci.md) | done | 02, 03 |
