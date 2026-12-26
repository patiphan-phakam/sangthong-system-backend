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

ยังไม่อยู่ในรอบนี้: นำยอดคาดการณ์จาก PO ไปหักงบเงินสด (`/budgets/usage` ยังนับเฉพาะหนี้จริง) · ลูกหนี้ดูหัวข้อ "ลูกหนี้ช่วงที่ 1" ด้านล่าง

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
| `GET /reports/aging?asOf` | payable.view | ยอดค้างต่อผู้ขาย: ยังไม่ถึงกำหนด / เกิน 1–30 / 31–60 / 61–90 / >90 วัน + CN ที่ยังไม่หัก + สุทธิ · `months` + `monthLabels` = อายุบิลนับจากวันที่บิล 1 / 2 / 3 / เกิน 3 เดือน (1 เดือน = 30 วัน — VAL-0021 R20-B1, `AP_MONTH_EDGES`) |
| `GET /reports/statement?supplierId&from&to` | payable.view | ยอดยกมา + ตั้งหนี้ (+) จ่าย (−) CN ที่ได้รับ (−) เรียงตามวัน (เวลาไทย) + คงเหลือ — ค่าเริ่ม 90 วันล่าสุด |
| `POST /ap/opening {rows, apply?, cutoff?}` | ap.import | ยอดยกมาเจ้าหนี้จาก `ap-open.csv` (master-data `import-membersoft`, VAL-0026 R24-M1 รายบิล) — ผู้ขาย = รหัส MemberSoft → purchasing `internal/suppliers/resolve {codes}` (ต้องมี `purchasing=` ใน `PEER_URLS`) · ตั้ง `payable` ยอด = ค้าง (`subtotal = total`, `vat 0`), `po_no = OPENING`, วันครบกำหนดว่าง/ก่อนวันบิล = วันบิล · ไม่ส่ง apply = ดูผลก่อน · ซ้ำ (ผู้ขาย + เลขที่) = ข้าม · ค้างติดลบ / ไม่พบผู้ขาย = ไม่นำเข้า (อยู่ใน issues) · ≤ 3,000 แถว/ครั้ง — หน้าเว็บ `/page/finance/opening` | · body ≤ 2mb (`useBodyParser` ใน bootstrap — ค่าเริ่ม 100KB ไม่พอ)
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

## ลูกหนี้ช่วงที่ 1 (เพิ่ม 2026-12-19 — VAL-0016, แบบ workspace `../../../docs/design/AR-DESIGN-v1.md`)

ผู้ใช้ยืนยัน (R16-A1): ตัดหนี้ลูกค้าย้ายมาระบบใหม่ทั้งหมด · โค้ด `src/ar.controller.ts` (http), `src/ar.service.ts` (เหตุการณ์ + ล็อก + ยอดตัด), กฎใน `src/rules.ts` (`arDueDate`, `planOldestFirst`, `checkArPlan` — unit test ใน `rules.spec.ts`)

ตาราง (migration `20261227000000_ar_phase1`):
- `ar_invoice` หนี้ 1 แถวต่อบิล (`source` opening/core_bill/pos/web/manual + `source_ref` unique, `kind` bill/credit, snapshot ลูกค้า + ผู้ดูแลร้าน, `due_date` คำนวณตอนตั้งแล้วเก็บ) · ยอดคงค้าง = `amount` − ผลรวม `ar_allocation` · ลบไม่ได้ แก้ได้แค่สถานะ/เหตุผลยกเลิก (`ar_invoice_guard`)
- `ar_receipt` รับเงิน: `RR-ปี-เลข` ตอนบันทึก → `RC-ปี-เลข` ตอนยืนยัน · `plan` = บิลที่จะตัด · CHECK `confirmed_by <> recorded_by` · ยืนยันแล้วทำได้แค่ void · ปิดแล้วแก้ไม่ได้ (`ar_receipt_guard`)
- `ar_allocation` ยอดตัด append-only (`forbid_change`) — ยกเลิกใบเสร็จ = แถวติดลบอ้าง `reverses_id`

| Endpoint | สิทธิ์ | ทำอะไร |
|---|---|---|
| `GET /ar/summary?q&salesRep&overdue=1` | ar.view | ร้านที่มียอดค้าง: บิล, ยอดค้าง, เกินกำหนด (+จำนวนวันนานสุด), ครบกำหนดเก่าสุด, ใบลดหนี้ยกมาที่ยังไม่หัก, สุทธิ, เงินรอยืนยัน · `overdue=1` = รายชื่อโทรตาม |
| `GET /ar/customers/:code?all=1` | ar.view | ร้านเดียว: บิล (ค้างก่อน; all = รวมที่จบแล้ว) + ประวัติรับเงิน + เครดิตจากข้อมูลหลัก (ข้อมูลหลักล่ม = ไม่มีส่วนนี้ หน้ายังใช้ได้) |
| `GET /ar/invoices?docNo` | ar.view | ค้นบิลจากเลขที่ |
| `POST /ar/opening {rows, apply?, cutoff?}` | ar.import | ยอดยกมาจาก `ar-open.csv` (master-data `import-membersoft`) — ไม่ส่ง apply = ดูผลก่อน · ซ้ำ (ชนิด:เลขที่) = ข้าม · `*-CN` หรือค้างติดลบ = `kind credit` · ลูกค้าไม่พบในข้อมูลหลัก = นำเข้าด้วยรหัส MemberSoft + อยู่ใน issues · ≤ 3,000 แถว/ครั้ง |
| `GET /ar/receipts?status&customerCode&method&from&to`, `GET /ar/receipts/:id` | ar.view | รายการ (+ จำนวนไฟล์แนบ) · ใบเดียว + `planDetail` (ยอดค้างตอนนี้) + ไฟล์แนบ |
| `POST /ar/receipts {customerCode, method, amount, receivedAt?, ref?, chequeBank/No/Date?, note?, plan?}` | ar.receipt.create | บันทึกรับเงิน (หนี้ยังไม่ลด — **ยกเว้นเงินสดหน้าร้าน** `cash_counter`: ตัดหนี้ + ออก RC ทันที `confirmedBy = auto:cash_counter`, VAL-0017 R17-A3; ผู้ยืนยันตรวจทีหลังที่ตรวจเงินรายวัน) · ไม่ส่ง plan = ตัดเก่าสุดก่อน (ครบกำหนด → วันที่บิล → เลขที่) · plan รวมต้อง = ยอดรับ แต่ละบิล ≤ ยอดค้าง (รับเกิน = 400, เงินล่วงหน้าช่วงที่ 2) · ตอบ `overlap` = รายการรอยืนยันอื่นที่ตัดบิลเดียวกัน |
| `POST /ar/receipts/:id/confirm` | ar.receipt.confirm | คนละคนกับคนบันทึก (403) · โอนต้องมีไฟล์ `slip`, เช็คต้องมี `cheque` · ตรวจยอดค้างซ้ำภายใต้ advisory lock ต่อร้าน → ตัดหนี้ + ออก RC (ยอดเปลี่ยนไป = 400 ให้ไม่ผ่านแล้วบันทึกใหม่) |
| `POST /ar/receipts/:id/reject {reason}` · `cancel {reason?}` · `void {reason}` | confirm · create (ของตัวเอง) หรือ confirm · ar.receipt.void | ไม่ผ่าน (เงินไม่เข้า) · ยกเลิกก่อนยืนยัน · ยกเลิกใบเสร็จหลังยืนยัน = หนี้กลับ |
| `GET /ar/daily?date` | ar.view | ตรวจเงินรายวัน: ช่องทาง × คนบันทึก × รอ/ยืนยัน/ไม่ผ่าน |
| `POST /internal/events` `ar.invoice` `{source, sourceRef, docNo, customerId\|customerCode\|legacyCode, billDate, amount, creditDays?, billingCycle?, billingDay?, channel?, seller?, by?}` · `ar.invoice.void {source, sourceRef, reason?}` | x-internal-key | ตั้งหนี้จากบิลเครดิต (ไม่ส่งเครดิต = ของข้อมูลหลัก, เครดิต 0 = เงินสด ไม่ตั้งหนี้ — VAL-0012 D-05) · ครบกำหนด รายใบ = วันที่บิล + เครดิต, รายเดือน = วันวางบิลของรอบ (null = สิ้นเดือน) + เครดิต · ซ้ำ = duplicate · ยกเลิกได้เฉพาะบิลที่ยังไม่มีรับชำระ |

- ไฟล์แนบใช้ตาราง `attachment` เดิม (`entityType=ar_receipt`, kind slip/cheque/other) — ดู/แนบด้วยสิทธิ์ลูกหนี้ (`ar.view` / `ar.receipt.create`) แยกจากเจ้าหนี้ · แนบได้เฉพาะรายการที่ยังไม่ปิด
- ต้องมี `master=` ใน `PEER_URLS` (หาลูกค้า/เครดิต — ไม่มี = นำเข้ายอดยกมาไม่ได้, event ต้องส่ง `customerName` เอง)
- บทบาท (`FINANCE_ROLES`): `ar_clerk` ผู้บันทึก (ผู้รับออเดอร์/หน้าร้าน/คนขับ), `ar_confirmer` ผู้ยืนยันเงินเข้า (พี่เจี๊ยบ), `finance`, `approver` — ค่าเริ่มดู `src/permissions.catalog.ts` แก้ได้ที่หน้าตั้งค่าสิทธิ์
- แจ้งเตือน: `ar:receipts:pending` (kind `ar_receipt`) รับเงินรอยืนยัน → `ar.receipt.confirm`
- e2e: `set -a && . ./.env && set +a && node test/e2e-ar.mjs` (94 ข้อ รวมช่วงที่ 2 + อายุหนี้, ต้องเปิด finance + master-data, ผู้ใช้บันทึก `AR_E2E_RECORDER` (ค่าเริ่ม dev_tester) ต้องมี approver + finance และ customer_credit.manage ใน master, ผู้ยืนยัน `AR_E2E_CONFIRMER` (jiab) มี finance, ผู้อนุมัติคืนเงิน `AR_E2E_APPROVER` (jack) มี approver) — CI รันด้วย jack/jiab
- **ยังไม่ทำ (ช่วงถัดไป)**: ฟีดบิลจาก core/ecommerce/POS เข้า `ar.invoice` (ยังไม่มีต้นทางส่ง — Q-0313 ระบบออกบิลขายส่ง), ส่วนต่างเงินสดคนขับ (รอฟีดเงินสดรายบิลจากหน้าคนขับ), ตรวจวงเงินตอนขาย (ช่วงที่ 3), Statement / ใบวางบิล / โทรตาม / LINE (ช่วงที่ 4) — อายุหนี้แบบช่วงทำแล้ว (หัวข้อถัดไป)
- ⚠️ production/UAT: migrate finance + master-data, เพิ่ม `master=` ใน PEER_URLS ของ finance, ตั้งบทบาท ar_* — ทำตาม runbook โดยผู้ใช้

## ลูกหนี้ช่วงที่ 2 (เพิ่ม 2026-12-19 — VAL-0016 R16-A4/A5/A10, VAL-0017 R17-A1/A4/A5)

โค้ด `src/ar-settle.controller.ts` (เอกสารตัดหนี้), `src/ar.controller.ts` (รับเงิน: หัก ณ ที่จ่าย, เงินล่วงหน้า, เช็คคืน), `src/ar.service.ts` (`ar.credit` / พักร้าน) · migration `20261229000000_ar_phase2`

- **รับเกิน = เงินรับล่วงหน้า**: `POST /ar/receipts` ยอดตัดรวมน้อยกว่า (ยอดรับ + หัก ณ ที่จ่าย) ได้ (ไม่มีบิลค้าง = ล่วงหน้าทั้งก้อน) → ตอบ `advance` · ตอนยืนยันสร้าง `ar_invoice` kind `credit` source `advance` sourceRef = id ใบรับ, docNo = เลข RC · `ar_receipt.advance_amount` · ยกเลิกใบเสร็จได้เมื่อเงินล่วงหน้ายังไม่ถูกใช้ (ยกเลิกเครดิตทั้งก้อน)
- **หัก ณ ที่จ่าย**: `whtAmount` (< ยอดรับ) · ยอดตัดหนี้ = amount + wht · ยืนยันต้องมีไฟล์ `wht_cert` · เงินสดหน้าร้านที่มีหัก ณ ที่จ่าย = รอยืนยันตามปกติ (ไม่ออกทันที)
- **เช็คคืน** `POST /ar/receipts/:id/bounce {reason}` (`ar.receipt.void`): ใบเสร็จเช็คที่ยืนยันแล้ว → สถานะ `bounced` · บิลเดิมคงจ่ายแล้ว · เงินล่วงหน้าจากเช็คที่ยังไม่ใช้ถูกตัดทิ้ง (เอกสาร `bounce`) · ตั้งหนี้ `cheque_return` = ยอดเช็ค − ส่วนที่ตัดทิ้ง ครบกำหนดวันนี้ · พักร้านในข้อมูลหลัก (`internal/customers/:id/hold`, ไม่สำเร็จไม่ล้ม — ตอบ `hold.ok/error`) · ไม่เก็บค่าธรรมเนียม
- **เอกสารตัดหนี้** `ar_settlement` `AJ-ปี-เลข` + `ar_allocation.settlement_id` (แถวยอดตัดมาจากใบรับ หรือเอกสาร อย่างใดอย่างหนึ่ง — CHECK) · trigger `ar_settlement_guard` (ลบไม่ได้, ทำแล้วทำได้แค่ยกเลิก) · CHECK คืนเงิน ผู้อนุมัติ ≠ ผู้ขอ

| Endpoint | สิทธิ์ | ทำอะไร |
|---|---|---|
| `GET /ar/settlements?customerCode&status&kind`, `GET /ar/settlements/:id` | ar.view | รายการ (+ จำนวนไฟล์แนบ) · ใบเดียว + `billsDetail`/`creditsDetail` + ไฟล์ |
| `POST /ar/credit-apply {customerCode, amount?, bills?, credits?, note?}` | ar.credit.apply | หักเครดิต (เงินล่วงหน้า/CN/ใบลดหนี้ยกมา) กับบิล — ไม่ส่ง = เก่าสุดก่อนทั้งสองฝั่ง, amount = min(เครดิต, หนี้) · ทำทันที |
| `POST /ar/refunds {customerCode, amount, reason, method: transfer\|cash\|cheque, refundRef?, credits?}` | ar.refund.request | ขอคืนเงินจากเครดิต → `requested` (ยังไม่ตัดเครดิต) |
| `POST /ar/settlements/:id/approve {refundRef?}` | ar.refund.approve | คนละคนกับผู้ขอ (403) · ต้องมีไฟล์ `refund_slip` (entityType `ar_settlement`) · ตรวจเครดิตซ้ำใต้ล็อก แล้วตัด |
| `POST /ar/settlements/:id/reject {reason}` | ar.refund.approve หรือผู้ขอเอง | ไม่อนุมัติ / ยกเลิกคำขอ |
| `POST /ar/writeoffs {customerCode, kind: writeoff\|rounding, amount, reason, bills?}` | ar.writeoff | หนี้สูญ / ปัดเศษ (≤ `roundingMax` ค่าเริ่ม 50 บาท) · เหตุผลบังคับ |
| `POST /ar/settlements/:id/void {reason}` | ar.credit.apply (หักเครดิต) / ar.writeoff (หนี้สูญ, ปัดเศษ) | ยกเลิก = แถวกลับรายการ · คืนเงินที่อนุมัติแล้ว/เช็คคืน ยกเลิกไม่ได้ |
| `GET /ar/settings`, `PUT /ar/settings {roundingMax?, agingEdges?}` | ar.view · ar.settings | `app_setting.ar_settings` — ส่งเฉพาะค่าที่จะเปลี่ยน · `agingEdges` = ขอบบนช่องอายุหนี้ (วัน, 1–8 ช่อง เรียงน้อย→มาก, ค่าเริ่ม `[7,14,21,30]`) |
| `POST /internal/events` `ar.credit {source: returns_cn, sourceRef, docNo, coreCusId, customerName, date, amount, settle?}` · `ar.credit.void {source, sourceRef, reason}` · `POST /internal/ar-credit-used {source, sourceRef}` | x-internal-key | CN ลูกค้าจากระบบคืน → เครดิตของร้าน (หาลูกค้าด้วย `coreIds` ใน master — ไม่พบ = รหัส `CORE-<cus_id>`) · ยกเลิกได้เมื่อยังไม่ใช้ (ใช้แล้ว = ไม่ทำ + log) · ระบบคืนถามยอดใช้ไปก่อนยกเลิก CN |

- สิทธิ์ใหม่ (ค่าเริ่ม): `ar.credit.apply` finance/approver/ar_confirmer · `ar.refund.request` finance/ar_confirmer · `ar.refund.approve` approver (พี่แจ็ค) · `ar.writeoff` approver · `ar.settings` approver
- ไฟล์แนบ kind ใหม่ `wht_cert`, `refund_slip`; entityType ใหม่ `ar_settlement` (แนบได้เฉพาะคำขอคืนเงินที่รออนุมัติ — ผู้ขอหรือผู้อนุมัติ)
- แจ้งเตือน `ar:refunds:pending` (kind `ar_refund`) → `ar.refund.approve`
- ⚠️ UAT/production: migrate finance ก่อนสลับ image · CN จากระบบคืนเข้าลูกหนี้เมื่อเปิด `AR_OWNS_CN=true` ที่ returns (ดู returns `CLAUDE.md`)

## เจ้าหนี้: ค้นเลข Invoice / ผู้แทนเซ็นรับเงิน / ใบยืนยันการชำระ (เพิ่ม 2026-12-20 — SRC-0101 B2, B4)

- `GET /payables?q=` ค้นเลข Invoice (มีคำนี้อยู่, ไม่สนตัวพิมพ์, ≤ 50 ตัว) ทุกผู้ขาย — หน้าเว็บติ๊กจ่ายได้ทีละผู้ขายเหมือนเดิม
- `GET /payments/:id` (payment.view) — การจ่ายใบเดียว + บิลที่ตัด (invoiceNo, invoiceDate, dueDate, total, poNo) + `files` ทั้งหมด · ใช้ที่หน้าพิมพ์ `/print/payment-confirm/:id`
- ไฟล์แนบ kind ใหม่ `signature` = ผู้แทนเซ็นบนจอ (PNG จาก canvas) — แนบได้เฉพาะ `entityType=payment` และต้องมี `label` = ชื่อผู้เซ็น · คอลัมน์ใหม่ `attachment.label` (migration `20261230000000_attachment_label`) ใช้กับทุก kind ได้ (ไม่บังคับ)
- ใบยืนยันการชำระ (A4 ต้นฉบับ + สำเนา): ผู้ขาย, เลขที่, วันที่/วิธีจ่าย, รายการ Invoice, ยอดรวม, ลายเซ็นบนจอล่าสุด (ถ้ามี) หรือเส้นให้เซ็นบนกระดาษ + ชื่อผู้จ่าย


## อายุหนี้ลูกหนี้ + อายุบิลเจ้าหนี้รายเดือน (เพิ่ม 2026-12-21 — VAL-0021 R20-A1/A2/B1)

- `GET /ar/reports/aging?salesRep` (ar.view) — **ณ วันนี้เท่านั้น** (ยอดตัดไม่มีประวัติรายวัน ดูย้อนหลังให้ถูกไม่ได้): ต่อร้าน `buckets[]` = ยอดค้างแยกช่องตามอายุบิล **นับจากวันที่บิล** (วันที่บิล = อายุ 0 อยู่ช่องแรก) ตาม `ar_settings.agingEdges` (ค่าเริ่ม 1–7 / 8–14 / 15–21 / 22–30 / เกิน 30 วัน) + `overdue`/`overdueBills`/`maxDaysOver` (ตามวันครบกำหนด — หน้าเว็บแสดงสีแดง R20-A2) + `credit` (เครดิตที่ยังไม่หัก) + `net` + `oldestBill` · คืน `edges`, `labels`, `totals.buckets`
- กฎใน `src/rules.ts`: `daysBetween`, `ageIndex(days, edges)`, `ageLabels(edges, unit)`, `checkEdges` (1–8 ช่อง, 1–365 วัน, เรียงน้อย→มาก), `AP_MONTH_EDGES = [30, 60, 90]`
- เจ้าหนี้: `GET /reports/aging` เพิ่ม `months` ต่อผู้ขาย + `totals.months` + `monthLabels` (นับจาก `invoice_date`)
- รับหลายช่องทางในครั้งเดียว = บันทึกแยกใบต่อช่องทาง (R20-A2) — ระบบเดิมเป็นแบบนี้อยู่แล้ว (`POST /ar/receipts` 1 ใบ 1 `method`) ไม่ต้องแก้
- e2e-ar เพิ่ม 3 ข้อ (ช่องค่าเริ่ม, ยอดตามช่อง, ตั้งช่วงไม่เรียง = 400) → 94 ข้อ

## ลูกหนี้ช่วงที่ 3: ตรวจเครดิต + อนุมัติขายเชื่อ (เพิ่ม 2026-12-21 — AR-DESIGN-v1 §5, BR-AR-001/002, VAL-0021 R20-P3)

โค้ด `src/ar-credit.controller.ts` (`creditStatus` ใช้ร่วม http/internal) · migration `20261231000000_ar_credit_approval` · e2e `test/e2e-ar-credit.mjs` (40 ข้อ — ต้องเปิด finance + master-data; ผู้อนุมัติ `AR_E2E_APPROVER` (jack) มี approver, `AR_E2E_CONFIRMER` (jiab) ต้อง**ไม่มี** `ar.credit.approve`)

- **ปัญหา** (คำนวณสด): `no_credit` ไม่มีเครดิต (paymentTerm ≠ credit หรือ creditDays ≤ 0 — ห้ามขายเชื่อ อนุมัติไม่ได้ ต้องเปิดเครดิตที่ข้อมูลหลัก) · `on_hold` ถูกพัก · `overdue` บิลค้างเลยวันครบกำหนดเกิน `creditGraceDays` วัน · `over_limit` ยอดค้างสุทธิ (บิล − เครดิตที่ยังไม่หัก) + บิลนี้ > วงเงิน (วงเงิน null = ไม่จำกัด) — 3 ข้อหลัง "เตือน" แต่ต้องมีการอนุมัติที่ใช้ได้จึงขายเชื่อได้ (`ok`)
- `ar_credit_approval`: `kind` once (บิลเดียว ยอด ≤ amount) / until (ขายเชื่อได้ถึงวันที่, ≤ 92 วัน) · สถานะ requested → approved/rejected · approved(once) → used (ตอน `ar.invoice` ส่ง `approvalId` มา — ไม่ตรงร้าน/ใช้ไปแล้ว = ตั้งหนี้ต่อ + ลง audit) · approved → revoked · trigger `ar_credit_approval_guard` (ลบไม่ได้, ปิดแล้วแก้ไม่ได้) + CHECK รูปแบบ/ผู้ตัดสิน/used ต้องมี used_ref · ไม่บังคับผู้อนุมัติ ≠ ผู้ขอ (BR-AR-001 ไม่ได้ระบุ)
- การอนุมัติที่ใช้ได้: until ที่ยังไม่หมด (ไกลสุด) ก่อน แล้ว once ที่ยอดพอ (ก้อนเล็กสุดที่พอ)

| Endpoint | สิทธิ์ | ทำอะไร |
|---|---|---|
| `GET /ar/credit-check?customerId&amount` · `POST /internal/credit-check {customerId, amount}` | ar.view · x-internal-key (sales) | `{customer, credit, eligible, balance, credits, amount, after, available, overdue {bills, amount, maxDaysOver, graceDays}, problems[], approval, pending, ok}` |
| `POST /internal/credit-requests {customerId, amount, by, note?, source?, sourceRef?}` | x-internal-key (sales) | ขออนุมัติ (once) — ไม่มีเครดิต/ขายได้อยู่แล้ว = 400 · คำขอที่รอของคนเดิม = แก้ยอดแทนสร้างใหม่ |
| `GET /ar/credit-approvals?status&customerId` | ar.view | ≤ 300 แถวล่าสุด |
| `POST /ar/credit-approvals {customerId, kind, amount?, untilDate?, reason}` | ar.credit.approve | ผู้อนุมัติเปิดให้ร้านล่วงหน้า (เหตุผลบังคับ) |
| `POST /ar/credit-approvals/:id/approve {kind?, amount?, untilDate?, note?}` · `reject {note}` · `revoke {reason}` | ar.credit.approve | อนุมัติตามยอดที่ขอ หรือเปลี่ยนเป็นยอดอื่น/ถึงวันที่ · ไม่อนุมัติต้องมีเหตุผล · ยกเลิกได้เฉพาะ approved ที่ยังไม่ใช้ |

- `ar_settings.creditGraceDays` (0–90, ค่าเริ่ม 0) ตั้งด้วย `PUT /ar/settings` (ar.settings)
- `ar.credit` รับ `source: pos_return` ด้วย (ใบรับคืนหน้าร้านของบิลขายเชื่อ — หาลูกค้าด้วย `customerId` ข้อมูลหลัก) · `ar.invoice.void` / `ar.credit.void` / `internal/ar-credit-used` ใช้ได้กับ source pos / pos_return
- `GET /ar/summary` และ `GET /ar/reports/aging` รับ `channel=pos` (บิล pos + เครดิต pos_return) / `other` (ที่เหลือ) — รายงานลูกหนี้กรอง "หน้าร้าน" (R20-P3)
- สิทธิ์ใหม่ `ar.credit.approve` ค่าเริ่ม approver + ar_confirmer (พี่แจ็ค/พี่เจี๊ยบ) · แจ้งเตือน `ar:credit:pending` (kind `ar_credit`, ลิงก์ `/page/ar/credit-approvals`)
- ยังไม่ทำ: ตรวจเครดิตที่หน้ารับออเดอร์/เปิดบิลส่ง และเว็บ (ยังไม่มีหน้านั้น — Q-0313/Q-0318)

## ส่วนต่างจากแก้ไขบิลหน้าร้าน (เพิ่ม 2026-12-23 — VAL-0025 R23-E1)

- source ใหม่ `pos_edit` (sourceRef = `<id บิล sales>:<ครั้งที่แก้>`): ยอดเพิ่ม = `ar.invoice` — ส่ง `dueLike {source, sourceRef}` = ใช้วันที่บิล/วันครบกำหนดของหนี้เดิม (ไม่พบ = คิดตามเครดิตปกติ) + `note` · ยอดลด = `ar.credit` source `pos_edit` (เครดิตของร้าน kind credit, `note` = ข้อความจาก sales)
- ยกเลิกบิลที่แก้แล้ว: sales ถาม `internal/ar-credit-used` ของทุกครั้งที่แก้ก่อน แล้วส่ง `ar.invoice.void` / `ar.credit.void` source `pos_edit`
- ช่องทาง "หน้าร้าน" ในรายงาน/ตัวกรอง (`POS_SOURCES`) รวม `pos_edit`

## ลูกหนี้ค้างชำระรายบิล แบบ Membersoft (เพิ่ม 2026-12-23 — VAL-0025 R23-A1)

- `GET /ar/reports/outstanding?q&customerType&province&district&line&salesRep&channel&overdue=1` (ar.view) — **ณ วันนี้**: จัดกลุ่มตามรหัสลูกค้า (เรียงรหัส) → `bills[]` {docNo, kind, source, billDate, dueDate, amount, remaining, daysOver, bucket (null = ในกำหนด), note} · เกินกำหนดนับจาก **วันครบกำหนด** (ต่างจาก `reports/aging` ที่นับจากวันที่บิล) ตามช่อง `ar_settings.overdueEdges` (ค่าเริ่ม `[7,14,21]` → 1–7 / 8–14 / 15–21 / เกิน 21) · เครดิตที่ยังไม่หัก (kind credit) = ยอดติดลบ อยู่ช่องในกำหนด → `total` = สุทธิ · ต่อร้าน `notDue`, `buckets`, `overdue`, `total` + ประเภท/อำเภอ/จังหวัด/สาย จากข้อมูลหลัก · `totals`, `labels`, `options` (ตัวเลือกตัวกรองจากร้านที่มียอดค้าง)
- ประเภท/เขต/สาย มาจาก master `internal/customers/resolve` (`typeCode`, `typeName`, `area {district, province, transportLineRef}` — ที่อยู่จัดส่งก่อน) ทีละ ≤ 2,000 id · ข้อมูลหลักไม่ตอบ = รายงานออกได้ + `warning` แต่ถ้ากรอง 4 อย่างนี้ = 400 · สาย = รหัสอ้างอิง `transportLineRef` (ยังไม่มีชื่อสาย)
- `PUT /ar/settings {overdueEdges}` (ar.settings, ตรวจด้วย `checkEdges`)
- e2e-ar เพิ่ม 5 ข้อ → 99 ข้อ
