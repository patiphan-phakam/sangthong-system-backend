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

ยังไม่อยู่ในรอบนี้: ลูกหนี้ / CN ลูกค้า (ยอดลูกหนี้จริงยังอยู่ MemberSoft — รอยืนยันกับพี่แจ็คก่อน), นำยอดคาดการณ์จาก PO ไปหักงบเงินสด (`/budgets/usage` ยังนับเฉพาะหนี้จริง)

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

## เจ้าหนี้รอบ 2 — รายงาน / หลักฐานการจ่าย / คาดการณ์จาก PO / ใบวางบิล (2026-12-15)

ผู้ใช้เลือก 2026-12-15 ทั้ง 4 อย่าง · โค้ดอยู่ `src/ap.controller.ts` (ใช้ `remaining()` ของ `finance.controller.ts`), กฎใน `src/rules.ts` (`agingBucket`, `noteMatch`, `forecastAmount`)

| Endpoint | สิทธิ์ | ทำอะไร |
|---|---|---|
| `GET /reports/aging?asOf` | payable.view | ยอดค้างต่อผู้ขาย: ยังไม่ถึงกำหนด / เกิน 1–30 / 31–60 / 61–90 / >90 วัน + CN ที่ยังไม่หัก + สุทธิ |
| `GET /reports/statement?supplierId&from&to` | payable.view | ยอดยกมา + ตั้งหนี้ (+) จ่าย (−) CN ที่ได้รับ (−) เรียงตามวัน (เวลาไทย) + คงเหลือ — ค่าเริ่ม 90 วันล่าสุด |
| `GET /reports/po-forecast?supplierId` | payable.view | PO ค้างรับจาก purchasing `internal/po-forecast` → ยอดหนี้ที่คาด (ก่อน VAT − ส่วนลดเงินสด + VAT) + วันครบกำหนด (`dueDate()` จากวันรับที่คาด) · ต้องมี `purchasing=` ใน `PEER_URLS` (ไม่มี/ล่ม = คืน `error` ไม่ล้ม) |
| `GET /reports/cash-plan?from&to&group=day\|week\|month&supplierId` | payable.view | แผนเงินจ่าย: หนี้ที่ครบกำหนด (ยอดค้าง) + คาดการณ์จาก PO ต่อช่วง, เกินกำหนดแล้วรวมเป็นแถว `overdue`, ช่วง ≤ 400 วัน |
| `GET /billing-notes?supplierId&status`, `GET /billing-notes/:id` | payable.view | ใบวางบิลจากผู้ขาย + ผลเทียบต่อบรรทัด `match` / `diff` / `paid` / `not_found` + `missing` (หนี้ที่ครบกำหนดภายในวันวางบิลแต่ไม่อยู่ในใบ) + `summary.system` = ยอดที่ควรจ่ายตามระบบ |
| `POST /billing-notes`, `POST /billing-notes/:id/void` | billing_note.manage | รับใบวางบิล `BN-ปี-เลข` `{supplierId, supplierNoteNo?, noteDate, collector?, note?, lines:[{invoiceNo, claimed}]}` (≤ 300 บรรทัด, เลข Invoice ห้ามซ้ำ) · ยกเลิกต้องมีเหตุผล เฉพาะใบ `open` |
| `POST /payments` `billingNoteId?` | payment.create | จ่ายตามใบวางบิล → ใบเป็น `paid` + เก็บ `paymentId` (ผู้ขายต้องตรง ใบต้อง `open`) |
| `GET /attachments?entityType&entityId`, `GET /attachments/:id/file` | payment.view | ไฟล์แนบ (ตาราง `attachment` ที่มีตั้งแต่รอบแรก) |
| `POST /attachments` (multipart `file`, `entityType` payment\|billing_note\|supplier_credit\|payable, `entityId`, `kind` slip\|cheque\|receipt\|billing_note\|cn_doc\|other) | attachment.upload | ตรวจชนิดจากเนื้อไฟล์ (JPG/PNG/WEBP/PDF) ≤ 8 MB, เก็บ `UPLOAD_DIR/<เดือน>/<uuid>.<ext>`, เก็บ 5 ปี (`retainUntil`) · `GET /payments` มี `attachments` = จำนวนไฟล์ |

- **ยอดที่จ่ายยึดระบบ** (REQ-FINANCE-004 / V-32, V-33): ใบวางบิลเป็นแค่สิ่งที่บริษัทเรียก — หน้าจ่ายเติมยอดค้างในระบบ ส่วนต่างให้ถามผู้แทน
- migration `20261226000000_billing_note`: `billing_note` (แก้ได้เฉพาะตอน `open`, ห้ามลบ — trigger `billing_note_guard`) + `billing_note_line` (append-only)
- ⚠️ production: ต้อง mount volume ให้ `UPLOAD_DIR` ของ finance (`tools/deploy/server/run-services.sh` ทำให้แล้ว) และเพิ่มสิทธิ์ใหม่ `billing_note.manage`, `attachment.upload` (ค่าเริ่ม finance/payer/approver)

## แจ้งเตือนกลาง (เพิ่ม 2026-12-15)

`GET /internal/alerts` (`src/alerts.internal.ts`, header `x-internal-key`) คืนเรื่องที่ยังค้างให้ service notify ดึงไปทำกระดิ่งบนแถบด้านบน — รายการเรื่อง/สิทธิ์/ลิงก์ของ service นี้ดูตารางใน [`../notify/CLAUDE.md`](../notify/CLAUDE.md)
