# service: finance

เจ้าหนี้ผู้ขาย การจ่ายเงิน CN บริษัท งบเงินสด — path `/api/finance/*`, port 4400

| Endpoint | บทบาท | ทำอะไร |
|---|---|---|
| `GET /me` | ทุกคนที่ login | username + บทบาทของผู้ใช้ — หน้าบ้านใช้ซ่อน/แสดงปุ่ม (API ยังตรวจสิทธิ์เองทุกครั้ง) |
| `POST /internal/events` | x-internal-key | `goods.received` → ตั้งหนี้ตาม Invoice (รวมใบรับหลายครั้งใน Invoice เดียว), วันครบกำหนดตามเครดิต/รวมจ่ายรายเดือน, ส่วนลดเงินสดทั้งใบ |
| `GET /payables` | finance, approver | เจ้าหนี้ค้าง + ยอดคงเหลือ |
| `GET /payments`, `POST /payments` | finance/payer/approver · payer, approver | ประวัติการจ่าย · จ่าย 1 ครั้งตัดหลายใบ |
| `GET /supplier-credits` (+ ยอดเหลือ), `POST /supplier-credits`, `POST /supplier-credits/:id/allocate`, `POST /supplier-credits/:id/close-short` | finance / approver | CN บริษัททุกหัวข้อ หักเจ้าหนี้ได้; ได้น้อยกว่าควร ปิดพร้อมเหตุผล |
| `GET /budgets`, `PUT /budgets`, `GET /budgets/usage?at=` | finance / approver | งบรวม/รายบริษัท วัน/สัปดาห์/เดือน + ยอดใช้งบตามวันครบกำหนด |

ยังไม่อยู่ในรอบนี้: หลักฐานการจ่าย (แนบรูป), ยอดคาดการณ์จาก PO (อ่านจาก purchasing), CN ลูกค้า

## Dev commands (จากโฟลเดอร์นี้)

```bash
npm install            # หรือบนเครื่อง dev ที่ดิสก์เต็ม: ln -s ../membersoft-bridge/node_modules node_modules (dependency ชุดเดียวกัน)
npm run generate       # prisma generate → generated/prisma นอก src เพราะ tsc ไม่ copy .js ของ client เข้า dist (client แยกต่อ service ไม่ใช้ @prisma/client ร่วม)
npm test               # jest — กฎธุรกิจใน src/rules.ts
npm run dev            # nest start --watch (อ่าน .env)
npm run migrate:deploy # ใช้ migrate deploy เท่านั้น ห้าม db push / migrate dev บน DB ที่มีข้อมูล
```

## Docker & CI

- `docker build -f services/finance/Dockerfile -t sangthong-finance .` — **รันจาก root ของ repo**; image ไม่รัน migrate เอง
- CI: [`.github/workflows/ci-purchasing-inventory-finance.yml`](../../.github/workflows/ci-purchasing-inventory-finance.yml) — unit + e2e บน Postgres ชั่วคราว + docker build (ไม่ push / ไม่ deploy)

## ฐานข้อมูล

- schema `finance` ของตัวเอง, user `finance_app` ([scripts/db/create-finance-user.sql](scripts/db/create-finance-user.sql)) — ไม่แตะ `public` ของ core
- ไม่มี FK ข้าม schema: สินค้าอ้าง `pro_id`, ผู้ใช้อ้าง username ใน token ของ core
- `audit_log` แก้/ลบไม่ได้ (trigger `forbid_change` ใน migration แรก)
- ⚠️ production: สร้าง user / migrate ต้องให้ผู้ใช้อนุมัติก่อนทุกครั้ง (กฎใน root CLAUDE.md)

## สิทธิ์

token มาจาก core (`Authorization: Bearer`, HS256, `CORE_JWT_SECRET`) — บทบาทอ่านจาก env `FINANCE_ROLES` ชั่วคราว จนเชื่อม Role/Module ของ core; ช่อง `internal/events` ใช้ header `x-internal-key`

อ้างอิงการออกแบบ: [docs/design/DB-DESIGN-po-receiving-ap.md](../../../docs/design/DB-DESIGN-po-receiving-ap.md) (repo เอกสาร all_feature)

## แก้ใบรับสินค้า (2026-12-14)

- `POST /internal/payable-paid {supplierId, invoiceNo}` (x-internal-key) → `{paid, found, status}` — purchasing ไม่ให้แก้ใบรับที่หนี้จ่ายไปแล้ว
- `goods.adjusted` — Invoice เดิม: ลดยอดตามส่วนต่าง (ยอดคำนวณด้วย `amounts()` ชุดเดียวกับ `goods.received`); เปลี่ยนเลข Invoice: ถอนออกจากหนี้เดิม (ไม่มี GRN เหลือและยอด ≈ 0 → `void`) แล้วเพิ่ม/สร้างหนี้ของเลขใหม่ (ครบกำหนดตามเครดิต) · ไม่พบหนี้ของ Invoice เดิม = ล้มให้ outbox ส่งซ้ำ
