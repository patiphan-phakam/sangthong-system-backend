# service: purchasing

ผู้ขาย แผนก เซลล์ ตั้งค่าการซื้อรายสินค้า PO + สถานะ + อนุมัติ, รับสินค้า (GRN) + ความต่าง + คำขออนุมัติรับไม่ตรง, ไม่รับ/ตีกลับ — path `/api/purchasing/*`, port 4200

| Endpoint | บทบาท | ทำอะไร |
|---|---|---|
| `GET /me` | ทุกคนที่ login | username + บทบาทของผู้ใช้ — หน้าบ้านใช้ซ่อน/แสดงปุ่ม (API ยังตรวจสิทธิ์เองทุกครั้ง) |
| `GET/POST /suppliers`, `PATCH /suppliers/:id`, `POST /suppliers/:id/departments`, `POST /departments/:id/reps` | approver (อ่านได้ทุกคน) | ผู้ขาย/แผนก/เซลล์ |
| `GET/PUT /product-settings/:proId` | approver | ผู้ขาย/แผนก/หน่วยซื้อของสินค้า |
| `GET/POST /pos`, `GET /pos/:id`, `PUT /pos/:id/lines`, `PUT /pos/:id/cash` | buyer, approver | PO + ส่วนลดเงินสดทั้งใบ |
| `POST /pos/:id/submit · approve · return-to-draft · send · agree · cancel`, `POST /pos/:id/lines/:lineId/close` | ตามขั้น | สถานะตาม spec ข้อ 4 |
| `POST /pos/:id/receipts` | receiver, approver | รับของ — รายการที่ต้องอนุมัติพักเป็นคำขอ; รับจริง (จำนวน > 0) ต้องมีรูป `invoice` และ `product` ใน `photos` |
| `GET /receipt-approvals`, `POST /receipt-approvals/:id/approve · reject` | approver | อนุมัติรับไม่ตรง |
| `POST /pos/:id/rejections`, `GET /rejections`, `GET /reject-reasons` | receiver, approver | ไม่รับ/ตีกลับ |
| `GET /receipts?from&to&supplierId&proId`, `GET /audit` | ทุกคน / approver | รายงานรับ (วันที่ตามเวลาไทย, ≤ 1,000 ใบ, มีรูป + มูลค่า + หน่วยซื้อ; รูปรวมของใบรับ PO+Invoice เดียวกัน), ประวัติทุกการกระทำ |
| `POST /receipts/:id/location-photos` | receiver, buyer, approver | แนบรูปที่จัดเก็บภายหลัง `{fileIds}` |
| `GET /product-settings` | ทุกคน | ตั้งค่าการซื้อรายสินค้า (ผู้ขาย/แผนก/หน่วยซื้อ + ตัวคูณ, ROP, เดือนที่ให้พอขาย) |
| `GET /deals`, `POST /deals`, `PUT /deals/:id`, `POST /deals/:id/active`, `POST /deals/preview` | buyer, approver (อ่าน/preview ทุกคน) | ดีลรายสินค้า (แถมหลายช่อง ส่วนลดต่อกัน ส่วนลดเงินสด ช่วงวันที่) — สร้าง/แก้ PO ระบบคิดราคา/แถมจาก `dealSel` เอง (`src/deals.ts`, `src/deal-calc.ts`) |
| `GET /deal-submissions`, `POST /deal-submissions/:id/approve · reject` | buyer, approver | ดีลที่ผู้แทนเสนอ ร้านตรวจก่อนใช้ |
| `GET/POST /rebates` | buyer, approver | เป้ายอดซื้อ + ยอดซื้อสะสมจากใบรับ |
| `GET /reorder`, `POST /reorder/create-pos`, `POST /reorder/sync-sales` | ทุกคน / buyer, approver | ถึงจุดสั่งซื้อ (spec 3.1–3.7): ยอดขายจาก core (`sales_monthly` ดึงทุก 6 ชม.), สต๊อกจาก inventory, ค้างรับจาก PO; สร้างร่าง PO แยก/รวม ตามแผนก/บริษัท (`src/reorder-calc.ts`) |
| `POST /rep-links`, `GET /rep-links`, `POST /rep-links/:id/revoke`, `POST /pos/:id/rounds` | buyer, approver | ลิงก์ผู้แทน (token เก็บแค่ sha256, อายุ 30 วัน) + ร้านแก้กลับ |
| `POST /pos/retro`, `GET /retro-reasons` | receiver, buyer, approver | รับของไม่มี PO (spec 5.3): สร้าง PO ย้อนหลัง `isRetro` สถานะตกลงแล้ว → รับตามปกติ ทุกบรรทัดพักรอพี่แจ็คอนุมัติ |
| `POST /files`, `GET /files/:id` | login | รูปแนบ (ตรวจชนิดจากเนื้อไฟล์, ≤ 8MB) เก็บที่ `UPLOAD_DIR`; ใบรับ/ไม่รับ ส่ง `photos: [{fileId, kind}]` → ตาราง `attachment` (Invoice เก็บ 5 ปี อื่น ๆ 2 ปี) — `GET /pos/:id` คืน `attachments` |
| `GET /settings`, `PUT /settings`, `POST /jobs/auto-cancel` | login / approver | ค่าตั้ง (`po_auto_cancel_days`, `reapprove_on_increase`, `promo_growth_pct`, `promo_baseline_months`, **`approval_mode`** always\|self\|limit\|none + `auto_approve_limit`, **`rep_flow`** full\|merged\|skip, `rep_stock_link_hours`) — ค่า null ส่งได้ (เก็บเป็น JSON null) + งานยกเลิกยอดค้าง PO อัตโนมัติ (`AutoCancelJob` ทุกชั่วโมง, ปิดได้ด้วย `AUTO_CANCEL_DISABLED=true`) |
| `GET/POST /promotions`, `GET/PUT /promotions/:id`, `POST /promotions/:id/submit · approve · reject · end`, `GET /promotions/:id/analysis` | promo, approver (อนุมัติ = approver) | โปรของแถมฝั่งขาย (spec sales-promo) — แก้โปรที่อนุมัติแล้วกลับไปรออนุมัติ; วิเคราะห์จากยอดขายรายเดือน (`src/promo-calc.ts`) |
| `POST /internal/promotions/active` `{channel?, date?}` | x-internal-key | ให้ sales/POS: โปร `approved` ที่อยู่ในช่วงวันที่ (ค่าเริ่มวันนี้ เวลาไทย) ของช่องทางนั้น (โปรที่ไม่เลือกช่องทาง = ทุกช่องทาง) พร้อม `scope` = pro_id[] (บริษัท/แผนกขยายจากตั้งค่าการซื้อรายสินค้า) หรือ `all` — POS ใส่ของแถมในบิลเอง (2026-12-10) + `budgetSets` = งบของแถมจากบริษัท (ชุด: ทุกผู้ออกงบใส่จำนวน = รวม, ไม่ใส่ = null ไม่จำกัด) · `GET /promotions/:id` มี `usage` (ผลจากบิล), `budget` {ได้มา ใช้ไป เหลือ}, `claimed`; `/analysis` มี `bills` (กำไรขั้นต้น ต้นทุนของแถม ส่วนที่บริษัทออก กำไรสุทธิ) |
| `GET /promo-gifts?from&to&supplierId&promotionId&claim=unclaimed\|claimed\|all&scope=promo\|out\|all` | login | รายงานของแถมที่แจกจริง (จาก sales `internal/free-gifts`): บิล ร้าน โปร ของแถม จำนวน (หักที่ลูกค้าคืน) บริษัท ขอคืนเป็นของ/เงิน มูลค่า (`src/claims.ts` `giftValue`: ของ = จำนวน × ทุน, เงิน = เงิน ÷ ชุด × ชุด) เลขใบเบิก |
| `GET/POST /promo-claims`, `GET /promo-claims/:id`, `POST /promo-claims/:id/receive-goods · receive-money · void` | promo.claim (รับของ: promo.claim_receive) | ใบเบิกของแถมคืน `CL-ปี-เลข` 1 ใบ/1 บริษัท จากรายการที่ยังไม่เบิก (โปรต้องติ๊กเคลมได้ + บริษัทเป็นผู้ออกงบ; บรรทัดหนึ่งอยู่ในใบที่ใช้อยู่ได้ใบเดียว — partial unique) · รับของเคลมคืน (ไม่มี PO ไม่คิดราคา ไม่ตั้งหนี้ ≤ ที่ค้าง) → `claim.received` → inventory (ต้นทุน 0, refType `CLR`) · รับเงินคืน (หมายเหตุบังคับ) · สถานะ ส่งแล้ว/ได้คืนบางส่วน/ได้คืนครบ (`claimProgress`) · ยกเลิกได้เมื่อยังไม่รับอะไร — พิมพ์ที่หน้าบ้าน `/print/promo-claim/:id` |
| `GET /sales-report?from&to&groupBy=supplier\|department\|product` | login | รายงานยอดขาย (spec 7.3) + ผลของโปรรายเดือน (ส่วนสินค้าที่มีโปร เทียบยอดปกติ); แต่ละแถวมี `byMonth` (บาท) + `byMonthQty` (หน่วยย่อย) + `compare` (เดือน `to` เทียบเดือนเดียวกันปีก่อน และเฉลี่ย 6 เดือนก่อนหน้า; null = ไม่มีข้อมูล) + `sellableBase` (สต๊อกขายได้ปัจจุบันจาก inventory, null ถ้าดึงไม่ได้) |
| `GET /pos/:id/context` | ทุกคน | ข้อมูลประกอบการตัดสินใจ PO: เงื่อนไขบริษัท, ข้อตกลง (+ไฟล์แนบ), rebate (+ไฟล์), ดีลของสินค้าในใบ/แผนก, โปรที่กำลังจัดอยู่, ไฟล์แนบของ PO — ยอดขาย 6 เดือน/สต๊อก/สินค้าทุกตัวในแผนกใช้ `GET /reorder?supplierId&departmentId` (แถว `months6` มียอดเงินรายเดือน) |
| `POST /pos/:id/send-agree` | rep_confirm + (buyer หรือ approver) | ส่งผู้แทน + ยืนยันข้อตกลงปุ่มเดียว (ใช้ได้เมื่อ `rep_flow` ไม่ใช่ `full`) |
| `GET/POST /agreements`, `PUT /agreements/:id`, `POST /agreements/:id/active` | ดูทุกคน / buyer, approver | ข้อตกลงระหว่างร้านกับบริษัท (ผูกผู้ขาย ± แผนก) พร้อมไฟล์แนบ |
| `GET/POST /attachments`, `DELETE /attachments/:id` | ดูทุกคน / buyer, approver | แนบรูป/PDF กลาง: `entityType` = `po` \| `supplier_agreement` \| `rebate` (ไฟล์ขึ้นก่อนที่ `POST /files`) · rebate รับ `photos` ตอน `POST /rebates` ได้ด้วย |
| `GET /proposals`, `POST /proposals/:id/decide` | buyer, approver | ข้อเสนอโปร/กิมมิกจากผู้แทน — รับไว้ / ไม่รับ (เหตุผลบังคับ ผู้แทนเห็น) |
| `GET /public/rep-stock/:token`, `POST /public/rep-files/:token`, `GET/POST /public/rep-proposals/:token` | ไม่ต้อง login (token) | ลิงก์ผู้แทนดูสถานะสต๊อก (พอ/ใกล้หมด/หมด) + ยอดขายเฉลี่ย/เดือน + 6 เดือน — **ไม่ส่งจำนวนสต๊อกจริง/ต้นทุน/ราคา**; อายุเป็นชั่วโมง (ค่าเริ่ม `rep_stock_link_hours` = 3, ตั้งตอนออกลิงก์ `hours` 1–168); ผู้แทนส่งข้อเสนอโปร/กิมมิก + แนบไฟล์ (≤ 30 ไฟล์/วัน/ลิงก์, ≤ 20 ข้อเสนอที่รอตรวจ) ได้จากลิงก์ทุกชนิด |
| `GET /public/rep/:token`, `POST /public/rep/:token/pos/:poId/rounds`, `GET /public/rep-deals/:token`, `POST /public/rep-deals/:token/submissions` | ไม่ต้อง login (token) | หน้าผู้แทน: ตอบ/แก้ PO เป็นรอบ, เสนอดีลของสินค้าแผนกตัวเอง |

เหตุการณ์ (outbox → `PEER_URLS`): `po.approved` → finance, `claim.received` → inventory, `goods.received` → inventory + finance (ส่งซ้ำได้ ปลายทางกันทำซ้ำด้วย eventId); bridge ยังไม่รับ — เพิ่มเมื่อ membersoft-bridge มีช่องรับ

ส่ง PO = บันทึกรอบ 1 (ต้นฉบับ); ยืนยันข้อตกลง = ใช้ค่ารอบล่าสุดของผู้แทนกับบรรทัด PO และเตือนถ้ายอดเกินที่อนุมัติ

`PEER_URLS` ต้องมี `sales=` (ของแถมที่แจก — ไม่มี = รายงานของแถม/ใบเบิกใช้ไม่ได้ หน้าโปรไม่มีผลจากบิล), `core=` (ดึงยอดขาย — เรียก core ด้วย token ของ service ที่เซ็นด้วย `CORE_JWT_SECRET`) และ `inventory=` (สต๊อก)

PDF ใบสั่งซื้อทำที่หน้าบ้าน (`/print/po/:id` แล้วสั่งพิมพ์ "บันทึกเป็น PDF")

ยังไม่อยู่ในรอบนี้: "มีของเคลมคืนมาด้วย" ในฟอร์มรับของ PO (ตอนนี้รับของเคลมที่หน้าใบเบิกเท่านั้น), กราฟวิเคราะห์โปรยังใช้ยอดขายรวมรายเดือน (ผลจากบิลแสดงแยก), แจ้งเตือน (LINE ฯลฯ) เมื่อยกเลิกยอดค้างอัตโนมัติ — ตอนนี้ขึ้นในภาพรวมจัดซื้อ 7 วัน

⚠️ production: ต้อง mount volume ให้ `UPLOAD_DIR` (รูปอยู่บนดิสก์ ไม่อยู่ใน DB) และเพิ่มบทบาท `promo` (ทีมทำโปร) ใน `PURCHASING_ROLES`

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

## ส่งเหตุการณ์ให้ bridge (ช่อง MemberSoft)

`goods.received` ส่งไป `inventory`, `finance` และ `bridge` (คิวใบรับสินค้าให้ MemberSoft ดึง — ราคา/หน่วย = ต้นทุนจริงต่อหน่วยซื้อ) — **ส่งไป bridge เมื่อมี `bridge=…` ใน `PEER_URLS` เท่านั้น** (ไม่มี = ไม่สร้างแถวใน outbox) ดู `membersoft-bridge/CLAUDE.md`

## รายงานของคืนสำหรับผู้แทน (2026-11-26)

- `GET /public/rep-returns/:token`, `POST …/ack`, `GET …/photos/:id` (ลิงก์ผู้แทนชนิด `po` หรือ `stock`) — ของคืนค้างของบริษัทตัวเอง (สินค้าในแผนกตัวเอง + สินค้าที่ยังไม่ผูกแผนก) รวมราคาทุน (ซื้อล่าสุด) เฉพาะรายงานนี้; รูปส่งผ่าน proxy
- `POST /public/rep/:token/pos/:poId/rounds` ถูกปฏิเสธ (403) จนกว่าผู้แทนยืนยันรายการค้างปัจจุบัน (เก็บใน `audit_log` entity `REP_RETURNS_ACK`); ดึงจากระบบคืนไม่ได้ = ไม่ขวาง; ฝั่งร้านส่ง PO ไม่ถูกขวาง
- ต้องมี `returns=` ใน `PEER_URLS` (ไม่มี = ไม่มีรายงานและไม่บังคับ)
- `GET /pos/:id/last-prices` — ราคาซื้อครั้งก่อนต่อหน่วยย่อย หน้ารับใช้เตือน (> 0.05%)

## อนุมัติการรับสินค้า (2026-11-27)

- ของเกิน / อายุสั้น / ไม่มี PO: พักเป็นคำขอ — บทบาท `approver` หรือ `receipt_approver` (พี่สุ) อนุมัติก่อนเข้าสต๊อก
- ราคาสูงกว่า PO เกิน 0.05%: เข้าสต๊อก + ตั้งหนี้ทันที · ทุกใบรับใหม่ `reviewStatus=wait_check` → `POST /receipts/:id/check` (`receipt_checker`/`approver`) → ราคาสูงกว่าหรือพบปัญหา `wait_approve` → `POST /receipts/:id/price-decision` (`approver`) · คิว: `GET /receipt-reviews?status=`
- ไม่อนุมัติ = บันทึกผลเท่านั้น ไม่แก้ยอดเจ้าหนี้อัตโนมัติ
- env: เพิ่ม `receipt_checker` และ `receipt_approver` ใน `PURCHASING_ROLES`

## ผู้แทนแจ้งจัดส่ง + เหตุผลแก้จำนวนแนะนำ (2026-12-08)

- `POST /public/rep/:token/pos/:poId/shipments` (ลิงก์ผู้แทนชนิด `po`) — เลขบิล (บังคับ), ขนส่ง, เลขพัสดุ, วันส่ง, วันคาดว่าถึง; เฉพาะ PO สถานะ `agreed` / `partially_received`, ≤ 30 ครั้งต่อ PO → ตาราง `po_shipment` (migration `20261208000000_po_shipment`)
- `GET /pos/:id` และ `GET /public/rep/:token` คืน `shipments` (ใหม่สุดก่อน) — หน้ารับสินค้าเติมเลขบิลจากรายการล่าสุด
- `POST /reorder/create-pos` รับ `note` ต่อรายการ (หน้าบ้านบังคับใส่เมื่อจำนวนต่างจากที่ระบบแนะนำ) → บันทึกที่ `po_line.note`
