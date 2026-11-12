# service: purchasing

ผู้ขาย แผนก เซลล์ ตั้งค่าการซื้อรายสินค้า PO + สถานะ + อนุมัติ, รับสินค้า (GRN) + ความต่าง + คำขออนุมัติรับไม่ตรง, ไม่รับ/ตีกลับ — path `/api/purchasing/*`, port 4200

| Endpoint | บทบาท | ทำอะไร |
|---|---|---|
| `GET /me` | ทุกคนที่ login | username + บทบาทของผู้ใช้ — หน้าบ้านใช้ซ่อน/แสดงปุ่ม (API ยังตรวจสิทธิ์เองทุกครั้ง) |
| `GET/POST /suppliers`, `PATCH /suppliers/:id`, `POST /suppliers/:id/departments`, `POST /departments/:id/reps` | approver (อ่านได้ทุกคน) | ผู้ขาย/แผนก/เซลล์ |
| `GET/PUT /product-settings/:proId` | approver | ผู้ขาย/แผนก/หน่วยซื้อของสินค้า |
| `GET/POST /pos`, `GET /pos/:id`, `PUT /pos/:id/lines`, `PUT /pos/:id/cash` | buyer, approver | PO + ส่วนลดเงินสดทั้งใบ |
| `POST /pos/:id/submit · approve · return-to-draft · send · agree · cancel`, `POST /pos/:id/lines/:lineId/close` | ตามขั้น | สถานะตาม spec ข้อ 4 |
| `POST /pos/:id/receipts` | receiver, approver | รับของ — รายการที่ต้องอนุมัติพักเป็นคำขอ |
| `GET /receipt-approvals`, `POST /receipt-approvals/:id/approve · reject` | approver | อนุมัติรับไม่ตรง |
| `POST /pos/:id/rejections`, `GET /rejections`, `GET /reject-reasons` | receiver, approver | ไม่รับ/ตีกลับ |
| `GET /receipts`, `GET /audit` | ทุกคน / approver | ประวัติรับ, ประวัติทุกการกระทำ |
| `GET /product-settings` | ทุกคน | ตั้งค่าการซื้อรายสินค้า (ผู้ขาย/แผนก/หน่วยซื้อ + ตัวคูณ, ROP, เดือนที่ให้พอขาย) |
| `GET /deals`, `POST /deals`, `PUT /deals/:id`, `POST /deals/:id/active`, `POST /deals/preview` | buyer, approver (อ่าน/preview ทุกคน) | ดีลรายสินค้า (แถมหลายช่อง ส่วนลดต่อกัน ส่วนลดเงินสด ช่วงวันที่) — สร้าง/แก้ PO ระบบคิดราคา/แถมจาก `dealSel` เอง (`src/deals.ts`, `src/deal-calc.ts`) |
| `GET /deal-submissions`, `POST /deal-submissions/:id/approve · reject` | buyer, approver | ดีลที่ผู้แทนเสนอ ร้านตรวจก่อนใช้ |
| `GET/POST /rebates` | buyer, approver | เป้ายอดซื้อ + ยอดซื้อสะสมจากใบรับ |
| `GET /reorder`, `POST /reorder/create-pos`, `POST /reorder/sync-sales` | ทุกคน / buyer, approver | ถึงจุดสั่งซื้อ (spec 3.1–3.7): ยอดขายจาก core (`sales_monthly` ดึงทุก 6 ชม.), สต๊อกจาก inventory, ค้างรับจาก PO; สร้างร่าง PO แยก/รวม ตามแผนก/บริษัท (`src/reorder-calc.ts`) |
| `POST /rep-links`, `GET /rep-links`, `POST /rep-links/:id/revoke`, `POST /pos/:id/rounds` | buyer, approver | ลิงก์ผู้แทน (token เก็บแค่ sha256, อายุ 30 วัน) + ร้านแก้กลับ |
| `GET /public/rep/:token`, `POST /public/rep/:token/pos/:poId/rounds`, `GET /public/rep-deals/:token`, `POST /public/rep-deals/:token/submissions` | ไม่ต้อง login (token) | หน้าผู้แทน: ตอบ/แก้ PO เป็นรอบ, เสนอดีลของสินค้าแผนกตัวเอง |

เหตุการณ์ (outbox → `PEER_URLS`): `po.approved` → finance, `goods.received` → inventory + finance (ส่งซ้ำได้ ปลายทางกันทำซ้ำด้วย eventId); bridge ยังไม่รับ — เพิ่มเมื่อ membersoft-bridge มีช่องรับ

ส่ง PO = บันทึกรอบ 1 (ต้นฉบับ); ยืนยันข้อตกลง = ใช้ค่ารอบล่าสุดของผู้แทนกับบรรทัด PO และเตือนถ้ายอดเกินที่อนุมัติ

`PEER_URLS` ต้องมี `core=` (ดึงยอดขาย — เรียก core ด้วย token ของ service ที่เซ็นด้วย `CORE_JWT_SECRET`) และ `inventory=` (สต๊อก)

ยังไม่อยู่ในรอบนี้: รับของไม่มี PO (โครงตารางรองรับแล้ว), แนบรูป, PDF ใบสั่งซื้อ, ยกเลิก PO ค้าง 30 วันอัตโนมัติ

## Dev commands (จากโฟลเดอร์นี้)

```bash
npm install            # หรือบนเครื่อง dev ที่ดิสก์เต็ม: ln -s ../membersoft-bridge/node_modules node_modules (dependency ชุดเดียวกัน)
npm run generate       # prisma generate → generated/prisma นอก src เพราะ tsc ไม่ copy .js ของ client เข้า dist (client แยกต่อ service ไม่ใช้ @prisma/client ร่วม)
npm test               # jest — กฎธุรกิจใน src/rules.ts
npm run dev            # nest start --watch (อ่าน .env)
npm run migrate:deploy # ใช้ migrate deploy เท่านั้น ห้าม db push / migrate dev บน DB ที่มีข้อมูล
```

## Docker & CI

- `docker build -f services/purchasing/Dockerfile -t sangthong-purchasing .` — **รันจาก root ของ repo**; image ไม่รัน migrate เอง
- CI: [`.github/workflows/ci-purchasing-inventory-finance.yml`](../../.github/workflows/ci-purchasing-inventory-finance.yml) — unit + e2e บน Postgres ชั่วคราว + docker build (ไม่ push / ไม่ deploy)
- e2e ข้าม 3 service: `CORE_JWT_SECRET=… INTERNAL_EVENT_KEY=… node test/e2e-flow.mjs` — ⚠️ เขียนข้อมูลจริง ใช้กับ DB dev ในเครื่องหรือ CI เท่านั้น

## ฐานข้อมูล

- schema `purchasing` ของตัวเอง, user `purchasing_app` ([scripts/db/create-purchasing-user.sql](scripts/db/create-purchasing-user.sql)) — ไม่แตะ `public` ของ core
- ไม่มี FK ข้าม schema: สินค้าอ้าง `pro_id`, ผู้ใช้อ้าง username ใน token ของ core
- `audit_log` แก้/ลบไม่ได้ (trigger `forbid_change` ใน migration แรก)
- ⚠️ production: สร้าง user / migrate ต้องให้ผู้ใช้อนุมัติก่อนทุกครั้ง (กฎใน root CLAUDE.md)

## สิทธิ์

token มาจาก core (`Authorization: Bearer`, HS256, `CORE_JWT_SECRET`) — บทบาทอ่านจาก env `PURCHASING_ROLES` ชั่วคราว จนเชื่อม Role/Module ของ core; ช่อง `internal/events` ใช้ header `x-internal-key`

อ้างอิงการออกแบบ: [docs/design/DB-DESIGN-po-receiving-ap.md](../../../docs/design/DB-DESIGN-po-receiving-ap.md) (repo เอกสาร all_feature)
