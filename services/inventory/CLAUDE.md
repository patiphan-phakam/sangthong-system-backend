# service: inventory

คลัง จุดวาง ล็อต ยอดคงเหลือ ledger สต๊อก ต้นทุน (ถัวเฉลี่ย/FIFO/ตามล็อต — เลือกได้) บาร์โค้ด — path `/api/inventory/*`, port 4300

| Endpoint | บทบาท | ทำอะไร |
|---|---|---|
| `GET /me` | ทุกคนที่ login | username + บทบาทของผู้ใช้ — หน้าบ้านใช้ซ่อน/แสดงปุ่ม (API ยังตรวจสิทธิ์เองทุกครั้ง) |
| `POST /internal/stock-summary` | x-internal-key | ยอดขายได้/ทั้งหมดต่อสินค้า ให้ purchasing คิดจุดสั่งซื้อ |
| `POST /internal/avg-costs` | x-internal-key | ต้นทุนเฉลี่ยต่อหน่วยฐานรายสินค้า — ให้ master-data เตือนขาย/ตั้งราคาต่ำกว่าทุน |
| `POST /internal/events` | x-internal-key | `goods.received` → ล็อต + ledger + ยอด + ต้นทุนเฉลี่ย + ชั้นต้นทุน · `claim.received` (รับของเคลมคืนจากโปร ใบเบิก CL ของ purchasing) → เหมือน `goods.received` แต่ refType `CLR` ต้นทุน 0 · `sale.completed` (จาก sales/POS) → ตัดสต๊อกขายได้ทีละล็อต: ล็อตที่ระบุก่อน แล้วตาม `pickMode` fefo (ค่าเริ่ม)/fifo, movement `sale` refType `POS` + ต้นทุนเฉลี่ย ณ ตอนขาย, สต๊อกไม่พอไม่บล็อก (ลงล็อต UNKNOWN ติดลบ + log `short`) · `sale.revised` (แก้ไขบิลหน้าร้าน) → payload = สภาพบิลล่าสุดทั้งใบ `{ref, revision, pickMode, lines:[{proId, qtyBase, lotNo?}]}` เทียบกับที่บิลตัดไปแล้ว (`POS` / `POS_EDIT` − / `POS_EDIT_BACK` +) → ตัดเพิ่มส่วนต่าง (ล็อตที่ระบุก่อน แล้ว fefo/fifo; ไม่พอ = ล็อต UNKNOWN ติดลบ) refType `POS_EDIT` หรือคืนเข้าล็อต/จุดวางที่บิลตัดไป (ตัดล่าสุดคืนก่อน) refType `POS_EDIT_BACK` · ล็อกต่อบิล · `sale.voided` → คืนทุก movement ของบิล (รวมที่แก้) เข้าล็อต/จุดวางเดิม (refType `POS_VOID`) · `sale.returned` (รับคืนบางรายการ) → movement `customer_return` refType `POS_RETURN` เข้าล็อต/จุดวางที่บิลตัดไป หักที่ใบคืนก่อน ๆ (`priorReturnRefs`) คืนไปแล้ว, `restock: false` → สถานะ `hold`, ล็อตเดิมไม่พอ → ล็อต UNKNOWN · `sale.return_voided` (ยกเลิกใบรับคืน) → ตัดทุก movement `POS_RETURN` ของใบนั้นกลับ (refType `POS_RETURN_VOID`, ล็อต/จุดวาง/สถานะเดิม) |
| `POST /internal/events` (`order.synced`) | x-internal-key | บิลส่งของจาก core (ecommerce `/bill/vender`, แก้บรรทัดบิล, เปลี่ยนสถานะ, ลบบิล) — payload = **สภาพบิลล่าสุดทั้งใบ** `{ref: billId, channel, actor, lines:[{proId, qtyBase}]}` (ยกเลิก/ลบ = `lines: []`) → เทียบกับยอดที่บิลนี้ตัดไปแล้ว (movement refType `ECOM` −, `ECOM_BACK` +) แล้วตัดเพิ่มเฉพาะส่วนต่างแบบ FEFO (ไม่พอ = ล็อต UNKNOWN ติดลบ + log `short`, ไม่บล็อก) หรือคืนเข้าล็อต/จุดวางที่บิลนี้ตัดไป (ตัดล่าสุดคืนก่อน) · ส่งซ้ำ/สลับลำดับได้เพราะคิดจากสภาพสุดท้าย · `pg_advisory_xact_lock` ต่อบิล กันคิดส่วนต่างพร้อมกัน — ตัดจริงไม่ใช่จอง (SRC-0075, VAL-0006) |
| `GET/POST /locations` | ทุกคน / receiver, approver | จุดวาง |
| `GET /stock/:proId`, `GET /stock/:proId/movements` | ทุกคน | ยอดตามล็อต/จุดวาง เรียงหมดอายุก่อน |
| `PUT /cost-settings/:proId` | approver | วิธีคิดต้นทุนรายสินค้า (ค่าเริ่มใน app_setting) |
| `GET /barcodes`, `GET /barcodes/:code`, `POST /barcodes`, `PATCH /barcodes/:code` | ทุกคน | 1 บาร์โค้ด = 1 สินค้า, แปลงแป้นไทยเป็นตัวเลข |
| `DELETE /barcodes/:code` (body `reason`) | barcode_delete | ลบพร้อมเหตุผล |

## ยอดตั้งต้น (`src/tools/import-opening.ts`)

`node dist/tools/import-opening.js [--apply] [--schema=ecom] [--ref=ECOM-OPENING] [--only=…] [--limit=n] [--report=ไฟล์.csv]` — env `INVENTORY_DATABASE_URL` (เขียน) + `SOURCE_DATABASE_URL` (DB ที่มี `<schema>.product_num(pro_id, num)` — อ่านใน transaction READ ONLY) · ecommerce: คัดลอก MySQL `product_num` ไว้ schema `ecom` ก่อน (UAT: `/opt/uat-import/ecom-stage.sh`)

- `num` = จำนวนหน่วยฐาน (หน่วยเล็กสุด) → movement `opening` refType `OPENING` ล็อต `UNKNOWN` (หมดอายุ 2099-12-31 — ล็อตเดียวกับที่ตัดขายตอนสต๊อกไม่พอ จึงหักลบกันเอง) จุดวาง `UNASSIGNED` คลัง `MAIN`
- dry-run เป็นค่าเริ่ม · รันซ้ำได้ (สินค้าที่มี `opening` แล้วข้าม) · `num ≤ 0` ไม่ลง · ไม่มีต้นทุน (ต้นทุนเฉลี่ยเริ่มจากการรับเข้า) · `audit_log` ผู้ทำ `import:opening` ทีละ 200 สินค้า
- **MemberSoft** (VAL-0026 R24-M2 — ยอดตั้งต้น = ยอด MemberSoft คลัง 1): `--csv=stock-opening.csv [--as-of=YYYY-MM-DD] [--ref=MS-OPENING]` (ไม่ต้องใช้ `SOURCE_DATABASE_URL`) อ่านไฟล์จาก master-data `import-membersoft` — คอลัมน์ `pro_id (core)`, `จำนวน (หน่วยเล็ก)`, `ทุน/หน่วยเล็ก`, `ล็อต`, `หมดอายุ`, `วันที่รับ` · 1 แถว = 1 ล็อต (ว่าง = `UNKNOWN`/2099-12-31, ล็อตเดียวกันซ้ำ = รวม) · มีทุน = movement `unitCost` + `cost_layer` (`receivedAt` = วันที่รับ หรือ `--as-of`) + `product_avg_cost` ถ่วงจำนวน (มีอยู่แล้ว = ไม่ทับ) · unit test `src/tools/import-opening.spec.ts`

`stock_movement` แก้/ลบไม่ได้ (trigger); ตาราง `public.product_barcode` เดิมของ ecommerce ไม่แตะ

## Dev commands (จากโฟลเดอร์นี้)

```bash
npm install            # หรือบนเครื่อง dev ที่ดิสก์เต็ม: ln -s ../membersoft-bridge/node_modules node_modules (dependency ชุดเดียวกัน)
npm run generate       # prisma generate → generated/prisma นอก src เพราะ tsc ไม่ copy .js ของ client เข้า dist (client แยกต่อ service ไม่ใช้ @prisma/client ร่วม)
npm test               # jest — กฎธุรกิจใน src/rules.ts
npm run dev            # nest start --watch (อ่าน .env)
npm run migrate:deploy # ใช้ migrate deploy เท่านั้น ห้าม db push / migrate dev บน DB ที่มีข้อมูล
```

## Docker & CI

- `docker build -f services/inventory/Dockerfile -t sangthong-inventory .` — **รันจาก root ของ repo**; image ไม่รัน migrate เอง
- CI: [`.github/workflows/ci-purchasing-inventory-finance.yml`](../../.github/workflows/ci-purchasing-inventory-finance.yml) — unit + e2e บน Postgres ชั่วคราว + docker build (ไม่ push / ไม่ deploy)

## ฐานข้อมูล

- schema `inventory` ของตัวเอง, user `inventory_app` ([scripts/db/create-inventory-user.sql](scripts/db/create-inventory-user.sql)) — ไม่แตะ `public` ของ core
- ไม่มี FK ข้าม schema: สินค้าอ้าง `pro_id`, ผู้ใช้อ้าง username ใน token ของ core
- `audit_log` แก้/ลบไม่ได้ (trigger `forbid_change` ใน migration แรก)
- ⚠️ production: สร้าง user / migrate ต้องให้ผู้ใช้อนุมัติก่อนทุกครั้ง (กฎใน root CLAUDE.md)

## สิทธิ์

token มาจาก core (`Authorization: Bearer`, HS256, `CORE_JWT_SECRET`) — บทบาทอ่านจาก env `INVENTORY_ROLES` ชั่วคราว จนเชื่อม Role/Module ของ core; ช่อง `internal/events` ใช้ header `x-internal-key`

อ้างอิงการออกแบบ: [docs/design/DB-DESIGN-po-receiving-ap.md](../../../docs/design/DB-DESIGN-po-receiving-ap.md) (repo เอกสาร all_feature)

## แก้ใบรับสินค้า (2026-12-14)

- `POST /internal/receipt-reversible {lines:[{proId, lotNo, expDate, locationCode, qtyBase}]}` (x-internal-key) — purchasing ถามก่อนแก้ใบรับ: ยอดขายได้ในคลัง MAIN ของล็อต/จุดวางเดิมพอให้ถอนไหม → `{short:[{proId, lotNo, locationCode, have, need}]}`
- `goods.adjusted` (ผ่าน `internal/events`) — จับคู่บรรทัดตามลำดับ: ล็อต/จุดวางเดิม = movement `adjust` ส่วนต่าง; เปลี่ยนล็อต/หมดอายุ/จุดวาง = `adjust` −เดิม ที่ล็อตเดิม + `receive` +ใหม่ ที่ล็อตใหม่ (refType `GRN_EDIT`, refNo = เลข GRN) · ต้นทุนเฉลี่ย: ถอนของเดิมออก (`removeFromAverage`) แล้วถัวของใหม่เข้า · cost layer ของ GRN นั้นย้ายล็อต/จำนวน/ทุนตาม (คงที่ใช้ไปแล้ว)

## แจ้งเตือนกลาง (เพิ่ม 2026-12-16)

`GET /internal/alerts?expiryDays=90` (`src/alerts.internal.ts`, header `x-internal-key`) คืนยาหมดอายุ/ใกล้หมดอายุที่ยังอยู่ในสถานะขายได้ ให้ service notify ทำกระดิ่ง — สิทธิ์เห็น `alert.expiry` · ดู [`../notify/CLAUDE.md`](../notify/CLAUDE.md)

## บาร์โค้ดเก็บที่ข้อมูลหลักที่เดียว (VAL-0011 P-04, เพิ่ม 2026-12-16)

ตั้ง `master=http://127.0.0.1:4600` ใน `PEER_URLS` → `GET /barcodes/:code` ค้นที่ master-data ก่อน (`/internal/barcodes/:code`), `POST /barcodes` เพิ่มที่ master ก่อน (ซ้ำกับสินค้าอื่น = 409 ไม่บันทึก) แล้วเก็บแถวในคลังไว้แค่ "จุดวางประจำในคลัง", `DELETE /barcodes/:code` ปิดที่ master (สิทธิ์ `barcode.delete` + เหตุผล) · ย้ายบาร์โค้ดที่เคยเพิ่มในคลังไป master ครั้งเดียว: `POST /barcodes/push-master` (สิทธิ์ `barcode.delete`, รันซ้ำได้) · ไม่ตั้ง `master` = ทำงานแบบเดิม
