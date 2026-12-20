# service: returns

รับคืนสินค้าจากลูกค้า → ตรวจ → กลับสต๊อก / ส่งคืนบริษัท / คืนลูกค้า / ตัดทิ้ง, CN ลูกค้า, ส่งคืนบริษัท (SR) — path `/api/returns/*`, port 4500 (เพิ่ม 2026-11-12 ยังไม่ deploy)

สเปค: `spec/returns-cn/01-returns-cn-spec.md` v0.5 (repo เอกสาร all_feature) · หน้าบ้าน: `app/page/returns/*` ใน sangthong-system-frontend

| Endpoint | บทบาท | ทำอะไร |
|---|---|---|
| `GET /me`, `GET /health` | login / ทุกคน | บทบาทของผู้ใช้ / health |
| `GET /reasons`, `GET /customers/:cusId/purchases` | login | สาเหตุคืน (เส้นทาง+ชดเชยที่ระบบเสนอ) · ประวัติซื้อจาก core (`/report/customer-purchases`) + จำนวนที่คืนไปแล้ว |
| `POST /files`, `GET /files/:id` | login | อัปโหลดรูป/ลายเซ็น (ตรวจ magic bytes, ≤ 8MB) เก็บที่ `UPLOAD_DIR` |
| `POST /rts` | driver, handler, approver | รับคืนหน้างาน — ทุกบรรทัดต้องมีรูป; ไม่ทราบสินค้า → `need_items` |
| `GET /rts`, `GET /rts/:id` | login | คิว (กรอง `lineStatus`, `open`) · รายละเอียด + timeline + SR/CN/งานส่งที่เกี่ยว |
| `POST /rts/:id/arrive`, `.../lines/:lineId/items`, `.../inspect` | handler, approver | ของถึงคลัง · ระบุรายการ · ตรวจ (นับจริง, ของเรา?, ล็อตบังคับ, เส้นทาง, ชดเชย) — กันคืนเกินที่ซื้อจากบิล |
| `POST .../decide` | approver | อนุมัติ/ไม่อนุมัติ กลับสต๊อก/ตัดทิ้ง |
| `POST .../choice`, `.../replace` | cs/handler/approver · handler/approver | ลูกค้าเลือกเมื่อบริษัทไม่อนุมัติ · ส่งของใหม่ |
| `GET /policies`, `POST /policies` | login · approver, handler | policy คืนของผู้ขาย (versioned) |
| `GET /supplier-queue`, `POST /srs`, `GET /srs`, `GET /srs/:id` | handler, approver | คิวรอส่งบริษัท (แยกผู้ขาย) · สร้าง/ดูใบส่งคืน |
| `POST /srs/:id/send · cancel · ack · contact · result · goods · close` | handler, approver | ส่งผู้แทน → รับเรื่อง → ผล (หน่วยเดียวกับบรรทัด RT) → รับของชดเชย (เข้าคลัง ไม่ตั้งหนี้) → ปิด |
| `POST /srs/:id/credit` | finance, handler, approver | รับ CN บริษัท → event `supplier_return.credit` ไป finance |
| `POST /credits`, `GET /credits`, `GET /credit-balances` | handler/cn_check/approver · login | CN ลูกค้า (จากเรื่องคืน / แก้ราคา) · ยอดคงเหลือต่อร้าน |
| `POST /credits/:id/check · approve · reject · cancel · allocate` | cn_check · approver · cn_check/approver · approver · handler/cs/finance/approver | ผู้ตรวจ CN → พี่แจ็ค (กรณีต้องอนุมัติ) → หักบิล |
| `GET /deliveries`, `POST /fulfillments/:id/deliver` | login · driver/handler/approver | งานส่งของคืน/ของใหม่ให้ลูกค้า — ต้องมีลายเซ็น |
| `GET /settings`, `PUT /settings` · `GET /dashboard` · `GET /search?q=` | login/approver · login · login | ค่าตั้ง (เดือนย้อนหลัง, SLA ฯลฯ) · การ์ดภาพรวม · ค้นหา RT/SR/CN/ลูกค้า/สินค้า/ล็อต/บิล |

ยังไม่อยู่ในรอบนี้: นำเข้ายอด CN คงค้างจาก MemberSoft, หน้าดู outbox ที่ส่งไม่ผ่าน, ตัดสต๊อกของใหม่จากสต๊อกขาย (ช่วงเปลี่ยนผ่าน MemberSoft ยังถือสต๊อกขาย)

## คุยกับ service อื่น

- **ส่งออก (outbox → `POST /api/<svc>/internal/events`)**: `return.stock` → inventory (ops `in` / `move` / `out` ระหว่างสถานะ hold, sellable, at_supplier, awaiting_customer, written_off) · `supplier_return.credit` → finance (สร้าง supplier credit topic `supplier_return`, refType `SR`)
- **อ่าน (peerGet + service token อายุสั้นที่เซ็นด้วย `CORE_JWT_SECRET`)**: core (ประวัติซื้อของลูกค้า), purchasing (ผู้ขาย)
- `PEER_URLS` ต้องมี `inventory`, `finance`, `core`, `purchasing`

## Dev commands (จากโฟลเดอร์นี้)

```bash
npm install            # หรือ symlink node_modules แบบ finance (dependency ชุดเดียวกัน)
npm run generate       # prisma generate → generated/prisma
npm test               # jest — กฎใน src/rules.ts
npm run dev            # nest start --watch (อ่าน .env)
npm run migrate:deploy # migrate deploy เท่านั้น
node test/e2e-returns.mjs   # flow เต็ม — ต้องมี core + DB dev (สร้างบิลและล็อตใหม่ทุกครั้ง รันซ้ำได้) ไม่รันใน CI
```

เครื่อง dev: `tools/dev-db/setup-services.sh` สร้าง user/.env/migrate ให้ทั้ง 4 service และ `tools/dev-db/run-services.sh` รันพร้อมกัน (repo เอกสาร all_feature)

## Docker & CI

- `docker build -f services/returns/Dockerfile -t sangthong-returns .` — **รันจาก root ของ repo**; image ไม่รัน migrate เอง; ต้อง mount volume ให้ `UPLOAD_DIR` (รูป/ลายเซ็นอยู่บนดิสก์ ไม่อยู่ใน DB)
- CI: [`.github/workflows/ci-purchasing-inventory-finance.yml`](../../.github/workflows/ci-purchasing-inventory-finance.yml) — unit + migrate + บูตได้ + trigger append-only ติดตั้งแล้ว + docker build (flow เต็มไม่รันเพราะต้องมี core)

## ฐานข้อมูล

- schema `returns`, user `returns_app` ([scripts/db/create-returns-user.sql](scripts/db/create-returns-user.sql)) — ไม่แตะ `public`
- ไม่มี FK ข้าม schema: ลูกค้า `cusId`, สินค้า `proId`, ผู้ขาย `supplierId` (uuid ของ purchasing), บิล `billId`
- `audit_log`, `return_event` แก้/ลบไม่ได้ (trigger `forbid_change`)
- ⚠️ production: สร้าง user / migrate ต้องให้ผู้ใช้อนุมัติก่อนทุกครั้ง

## สิทธิ์

token จาก core (HS256, `CORE_JWT_SECRET`) — บทบาทจาก env `RETURNS_ROLES` (`driver`, `handler`, `cn_check`, `approver`, `finance`, `cs`) ชั่วคราวจนเชื่อม Role/Module ของ core

## ส่งเหตุการณ์ให้ bridge (ช่อง MemberSoft)

- `bridge.credit` — ตอนออก CN ลูกค้า (`CreditsController.issue` → `bridgeCredit` ใน `support.ts`) เฉพาะ settle = next_bill/collect · รหัสลูกค้าใช้ `cusIdMembersoft` จาก core `/customer/:id` (ไม่มี = รหัส Admin)
- `bridge.stock_movement` — `RETURN_RESTOCK` ตอนตรวจแล้วกลับสต๊อกขาย (พี่แจ็คตรวจเอง หรืออนุมัติ) และ `SUPPLIER_REPLACEMENT` ตอนรับของชดเชยเข้าสต๊อกขาย (`bridgeStockMovement`)
- ส่งเมื่อมี `bridge=…` ใน `PEER_URLS` เท่านั้น · CN ยอดยกมา (`tools/import/import-opening-credits.mjs`) เขียนตรงลงตาราง ไม่ส่งเหตุการณ์ (MemberSoft มียอดอยู่แล้ว)

## กฎล็อต + ช่องภายใน (2026-11-26)

- ตรวจรับคืน: เทียบล็อตกับ `bridge.sold_lot` ของบิลเดิม — ไม่ตรง/ไม่มีข้อมูล คนที่ไม่ใช่ approver ทำได้แค่คืนของให้ลูกค้า; ตั้งค่า `lot_check` (1 = เปิด ค่าเริ่ม, 0 = ปิด); `GET /rts/:id/lines/:lineId/lot-check?lotNo=`
- ต้องมี `bridge=` ใน `PEER_URLS` และ MemberSoft ต้องส่งช่อง F ไม่งั้นทุกบรรทัดเป็น "ไม่มีข้อมูล"
- `GET /internal/supplier-pending?supplierId=`, `GET /internal/files/:id` (header `x-internal-key`) ให้ purchasing ทำรายงานผู้แทน

## แจ้งเตือนกลาง (เพิ่ม 2026-12-15)

`GET /internal/alerts` (`src/alerts.internal.ts`, header `x-internal-key`) คืนเรื่องที่ยังค้างให้ service notify ดึงไปทำกระดิ่งบนแถบด้านบน — รายการเรื่อง/สิทธิ์/ลิงก์ของ service นี้ดูตารางใน [`../notify/CLAUDE.md`](../notify/CLAUDE.md)

## CN ลูกค้า → ลูกหนี้เป็นเจ้าของการหัก (เพิ่ม 2026-12-19 — AR-DESIGN-v1 §4, VAL-0016 R16-A5)

เปิดด้วย env `AR_OWNS_CN=true` + มี `finance=` ใน `PEER_URLS` (`arOwnsCn()` ใน `src/credits.controller.ts`) — ไม่ตั้ง = ทำงานแบบเดิม
- ออก CN → outbox `ar.credit` ไป finance (ยอด = CN สุทธิ, sourceRef = id CN, `coreCusId` = cus_id) → เป็นเครดิตของร้านในลูกหนี้
- `POST /credits/:id/allocate` ถูกปิด (400 ให้หักที่หน้าลูกหนี้) — ตาราง `customer_credit_allocation` คงเป็นประวัติ
- ยกเลิก CN: ถาม finance `internal/ar-credit-used` ก่อน (ใช้แล้ว = ยกเลิกไม่ได้, finance ไม่ตอบ = ยกเลิกไม่ได้) → outbox `ar.credit.void`
- `POST /credits/sync-ar` (credit.allocate): ส่ง CN ที่ออกแล้วและยังเหลือ (หลังหักในระบบคืน) เข้าลูกหนี้ครั้งเดียวตอนเปิด — ซ้ำ = finance ข้าม
- ลำดับเปิด: deploy finance (migration ar_phase2) → ตั้ง `AR_OWNS_CN=true` ที่ returns → `credits/sync-ar`
