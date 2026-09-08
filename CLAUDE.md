# sangthong-system-backend

คู่มือสำหรับ AI/Developer ที่เข้ามาทำงานในโปรเจกต์นี้ — อ่านไฟล์นี้ก่อนเริ่มงานทุกครั้ง

## สารบัญ

- [⚠️ Production Database — อ่านก่อนทำอะไรทั้งหมด](#️-คำเตือน-เชื่อมต่อ-production-database)
- [กฎการดูแลเอกสาร (สำคัญ — อ่านก่อนแก้โค้ด)](#กฎการดูแลเอกสาร-สำคัญ--อ่านก่อนแก้โค้ด)
- [สถาปัตยกรรมโปรเจกต์](#สถาปัตยกรรมโปรเจกต์)
- [Service: core](#service-core)
- [Shared: libs/prisma](#shared-libsprisma)
- [ปัญหาที่เจอบ่อย](#ปัญหาที่เจอบ่อย)

---

## กฎการดูแลเอกสาร (สำคัญ — อ่านก่อนแก้โค้ด)

เมื่อทำการเปลี่ยนแปลงอะไรก็ตามที่กระทบสิ่งที่เอกสารเหล่านี้อธิบายไว้ **ต้องอัปเดต `.md` ที่เกี่ยวข้องทุกไฟล์ในรอบเดียวกัน** ไม่ปล่อยให้เอกสารตกยุค ตัวอย่างการเปลี่ยนแปลงที่ต้อง sync เอกสาร:

| เปลี่ยนอะไร | ต้องอัปเดตไฟล์ไหน |
|---|---|
| เพิ่ม service ใหม่ใน `services/<ชื่อ>` | สร้าง `services/<ชื่อ>/CLAUDE.md` + เพิ่มลิงก์ในหัวข้อ "สถาปัตยกรรมโปรเจกต์" และ "Service: core" ของไฟล์นี้ |
| แก้ `libs/prisma/schema.prisma` (เพิ่ม/ลบ/เปลี่ยนชื่อ model, field) | เช็คว่า workaround เรื่อง Prisma client sync ใน [`services/core/CLAUDE.md`](services/core/CLAUDE.md#ปัญหาที่เจอบ่อย) ยังใช้ได้จริง ถ้าวิธีแก้เปลี่ยน (เช่นทำ workspaces/output path แล้ว) ต้องแก้เนื้อหาตรงนั้นด้วย |
| เปลี่ยนคำสั่ง dev/build/start หรือ script ใน `package.json` ของ service ใดๆ | อัปเดตหัวข้อ "Dev commands" ใน `services/<ชื่อ>/CLAUDE.md` ของ service นั้น |
| เปลี่ยนการเชื่อมต่อ database (เช่นย้ายจาก prod ไป staging, เปลี่ยนวิธีตั้งค่า `DATABASE_URL`) | อัปเดตหัวข้อ "⚠️ Production Database" ในไฟล์นี้ทันที — ห้ามปล่อยให้คำเตือนผิดจากความจริง |
| ย้าย/รวม/แยกโครงสร้างโฟลเดอร์ (เช่น ย้าย `libs/prisma` ไปที่อื่น) | อัปเดตหัวข้อ "สถาปัตยกรรมโปรเจกต์" และ path ทุกจุดที่อ้างอิงถึงโฟลเดอร์นั้น |
| เจอ/แก้ปัญหาใหม่ที่คนอื่นน่าจะเจอซ้ำ | เพิ่มเข้า "ปัญหาที่เจอบ่อย" ของไฟล์ที่เกี่ยวข้อง (root ถ้ากระทบทุก service, per-service ถ้าเฉพาะตัว) |

หลักการ: ก่อนบอกว่างานเสร็จ ให้ถามตัวเองว่า "ถ้า AI/คนอื่นมาอ่าน `.md` พวกนี้ตอนนี้ จะยังเข้าใจโปรเจกต์ถูกต้องไหม" ถ้าไม่ใช่ ให้แก้เอกสารก่อนจบงาน

---

## ⚠️ คำเตือน: เชื่อมต่อ Production Database

โปรเจกต์นี้ (และ service `services/core`) **เชื่อมต่อกับฐานข้อมูล production จริง** ผ่าน `DATABASE_URL` ไม่ใช่ dev/staging database

### กฎที่ต้องทำตามทุกครั้ง

ก่อนรันคำสั่งหรือแก้โค้ดที่มีผลต่อฐานข้อมูล **ต้องถามผู้ใช้และรอการยืนยันก่อนทุกครั้ง** ห้ามรันเองโดยไม่ถาม รวมถึงแต่ไม่จำกัดเพียง:

- `prisma migrate` / `prisma db push` (แก้ schema ของ DB จริง)
- `npm run db:seed`
- โค้ดหรือสคริปต์ที่เรียก `create`, `update`, `delete`, `deleteMany`, `updateMany`, `truncate`
- การรันแอปแล้วยิง request ที่มีผลเปลี่ยนแปลงข้อมูลจริง (POST/PATCH/DELETE ผ่าน API)
- การแก้ไข `.env` / `DATABASE_URL` หรือ config การเชื่อมต่อ DB

### ทำได้โดยไม่ต้องถาม (ความเสี่ยงต่ำ)

- `npm run generate` (prisma generate — แค่ generate type, ไม่แตะข้อมูล)
- อ่านโค้ด, แก้ไฟล์ source, รัน `npm run dev` เพื่อเช็ค compile error
- Query แบบอ่านอย่างเดียว (`findMany`, `findFirst`) เพื่อ debug — แต่ถ้าไม่แน่ใจให้ถามก่อน

### หมายเหตุ

อย่าอนุมานจากชื่อโฟลเดอร์/สคริปต์ว่าเป็น "dev" แล้วปลอดภัย — ให้เช็ค `DATABASE_URL` จริงก่อนเสมอถ้าไม่แน่ใจ

---

## สถาปัตยกรรมโปรเจกต์

โปรเจกต์นี้ออกแบบเป็น **หลาย service แยกกัน** (แต่ละตัวรันและ deploy อิสระ) อยู่ภายใต้ `services/*` **ไม่ได้รวมเป็น monorepo ที่ build/run พร้อมกันตัวเดียว** — แต่ละ service มี `package.json`, `node_modules`, `nest-cli.json` ของตัวเอง

```
sangthong-system-backend/
├── libs/
│   └── prisma/           # schema.prisma ที่ใช้ร่วมกันทุก service (ดูหัวข้อ libs/prisma ด้านล่าง)
└── services/
    └── core/              # service แรกและตัวเดียวที่มีตอนนี้ — จุดเริ่มต้นของโปรเจกต์
        (service อื่น ๆ ในอนาคตจะถูกเพิ่มเป็นโฟลเดอร์แยกใน services/ เช่น services/<ชื่อ>)
```

**สถานะปัจจุบัน:** มีแค่ `services/core` ตัวเดียว ถือเป็นจุดเริ่มต้น (starting point) ของระบบ — เมื่อมี service ใหม่เพิ่มเข้ามาใน `services/` ในอนาคต ให้ถือว่าแต่ละตัวเป็นแอปอิสระ ไม่ import ข้ามกันโดยตรง (ยกเว้นผ่าน `libs/` ที่แชร์กันตั้งใจ เช่น `libs/prisma`)

---

## Service: core

`services/core` — NestJS backend หลัก, path: `sangthong-system-backend/services/core`, **service แรกและตัวเดียวที่มีตอนนี้ (จุดเริ่มต้นของระบบ)**

รายละเอียดเฉพาะของ service นี้ (dev commands, โครงสร้างโมดูล, Prisma quirk) ย้ายไปอยู่ที่ **[`services/core/CLAUDE.md`](services/core/CLAUDE.md)** แล้ว — เข้าไปอ่านต่อที่นั่น

เมื่อมี service ใหม่เพิ่มใน `services/<ชื่อ>` ในอนาคต ให้สร้าง `services/<ชื่อ>/CLAUDE.md` แยกในลักษณะเดียวกัน แล้วเพิ่มลิงก์ไว้ในหัวข้อนี้

---

## Shared: libs/prisma

`libs/prisma/schema.prisma` คือ Prisma schema กลางที่ตั้งใจให้ทุก service ใช้ร่วมกัน (อ้างอิงผ่าน `"prisma": { "schema": "../../libs/prisma/schema.prisma" }` ใน `package.json` ของแต่ละ service)

- แก้ schema ที่ไฟล์นี้ไฟล์เดียว ไม่ต้องซ้ำในแต่ละ service
- `libs/prisma` มี `package.json`/`node_modules` ของตัวเอง (ติดตั้ง `@prisma/client` + `prisma` แยกต่างหาก) — นี่คือจุดที่ทำให้เกิดปัญหา client ไม่ sync กับ service ดูหัวข้อถัดไป

---

## ปัญหาที่เจอบ่อย

### Prisma Client ไม่ sync กับ schema (compile error TS2724 / TS2339 / TS2353 จำนวนมากตอน `npm run dev`)

เกิดจาก `libs/prisma` มี `node_modules/@prisma/client` ของตัวเองแยกจาก `services/core/node_modules/@prisma/client` ทำให้ `npm run generate` อัปเดตแค่ชุดที่ core ไม่ได้ใช้จริง — วิธีแก้แบบละเอียดพร้อมคำสั่งอยู่ที่ [`services/core/CLAUDE.md`](services/core/CLAUDE.md#ปัญหาที่เจอบ่อย)

**วิธีแก้ถาวรที่ยังไม่ได้ทำ (ต้องคุยกับทีมก่อนแก้ เพราะกระทบทุก service ในอนาคต):** เพิ่ม `output` path ที่ชัดเจนใน `generator client { ... }` block ของ `schema.prisma`, หรือทำ npm workspaces ให้ `@prisma/client` ถูก hoist/symlink จุดเดียว
