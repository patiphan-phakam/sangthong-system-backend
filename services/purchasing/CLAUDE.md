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

เหตุการณ์ (outbox → `PEER_URLS`): `po.approved` → finance, `goods.received` → inventory + finance (ส่งซ้ำได้ ปลายทางกันทำซ้ำด้วย eventId); bridge ยังไม่รับ — เพิ่มเมื่อ membersoft-bridge มีช่องรับ

ยังไม่อยู่ในรอบนี้: ดีล, ลิงก์ผู้แทน/รอบต่อรอง, รับของไม่มี PO (โครงตารางรองรับแล้ว), แนบรูป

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
