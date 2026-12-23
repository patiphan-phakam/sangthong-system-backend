# sangthong-system-backend

คู่มือสำหรับ AI/Developer ที่เข้ามาทำงานในโปรเจกต์นี้ — อ่านไฟล์นี้ก่อนเริ่มงานทุกครั้ง

## สารบัญ

- [⚠️ Production Database — อ่านก่อนทำอะไรทั้งหมด](#️-คำเตือน-เชื่อมต่อ-production-database)
- [กฎการดูแลเอกสาร (สำคัญ — อ่านก่อนแก้โค้ด)](#กฎการดูแลเอกสาร-สำคัญ--อ่านก่อนแก้โค้ด)
- [สถาปัตยกรรมโปรเจกต์](#สถาปัตยกรรมโปรเจกต์)
- [Service: core](#service-core)
- [Service: membersoft-bridge](#service-membersoft-bridge)
- [Shared: libs/prisma](#shared-libsprisma)
- [Docker build & deploy](#docker-build--deploy)
- [CI/CD](#cicd)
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
| ย้าย/รวม/แยกโครงสร้างโฟลเดอร์ (เช่น ย้าย `libs/prisma` ไปที่อื่น) | อัปเดตหัวข้อ "สถาปัตยกรรมโปรเจกต์" และ path ทุกจุดที่อ้างอิงถึงโฟลเดอร์นั้น รวมถึง path ใน `Dockerfile` และหัวข้อ "Docker build & deploy" |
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

`.env` ทุกไฟล์ไม่อยู่ใน git (`.gitignore` — `services/core/.env` เคยถูก commit ไว้ เอาออกเมื่อ 2026-12-10; ค่าเดิมยังอยู่ในประวัติ git จึงต้องถือว่ารหัสผ่าน DB/`API_KEY` ชุดเดิมรั่วแล้ว ต้องเปลี่ยน) · แม่แบบอยู่ที่ `services/<ชื่อ>/.env.example`

อย่าอนุมานจากชื่อโฟลเดอร์/สคริปต์ว่าเป็น "dev" แล้วปลอดภัย — ให้เช็ค `DATABASE_URL` จริงก่อนเสมอถ้าไม่แน่ใจ

---

## สถาปัตยกรรมโปรเจกต์

โปรเจกต์นี้ออกแบบเป็น **หลาย service แยกกัน** (แต่ละตัวรันและ deploy อิสระ) อยู่ภายใต้ `services/*` **ไม่ได้รวมเป็น monorepo ที่ build/run พร้อมกันตัวเดียว** — แต่ละ service มี `package.json`, `node_modules`, `nest-cli.json` ของตัวเอง

```
sangthong-system-backend/
├── Dockerfile             # Dockerfile ของ core (ยังอยู่ที่ root) — build ได้จาก root เท่านั้น (ดูหัวข้อ Docker build & deploy)
├── libs/
│   └── prisma/           # schema.prisma ที่ใช้ร่วมกันทุก service (ดูหัวข้อ libs/prisma ด้านล่าง)
└── services/
    ├── core/              # service แรก — จุดเริ่มต้นของโปรเจกต์ (port 4000)
    ├── membersoft-bridge/ # ช่องให้ MemberSoft เรียกตรง (GET อย่างเดียว) — มี Dockerfile ของตัวเอง (port 4100)
    ├── purchasing/        # ผู้ขาย PO รับสินค้า ตีกลับ — schema purchasing (port 4200)
    ├── inventory/         # คลัง ล็อต สต๊อก ต้นทุน บาร์โค้ด — schema inventory (port 4300)
    ├── finance/           # เจ้าหนี้ จ่ายเงิน CN บริษัท งบ + ลูกหนี้ช่วงที่ 1–2 (ยอดยกมา รับเงิน 2 ขั้น ใบเสร็จ · เงินล่วงหน้า หักเครดิต/CN คืนเงิน หัก ณ ที่จ่าย ปัดเศษ/หนี้สูญ เช็คคืน · ช่วงที่ 3 ตรวจเครดิต + อนุมัติขายเชื่อ) — schema finance (port 4400)
    ├── returns/           # รับคืนจากลูกค้า ตรวจ ส่งคืนบริษัท CN ลูกค้า — schema returns (port 4500)
    ├── master-data/       # ข้อมูลหลักที่เดียว (สินค้า หน่วย บาร์โค้ด ราคา ลูกค้า ผู้ขาย) — schema master (port 4600) — ยังไม่ deploy
    ├── sales/             # ขายหน้าร้าน (POS): กะ บิล ชำระ เลขที่เอกสารตั้งเองได้ — schema sales (port 4700) — ยังไม่ deploy
    ├── fleet/             # ระบบรถ: ทะเบียน เอกสาร/วันหมด รอบบำรุง ซ่อม-อนุมัติ น้ำมัน ไมล์ แจ้งเตือน รายงาน — schema fleet (port 4800) — ยังไม่ deploy production
    ├── notify/            # แจ้งเตือนกลาง: ดึงเรื่องที่ต้องทำจากทุก service (internal/alerts) + อ่าน/ยังไม่อ่านต่อผู้ใช้ — schema notify (port 4900) — ยังไม่ deploy production
    ├── hr/                # HR: พนักงาน (ผูกผู้ใช้ core) + ลงเวลา (GPS รัศมี + รูปหน้า + ผูกมือถือ) ลงแทน ขอแก้เวลา + ลา (ขั้นอนุมัติ) สรุปสาย/ขาด ใบเตือน + โบนัส + วันหยุดบริษัท + เงินเดือน + ตารางขนส่ง — schema hr (port 5100) — ยังไม่ deploy production
    └── partner/           # ระบบผู้แทนบริษัท: บัญชีผู้แทน (ล็อกอินแยก) หน้าแรกงานค้าง ประกาศ ตารางนัด เสนอสินค้าใหม่ เอกสาร/สัญญา — งาน PO/ดีล/ของคืนเรียก purchasing — schema partner (port 5200) — ยังไม่ deploy production
```

**สถานะปัจจุบัน:** มี 12 service (`partner` เพิ่ม 2026-12-20, รวม `master-data` เพิ่ม 2026-12-08, `sales` เพิ่ม 2026-12-09, `fleet` และ `notify` เพิ่ม 2026-12-15, `hr` เพิ่ม 2026-12-18 ยังไม่ deploy production): `services/core` (จุดเริ่มต้นของระบบ), `services/membersoft-bridge` (เพิ่ม 2026-10-07), `purchasing` / `inventory` / `finance` (เพิ่ม 2026-11-04) และ `returns` (เพิ่ม 2026-11-12) — 4 ตัวหลังยังไม่ deploy — ให้ถือว่าแต่ละตัวเป็นแอปอิสระ ไม่ import ข้ามกันโดยตรง (ยกเว้นผ่าน `libs/` ที่แชร์กันตั้งใจ เช่น `libs/prisma`)

---

## Service: core

`services/core` — NestJS backend หลัก, path: `sangthong-system-backend/services/core`, **service แรก (จุดเริ่มต้นของระบบ)**

รายละเอียดเฉพาะของ service นี้ (dev commands, โครงสร้างโมดูล, Prisma quirk) ย้ายไปอยู่ที่ **[`services/core/CLAUDE.md`](services/core/CLAUDE.md)** แล้ว — เข้าไปอ่านต่อที่นั่น

เมื่อมี service ใหม่เพิ่มใน `services/<ชื่อ>` ในอนาคต ให้สร้าง `services/<ชื่อ>/CLAUDE.md` แยกในลักษณะเดียวกัน แล้วเพิ่มลิงก์ไว้ในหัวข้อนี้

---

## Service: membersoft-bridge

`services/membersoft-bridge` — ช่องรับส่งข้อมูลที่ MemberSoft (FoxPro) เรียกตรง ไม่ผ่าน ecommerce, ใช้ GET อย่างเดียว, path `/api/bridge/*`, port 4100, ใช้ Prisma schema ของตัวเองใน PostgreSQL schema `bridge` (ไม่ใช่ `libs/prisma`) — รายละเอียด (ข้อจำกัดของ MemberSoft, ความปลอดภัยของ key, dev commands, setup nginx) อยู่ที่ **[`services/membersoft-bridge/CLAUDE.md`](services/membersoft-bridge/CLAUDE.md)**

ช่องเดิมที่ ecommerce ยิงเข้า core (`/api/bill/vender`, `/api/venders/*`) **ไม่ได้ย้ายมาที่นี่** และยังไม่แก้ในรอบนี้ (สั่งไว้ 2026-10-07)

**อัปเดต 2026-11-16:** bridge ครบช่อง A/D/E/F (ใบรับสินค้า, CN ลูกค้า, ยอดคืนสต๊อกขาย, ล็อตที่ขาย) — purchasing/returns ส่งเหตุการณ์มาที่ `POST /api/bridge/internal/events` เมื่อใส่ `bridge=…` ใน `PEER_URLS` · ข้อมูลตั้งต้นจาก MemberSoft (CSV) นำเข้าด้วย `tools/import/` (`import-purchasing.mjs`, `import-opening-credits.mjs` — dry-run เป็นค่าเริ่มต้น) · เอกสารส่งโปรแกรมเมอร์ MemberSoft อยู่ที่ workspace `../docs/MEMBERSOFT-BRIDGE-HANDOFF.md`

## Service: purchasing / inventory / finance (เพิ่ม 2026-11-04 — ยังไม่ deploy)

ระบบจัดซื้อ-รับสินค้า-เจ้าหนี้ แยก schema ของตัวเอง ไม่แตะ `public`, คุยกันด้วยเหตุการณ์ (outbox ใน purchasing → `POST /api/<service>/internal/events`) — รายละเอียดที่ [`services/purchasing/CLAUDE.md`](services/purchasing/CLAUDE.md), [`services/inventory/CLAUDE.md`](services/inventory/CLAUDE.md), [`services/finance/CLAUDE.md`](services/finance/CLAUDE.md); ระบบคืนสินค้า/CN ลูกค้าอยู่ที่ [`services/returns/CLAUDE.md`](services/returns/CLAUDE.md) (ส่ง `return.stock` ไป inventory, `supplier_return.credit` ไป finance, อ่านประวัติซื้อจาก core) — มี Dockerfile + CI ตรวจอย่างเดียว ยังไม่ขึ้น production (deploy แบบ manual ตาม `../docs/DEPLOY-RUNBOOK.md` — ไม่มี workflow อัตโนมัติ)

---

## Service: master-data (เพิ่ม 2026-12-08 — ยังไม่ deploy)

เจ้าของข้อมูลหลักที่เดียว (สินค้า หน่วย บาร์โค้ด ราคาขาย/ราคาพิเศษ ลูกค้า ผู้ขาย) ให้ทุกระบบอ่านผ่าน API/event แทนการเก็บสำเนาเอง — API + migration ลง dev DB ในเครื่องแล้ว + หน้าเว็บ สินค้า/หน่วย/บาร์โค้ด/ราคา/ลูกค้า/ผู้ขาย/ข้อมูลอ้างอิง/หมวด (frontend `app/page/master/*`) — CI ตรวจอย่างเดียว (unit/e2e/docker build ในไฟล์ CI เดียวกับ purchasing) ไม่ deploy; อ่านต้นทุนจาก inventory (`internal/avg-costs`) · **ตั้งแต่ 2026-12-16 (VAL-0011) เป็นต้นฉบับสินค้า**: ส่งชื่อ/หน่วย/บาร์โค้ด/จุดวางขายกลับตารางเดิมของ core (`PUT /api/product-sync/:proId`, เปิดด้วย `CORE_SYNC_ENABLED`) และ inventory ใช้บาร์โค้ดของ master (`master` ใน `PEER_URLS`) — รายละเอียด endpoint และกฎอยู่ที่ [`services/master-data/CLAUDE.md`](services/master-data/CLAUDE.md)

---

## Service: sales (เพิ่ม 2026-12-09 — ยังไม่ deploy)

ขายหน้าร้าน (POS) ช่วงที่ 1: กะ (เปิด/เงินเข้าออก/ปิดนับเงิน), บิล (หลายบิลพร้อมกัน, พักบิล), ราคาจาก master-data (เลือกระดับราคาได้, ขายต่ำกว่าทุนแค่เตือน + บันทึกแจ้งเตือน), ส่วนลดรายบรรทัด/ท้ายบิล (ไม่จำกัด ลง log), VAT ใน/นอก/ไม่มี (ค่าเริ่มตั้งได้), รับชำระหลายช่องทาง/แยกจ่าย, เลขที่ใบกำกับภาษีอย่างย่อตั้งรูปแบบเองได้, ยกเลิกบิล → ส่ง `sale.completed`/`sale.voided` ให้ inventory ตัด/คืนสต๊อก (FEFO ค่าเริ่ม); ช่วงที่ 2: สมัครสมาชิก (ชื่อ+เบอร์ ผ่าน master-data), แต้มสะสมตั้งกฎได้, ประวัติแพ้ยา/โรคประจำตัว + เตือนตอนขาย; ช่วงที่ 3: ชุดยา, ฉลากยา (แบบตั้งได้), ยาควบคุม (กฎต่อประเภทยา + บัญชี ขย.), จอลูกค้า; ช่วงที่ 4: รายงานขาย (ตามวัน/พนักงาน/กะ/ช่องทาง/สินค้า ฯลฯ + ทุน/กำไร) และรายงานปิดกะ; ต่อด้วยใบกำกับภาษีเต็มรูป (A4, ยกเลิก/ออกใหม่) + ปัดเศษเงินสด (ค่าตั้ง `cash_rounding`) + รับคืนสินค้าบางรายการ (ใบลดหนี้ CN, คืนเงินหักกะ, `sale.returned` → inventory คืนล็อตเดิม/พักตรวจ, ถอน/คืนแต้ม) · ขายเชื่อ (ช่องทางลงบัญชี → ตรวจเครดิต/ตั้งหนี้ที่ finance) — หน้าเว็บ frontend `app/page/pos/*`; รายละเอียดที่ [`services/sales/CLAUDE.md`](services/sales/CLAUDE.md)

---

## Service: fleet (เพิ่ม 2026-12-15 — ยังไม่ deploy production)

ระบบรถ (VAL-0009): เป็นเจ้าของข้อมูลรถแล้วเขียนกลับตาราง `car` ของ core ผ่าน `POST/PATCH /api/car` (รถซ่อม/พักใช้ = `status=false` หน้าขึ้นรถเลือกไม่ได้) และดึงรถ/ไมล์/น้ำมันจากหน้าคนขับ/บันทึกบำรุงเดิมทุก 5 นาทีผ่าน `GET /api/report/fleet-feed` (อ่านอย่างเดียว เพิ่มใน core พร้อมกัน) — เอกสาร/วันหมด + จุดเตือนตั้งได้, รอบบำรุง กม.หรือเดือน (แม่แบบตามประเภท/รายคัน), แจ้งซ่อม → อนุมัติ → ใบซ่อม, กม./ลิตร, ตรวจก่อนออก (ไม่บังคับ), อุบัติเหตุ/ใบสั่ง, ใบขับขี่, แจ้งเตือนในระบบ, รายงาน 5 แบบ — หน้าเว็บ frontend `app/page/fleet/*`; รายละเอียดที่ [`services/fleet/CLAUDE.md`](services/fleet/CLAUDE.md)

---

## Service: notify (เพิ่ม 2026-12-15 — ยังไม่ deploy production)

แจ้งเตือนกลาง (กระดิ่งบนแถบด้านบน): ดึง `GET /api/<service>/internal/alerts` ของ purchasing / inventory / returns / master-data / finance / fleet / hr / partner ทุก 1 นาที (ตัวเลขวันส่งไปเป็น query — ตั้งในหน้าตั้งค่า) แล้วเก็บไว้เพื่อจำอ่านแล้ว/ยังไม่อ่านต่อผู้ใช้ · ผู้ใช้เห็นเฉพาะเรื่องที่มีสิทธิ์ใน service ต้นทาง (ถาม `/me` ของ service นั้น) + กำหนดรายคนเพิ่ม/ตัดได้ · หน้าเว็บรับตัวเลขผ่านสายสด SSE เส้นเดียว (ห้าม polling จากเบราว์เซอร์ — VAL-0010) · เพิ่มเรื่องใหม่ = แก้ `src/alerts.internal.ts` ของ service ต้นทาง — รายละเอียดที่ [`services/notify/CLAUDE.md`](services/notify/CLAUDE.md)

---

## Service: hr (เพิ่ม 2026-12-18 — ยังไม่ deploy)

HR ช่วงที่ 1 ลงเวลา (VAL-0013/0015): พนักงาน = ผู้ใช้เดิมใน core (ดึงด้วย `POST /employees/import-core`), ลงเวลาต้องผ่าน มือถือที่อนุมัติ (1 คน 1 เครื่อง) + GPS ในรัศมีจุด (50 ม.) + รูปหน้า (เก็บ 30 วัน ตั้งได้) ไม่ผ่าน = ไม่รับ + ลง log · ลงแทน, ขอแก้เวลา (อนุมัติ = เพิ่มรายการใหม่, `time_punch` แก้/ลบไม่ได้), สรุปสาย/ขาดรายวัน, ส่งออก CSV · ช่วงที่ 2 (2026-12-19): ใบลา เต็มวัน/ครึ่งวัน/รายชั่วโมง ขั้นอนุมัติตั้งได้ (ค่าเริ่ม หัวหน้า → fallback พี่แจ็ค) ใบซ้อนไม่ได้ (trigger), สิทธิ์วันลารายคน, สรุปสาย/ขาด/ลาต่อคน, ใบเตือน · ช่วงที่ 3 (2026-12-21): โบนัสประจำปี (รอบตรุษจีน 360 × 30, หักขาด/ลา/ใบเตือน, ปรับรายคน, ล็อก, พนักงานเห็นของตัวเอง) · ช่วงที่ 4: ปฏิทินวันหยุดบริษัท (ไม่นับสาย/ขาด, ลาไม่หักวันหยุด) + ปฏิทินการลาบริษัท (ใครลาอะไรวันไหน) · ช่วงที่ 5 (2026-12-22): เงินเดือนรอบครึ่งเดือน (รายเดือน/รายวัน, เบี้ยขยัน, เบี้ยเลี้ยงคนขับ, โบนัส + คืนวันลา, ประกันสังคม, เบิก/กู้, อนุมัติ, ไฟล์โอน, สลิป) · ช่วงที่ 6 (2026-12-23): ตารางขนส่งรายเดือน (ระบบเสนอคู่/สาย เสมอภาค ใกล้/กลาง/ไกล สลับคู่ทุกเดือน เทียบของจริงจากโครงรถ) + เช็กอินกลับถึงร้าน (มือถือ + GPS) → เบี้ยกลับเร็วในเงินเดือน — หน้าเว็บ frontend `app/page/hr/*`; รายละเอียดที่ [`services/hr/CLAUDE.md`](services/hr/CLAUDE.md)

---

## Service: partner (เพิ่ม 2026-12-20 — ยังไม่ deploy production)

ระบบผู้แทนบริษัท ช่วงที่ 1 (SRC-0100 + คำตอบผู้ใช้ 2026-12-20): บัญชีผู้แทนแยกจากผู้ใช้ core (ร้านสร้าง → ลิงก์ตั้งรหัส 24 ชม.), ล็อกอิน cookie, หน้าแรกงานค้าง (PO/ของคืน/ดีล/ข้อเสนอ) ทุกบริษัท/แผนกที่ผูก, ประกาศจากร้าน · ช่วงที่ 2 (2026-12-21): ตารางนัด (ผู้รับนัดลงช่วงว่าง → ผู้แทนจองได้ทันที, ร้านเลื่อน/ยกเลิกได้เลย, กระดิ่งร้านผ่าน notify) · ช่วงที่ 3: เสนอสินค้าใหม่ (ร้านตรวจ → สร้างสินค้าใน master-data แล้วผูก) + เอกสาร/สัญญาต่อบริษัท (ไฟล์เก็บใน `UPLOAD_DIR`) · งานผู้แทนเรียก purchasing ผ่านลิงก์ session (กฎเดิมที่เดียว) · ผู้แทนเห็นแผนกตัวเอง + แผนกย่อย (`department.parent_id` ใน purchasing) — หน้าเว็บ frontend `app/partner/*` (ผู้แทน) และ `app/page/partner/*` (ร้าน); รายละเอียดที่ [`services/partner/CLAUDE.md`](services/partner/CLAUDE.md)

---

## Shared: libs/prisma

`libs/prisma/schema.prisma` คือ Prisma schema กลางที่ตั้งใจให้ทุก service ใช้ร่วมกัน (อ้างอิงผ่าน `"prisma": { "schema": "../../libs/prisma/schema.prisma" }` ใน `package.json` ของแต่ละ service)

- แก้ schema ที่ไฟล์นี้ไฟล์เดียว ไม่ต้องซ้ำในแต่ละ service
- `libs/prisma` มี `package.json`/`node_modules` ของตัวเอง (ติดตั้ง `@prisma/client` + `prisma` แยกต่างหาก) — นี่คือจุดที่ทำให้เกิดปัญหา client ไม่ sync กับ service ดูหัวข้อถัดไป

---

## Docker build & deploy

มี `Dockerfile` เดียวอยู่ที่ **root** ของ repo นี้เท่านั้น (`sangthong-system-backend/Dockerfile`) — **ห้ามสร้าง Dockerfile ซ้ำใน `services/core` อีก** (เคยมีมาก่อนแล้วลบทิ้ง เพราะพังเสมอ ดูเหตุผลด้านล่าง)

### ต้อง build จาก root เท่านั้น (context ต้องเป็น root)

```bash
# รันจาก root ของ repo (sangthong-system-backend/)
npm run docker:buildx   # docker build -f Dockerfile .
npm run docker:image    # docker save เป็น .tar
npm run docker:all      # build + save .tar ในคำสั่งเดียว
```

**เหตุผลที่ต้อง build จาก root:** `Dockerfile` มีคำสั่ง `COPY services/core ...` และ `COPY libs/prisma ...` ซึ่งเป็นสอง path ที่อยู่คนละโฟลเดอร์ย่อยของ root — Docker **ห้าม COPY ไฟล์ที่อยู่นอก build context** เด็ดขาด (แม้จะใช้ `../` ก็ทำไม่ได้ จะ error `forbidden path outside the build context` หรือ `not found`) ดังนั้น build context ต้อง "ครอบ" ทั้ง `services/core` และ `libs/prisma` พร้อมกัน ซึ่งทำได้จากตำแหน่ง root เท่านั้น — **ถ้า build จากใน `services/core` (context = `services/core`) จะ copy `libs/prisma` ไม่ได้เสมอ เพราะมันอยู่นอก context**

`.dockerignore` ที่ root กันไม่ให้ context ลาก `node_modules`, `dist`, `uploads`, `.env`, `.git` เข้าไปโดยไม่จำเป็น (ลด build time และไม่ให้ `.env` ที่มี prod `DATABASE_URL` หลุดเข้าไปใน build layer โดยไม่จำเป็น — ดูคำเตือน prod DB ด้านบน)

### membersoft-bridge มี Dockerfile ของตัวเองแล้ว

`services/membersoft-bridge/Dockerfile` ทำตามแนวทางด้านล่าง (Dockerfile อยู่ใน service, build จาก root ด้วย `-f`): `docker build -f services/membersoft-bridge/Dockerfile -t sangthong-membersoft-bridge .` — Dockerfile ที่ root ยังเป็นของ core ตามเดิม (ยังไม่ย้ายไป `services/core/Dockerfile` เพื่อไม่ให้กระทบ CI ของ core)

### purchasing / inventory / finance / returns มี Dockerfile ของตัวเอง

`services/<ชื่อ>/Dockerfile` แบบเดียวกับ bridge — build จาก root: `docker build -f services/purchasing/Dockerfile -t sangthong-purchasing .` (ใช้ Node 20; copy `generated/prisma` ไป stage สุดท้ายด้วย เพราะ client อยู่นอก `node_modules`) — image **ไม่รัน migrate เอง**

บน production (แผน 2026-11): รันด้วย `docker run --network host -e HOST=127.0.0.1` (ตัวแปร `HOST` ใน `main.ts` ของทั้ง 4 ตัว ค่าเริ่มต้น `0.0.0.0`) → เปิดเฉพาะในเครื่อง ให้ nginx ส่ง `/svc/<ชื่อ>/` → `127.0.0.1:<port>/api/<ชื่อ>/` เป็นทางเข้าเดียว (`/internal/` ถูก nginx ปิด) · env อยู่ `/opt/sangthong-<ชื่อ>/.env` · migrate แยกด้วย `prisma migrate deploy` ผ่าน SSH tunnel — ขั้นตอนเต็ม + สคริปต์อยู่ใน workspace: `../docs/DEPLOY-RUNBOOK.md` และ `../tools/deploy/`

### ⚠️ Dockerfile นี้ hardcode ไว้เฉพาะ `services/core` — ยังไม่รองรับหลาย service

`COPY services/core ...`, ชื่อ image, และ port (`4000`) ผูกกับ core ตัวเดียวตรงๆ **เมื่อมี service ที่สองเกิดขึ้นจริงในอนาคต (`services/<ชื่อ>`) ห้ามพยายามยัดเข้า Dockerfile เดียวนี้** ให้เปลี่ยนแนวทางเป็น:

1. ย้าย Dockerfile กลับไปอยู่ **ในแต่ละ service** แทน (`services/core/Dockerfile`, `services/<ชื่อ>/Dockerfile`) — เพื่อให้แต่ละ service เป็นเจ้าของ Dockerfile ตัวเอง deploy อิสระตามที่ระบุไว้ในหัวข้อ "สถาปัตยกรรมโปรเจกต์"
2. แต่ **ยังต้อง build จาก root context เสมอ** ผ่าน `docker build -f services/<ชื่อ>/Dockerfile -t <image> .` (รันจาก root) — ห้ามเปลี่ยนกลับไป build จากใน service folder เด็ดขาด เพราะจะเจอปัญหา `libs/prisma` อยู่นอก context แบบเดียวกับที่เคยแก้ไปแล้ว (ดูเหตุผลด้านบน)
3. ย้าย `docker:*` scripts จาก root `package.json` กลับไปที่ `package.json` ของแต่ละ service (แต่ตัว build command ยังต้องระบุ `-f` ให้ชี้ path ไปยัง Dockerfile ของ service นั้น และรันจาก root)

### Deploy .tar ขึ้น server (manual / fallback)

`docker save` ได้ไฟล์ `.tar` แล้ว โหลดขึ้น server ด้วย `docker load -i <ไฟล์>.tar` แล้ว `docker run` ตามปกติ — ตัว image ไม่มี `.env` ติดไปด้วย (ไม่ได้ COPY `.env` เข้า final stage) ต้อง set `DATABASE_URL` และ env อื่นๆ ผ่าน `docker run -e ...` หรือ env file ตอนรันบน server เอง

ตอนนี้เป็นวิธี deploy วิธีเดียว — workflow deploy อัตโนมัติถูกลบแล้ว (ดู [CI/CD](#cicd))

---

## CI/CD

**ไม่มี workflow release/deploy แล้ว** — `release-deploy.yml` (core, tag `vX.Y.Z`) และ `release-deploy-bridge.yml` (bridge, tag `bridge-vX.Y.Z`) ถูกลบเมื่อ 2026-11-04 ตามที่ผู้ใช้สั่ง เพราะไม่เคยรันสำเร็จ (GitHub Actions ของบัญชีนี้ไม่เคยได้ runner เลย job ค้างคิวตลอด) — ถ้าต้องการกลับมาใช้ ดูไฟล์เดิมใน git history (`git log --all -- .github/workflows/release-deploy.yml`)

deploy ตอนนี้ทำมือแบบ [Deploy .tar ขึ้น server](#deploy-tar-ขึ้น-server-manual--fallback) เท่านั้น และ **ห้าม deploy production จนกว่าผู้ใช้สั่ง**

### purchasing / inventory / finance / returns / master-data / sales / fleet / notify / hr / partner — CI ตรวจอย่างเดียว ไม่ deploy

[`.github/workflows/ci-purchasing-inventory-finance.yml`](.github/workflows/ci-purchasing-inventory-finance.yml) รันบน PR / push เข้า `main` ที่แก้ service เหล่านี้ (รวม membersoft-bridge, master-data และ sales):

1. **unit** (ทีละ service) — `npm ci`, generate, `tsc --noEmit`, `npm test`, build
2. **e2e** — Postgres ชั่วคราวใน job (ถูกทิ้งเมื่อจบ ไม่ใช่ DB จริง) → สร้าง DB user ตาม `scripts/db/create-*-user.sql` → `migrate deploy` → เปิด 3 service → รัน [`services/purchasing/test/e2e-flow.mjs`](services/purchasing/test/e2e-flow.mjs) + master-data: migrate + [`services/master-data/test/e2e-master.mjs`](services/master-data/test/e2e-master.mjs) + sales: migrate + [`services/sales/test/e2e-sales.mjs`](services/sales/test/e2e-sales.mjs) (ขายจริงผ่าน master-data + inventory) + ตรวจ trigger append-only/บิลชำระแล้วแก้ไม่ได้ + outbox ไม่ค้าง; returns แค่ migrate + บูตได้ + trigger ติดตั้งแล้ว (flow เต็ม `services/returns/test/e2e-returns.mjs` ต้องมี core จึงรันในเครื่อง dev)
3. **docker** — build image จาก root context (ไม่ push) แล้วเช็คว่า image เริ่มได้

**ไม่มี job push image / deploy** — ผู้ใช้สั่งไว้ 2026-11-04 ว่ายังไม่ขึ้น production; workflow release/deploy ของ 3 service ทำเมื่อผู้ใช้สั่งเท่านั้น

---

## ปัญหาที่เจอบ่อย

### Prisma Client ไม่ sync กับ schema (compile error TS2724 / TS2339 / TS2353 จำนวนมากตอน `npm run dev`)

เกิดจาก `libs/prisma` มี `node_modules/@prisma/client` ของตัวเองแยกจาก `services/core/node_modules/@prisma/client` ทำให้ `npm run generate` อัปเดตแค่ชุดที่ core ไม่ได้ใช้จริง — วิธีแก้แบบละเอียดพร้อมคำสั่งอยู่ที่ [`services/core/CLAUDE.md`](services/core/CLAUDE.md#ปัญหาที่เจอบ่อย)

**วิธีแก้ถาวรที่ยังไม่ได้ทำ (ต้องคุยกับทีมก่อนแก้ เพราะกระทบทุก service ในอนาคต):** เพิ่ม `output` path ที่ชัดเจนใน `generator client { ... }` block ของ `schema.prisma`, หรือทำ npm workspaces ให้ `@prisma/client` ถูก hoist/symlink จุดเดียว
