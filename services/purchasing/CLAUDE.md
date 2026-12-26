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
| `GET /reorder`, `POST /reorder/create-pos`, `POST /reorder/sync-sales` | ทุกคน / buyer, approver | ถึงจุดสั่งซื้อ (spec 3.1–3.7): ยอดขายจาก core (`sales_monthly` ดึงทุก 6 ชม. เก็บเฉพาะเดือนที่ขอ เพราะ core ส่งบิลต้นเดือนถัดไปติดมา), สต๊อกจาก inventory, ค้างรับจาก PO; สร้างร่าง PO แยก/รวม ตามแผนก/บริษัท (`src/reorder-calc.ts`) · แถวมี `supplier`, `department`, `departmentId` (ผู้ขายหลักตามค่าตั้งสินค้า — หน้าเว็บใช้กรองคลิกเดียว 2026-12-14) |
| `POST /rep-links`, `GET /rep-links`, `POST /rep-links/:id/revoke`, `POST /pos/:id/rounds` | buyer, approver | ลิงก์ผู้แทน (token เก็บแค่ sha256, อายุ 30 วัน) + ร้านแก้กลับ |
| `POST /pos/retro`, `GET /retro-reasons` | receiver, buyer, approver | รับของไม่มี PO (spec 5.3): สร้าง PO ย้อนหลัง `isRetro` สถานะตกลงแล้ว → รับตามปกติ ทุกบรรทัดพักรอพี่แจ็คอนุมัติ |
| `POST /files`, `GET /files/:id` | login | รูปแนบ (ตรวจชนิดจากเนื้อไฟล์, ≤ 8MB) เก็บที่ `UPLOAD_DIR`; ใบรับ/ไม่รับ ส่ง `photos: [{fileId, kind}]` → ตาราง `attachment` (Invoice เก็บ 5 ปี อื่น ๆ 2 ปี) — `GET /pos/:id` คืน `attachments` |
| `GET /settings`, `PUT /settings`, `POST /jobs/auto-cancel` | login / approver | ค่าตั้ง (`po_auto_cancel_days`, `reapprove_on_increase`, `promo_growth_pct`, `promo_baseline_months`, **`approval_mode`** always\|self\|limit\|none + `auto_approve_limit`, **`rep_flow`** full\|merged\|skip, `rep_stock_link_hours`) — ค่า null ส่งได้ (เก็บเป็น JSON null) + งานยกเลิกยอดค้าง PO อัตโนมัติ (`AutoCancelJob` ทุกชั่วโมง, ปิดได้ด้วย `AUTO_CANCEL_DISABLED=true`) |
| `GET/POST /promotions`, `GET/PUT /promotions/:id`, `POST /promotions/:id/submit · approve · reject · end`, `GET /promotions/:id/analysis` | promo, approver (อนุมัติ = approver) | โปรของแถมฝั่งขาย (spec sales-promo) — แก้โปรที่อนุมัติแล้วกลับไปรออนุมัติ; วิเคราะห์จากยอดขายรายเดือน (`src/promo-calc.ts`) |
| `POST /internal/promotions/active` `{channel?, date?}` | x-internal-key | ให้ sales/POS: โปร `approved` ที่อยู่ในช่วงวันที่ (ค่าเริ่มวันนี้ เวลาไทย) ของช่องทางนั้น (โปรที่ไม่เลือกช่องทาง = ทุกช่องทาง) พร้อม `scope` = pro_id[] (บริษัท/แผนกขยายจากตั้งค่าการซื้อรายสินค้า) หรือ `all` — POS ใส่ของแถมในบิลเอง (2026-12-10) + `budgetSets` = งบของแถมจากบริษัท (ชุด: ทุกผู้ออกงบใส่จำนวน = รวม, ไม่ใส่ = null ไม่จำกัด) · `GET /promotions/:id` มี `usage` (ผลจากบิล), `budget` {ได้มา ใช้ไป เหลือ}, `claimed`; `/analysis` มี `bills` (กำไรขั้นต้น ต้นทุนของแถม ส่วนที่บริษัทออก กำไรสุทธิ) |
| `POST /internal/po-forecast` `{supplierId?}` | x-internal-key | ให้ finance คาดการณ์หนี้: PO ที่อนุมัติแล้วยังไม่ปิด (`approved`…`partially_received`, ไม่นับ PO ย้อนหลัง) ยอดค้างรับ = Σ (สั่ง − รับแล้ว) × ราคาหลังดีล ของบรรทัดที่ไม่ปิด + เงื่อนไขผู้ขาย (เครดิต, รอบจ่าย, VAT, ส่วนลดเงินสด) + `eta` (วันคาดว่าถึงล่าสุดที่ผู้แทนแจ้ง ไม่มี = ส่ง/อนุมัติ + 7 วัน, `etaSource` rep\|estimate) ≤ 2,000 ใบ (2026-12-15) |
| `GET /promo-gifts?from&to&supplierId&promotionId&claim=unclaimed\|claimed\|all&scope=promo\|out\|all` | login | รายงานของแถมที่แจกจริง (จาก sales `internal/free-gifts`): บิล ร้าน โปร `promoScope` (โปรนับยอดจากแผนก/บริษัท/สินค้า/ทั้งร้าน — `scopeLabel`, SRC-0123) ของแถม จำนวน (หักที่ลูกค้าคืน) บริษัท ขอคืนเป็นของ/เงิน มูลค่า (`src/claims.ts` `giftValue`: ของ = จำนวน × ทุน, เงิน = เงิน ÷ ชุด × ชุด) เลขใบเบิก |
| `GET/POST /promo-claims`, `GET /promo-claims/:id`, `POST /promo-claims/:id/receive-goods · receive-money · void` | promo.claim (รับของ: promo.claim_receive) | ใบเบิกของแถมคืน `CL-ปี-เลข` 1 ใบ/1 บริษัท จากรายการที่ยังไม่เบิก (โปรต้องติ๊กเคลมได้ + บริษัทเป็นผู้ออกงบ; บรรทัดหนึ่งอยู่ในใบที่ใช้อยู่ได้ใบเดียว — partial unique) · รับของเคลมคืน (ไม่มี PO ไม่คิดราคา ไม่ตั้งหนี้ ≤ ที่ค้าง) → `claim.received` → inventory (ต้นทุน 0, refType `CLR`) · รับเงินคืน (หมายเหตุบังคับ) · สถานะ ส่งแล้ว/ได้คืนบางส่วน/ได้คืนครบ (`claimProgress`) · ยกเลิกได้เมื่อยังไม่รับอะไร — พิมพ์ที่หน้าบ้าน `/print/promo-claim/:id` |
| `GET /sales-report?from&to&groupBy=supplier\|department\|product` | login | รายงานยอดขาย (spec 7.3) + ผลของโปรรายเดือน (ส่วนสินค้าที่มีโปร เทียบยอดปกติ); แต่ละแถวมี `byMonth` (บาท) + `byMonthQty` (หน่วยย่อย) + `compare` (เดือน `to` เทียบเดือนเดียวกันปีก่อน และเฉลี่ย 6 เดือนก่อนหน้า; null = ไม่มีข้อมูล) + `sellableBase` (สต๊อกขายได้ปัจจุบันจาก inventory, null ถ้าดึงไม่ได้) |
| `GET /pos/:id/context` | ทุกคน | ข้อมูลประกอบการตัดสินใจ PO: เงื่อนไขบริษัท, ข้อตกลง (+ไฟล์แนบ), rebate (+ไฟล์), ดีลของสินค้าในใบ/แผนก, โปรที่กำลังจัดอยู่, ไฟล์แนบของ PO — ยอดขาย 6 เดือน/สต๊อก/สินค้าทุกตัวในแผนกใช้ `GET /reorder?supplierId&departmentId` (แถว `months6` มียอดเงินรายเดือน) |
| `POST /pos/:id/send-agree` | rep_confirm + (buyer หรือ approver) | ส่งผู้แทน + ยืนยันข้อตกลงปุ่มเดียว (ใช้ได้เมื่อ `rep_flow` ไม่ใช่ `full`) |
| `GET/POST /agreements`, `PUT /agreements/:id`, `POST /agreements/:id/active` | ดูทุกคน / buyer, approver | ข้อตกลงระหว่างร้านกับบริษัท (ผูกผู้ขาย ± แผนก) พร้อมไฟล์แนบ |
| `GET/POST /attachments`, `DELETE /attachments/:id` | ดูทุกคน / buyer, approver | แนบรูป/PDF กลาง: `entityType` = `po` \| `supplier_agreement` \| `rebate` (ไฟล์ขึ้นก่อนที่ `POST /files`) · rebate รับ `photos` ตอน `POST /rebates` ได้ด้วย |
| `GET /proposals`, `POST /proposals/:id/decide` | buyer, approver | ข้อเสนอโปร/กิมมิกจากผู้แทน — รับไว้ / ไม่รับ (เหตุผลบังคับ ผู้แทนเห็น) |
| `GET /public/rep-stock/:token`, `POST /public/rep-files/:token`, `GET/POST /public/rep-proposals/:token` | ไม่ต้อง login (token) | ลิงก์ผู้แทนดูสถานะสต๊อก (พอ/ใกล้หมด/หมด) + ยอดขายเฉลี่ย/เดือน + 6 เดือน — **ไม่ส่งจำนวนสต๊อกจริง/ต้นทุน/ราคา**; อายุเป็นชั่วโมง (ค่าเริ่ม `rep_stock_link_hours` = 3, ตั้งตอนออกลิงก์ `hours` 1–168); ผู้แทนส่งข้อเสนอโปร/กิมมิก + แนบไฟล์ (≤ 30 ไฟล์/วัน/ลิงก์, ≤ 20 ข้อเสนอที่รอตรวจ) ได้จากลิงก์ทุกชนิด |
| `GET /public/rep/:token`, `POST /public/rep/:token/pos/:poId/rounds`, `GET /public/rep-deals/:token`, `POST /public/rep-deals/:token/submissions` | ไม่ต้อง login (token) | หน้าผู้แทน: ตอบ/แก้ PO เป็นรอบ, เสนอดีลของสินค้าแผนกตัวเอง |

เหตุการณ์ (outbox → `PEER_URLS`): `po.approved` → finance, `claim.received` → inventory, `goods.received` → inventory + finance (ส่งซ้ำได้ ปลายทางกันทำซ้ำด้วย eventId), `goods.adjusted` (แก้ใบรับ) → inventory + finance; bridge ยังไม่รับ — เพิ่มเมื่อ membersoft-bridge มีช่องรับ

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
- `POST /reorder/create-pos` รับเหตุผลต่อรายการเมื่อจำนวนต่างจากที่ระบบแนะนำ → ตั้งแต่ 2026-12-11 ใช้ `orderReason` (ดูหัวข้อถัดไป)

## หน้าจุดสั่งซื้อแบบใหม่ + หมายเหตุ PO (2026-12-11)

- `GET /reorder` พารามิเตอร์เพิ่ม: `status` (`suggest` แนะนำให้สั่ง, `last_over` เคยสั่งเกิน, `out`, `low` ทุกระดับเตือน, `low:<ลำดับ>`, `ok`, `over`, `no_sales`), `q` (ชื่อ/รหัส/บาร์โค้ด/หมวด), `page` + `pageSize` (≤ 500), `sort=group`, `by` + `dir` (คอลัมน์ที่เรียง ดู `SORTS`) → คืน `{rows, total, counts, groups, config, syncedAt}`; **ไม่ส่ง page/pageSize = คืนทุกแถวเหมือนเดิม** (หน้า overview และกล่องข้อมูลประกอบ PO ใช้อยู่)
- สูตรใน `src/reorder-calc.ts` ตั้งค่าได้ผ่าน `PUT /settings`: `reorder_cover_months` (1.1), `reorder_stock_levels` (`[{name,pct,color}]` ≤ 10 ระดับ, % ของขายเฉลี่ย/เดือน), `reorder_days_months` (1/3/6/12), `reorder_days_divisor` (null = วันจริงของเดือน)
- **สั่งเกินแนะนำต้องมีเหตุผล:** บรรทัด PO เก็บ `suggested_base`, `cover_after`, `order_reason` (migration `20261223000000_po_line_order_reason` แยกของเดิมออกจาก `note` ให้ด้วย); `parseOrderReason` ตรวจทั้ง `POST /pos`, `PUT /pos/:id/lines`, `POST /reorder/create-pos` เมื่อส่ง `suggestedBase` มา; `GET /reorder` คืน `lastOver` = ครั้งล่าสุดที่สั่งเกิน (ไม่นับร่าง/รออนุมัติ/ยกเลิก)
- `GET /reorder/:proId/history` — ประวัติซื้อ 20 รอบล่าสุด + ครั้งที่สั่งต่างจากแนะนำพร้อมเหตุผล (`decisions`) + ผู้ขายที่เคยซื้อ (เฉพาะ PO ที่รับของในระบบนี้ ไม่มีของ MemberSoft)
- `POST /reorder/create-pos` รับเพิ่ม: `eta` (วันส่งทุกบรรทัด), `note` (หมายเหตุถึงผู้ขาย), `items[].supplierId` (สั่งเจ้าอื่นแทนผู้ขายหลัก); `POST /pos` รับ `note`
- `purchase_order.note` (migration `20261222000000_po_note`) = **หมายเหตุถึงผู้ขาย** ขึ้นใบพิมพ์และหน้าผู้แทน · `po_line.order_reason` = เหตุผลภายใน **ห้ามส่งให้ผู้ขาย** · `po_line.note` ขึ้นใบพิมพ์ได้
- `src/catalog.ts` เก็บชื่อ/หมวด/บาร์โค้ดจาก core 10 นาที (ใช้ค้นหาและจัดกลุ่ม) — core ล่มหน้าเว็บยังใช้ได้ แค่ไม่มีชื่อ/หมวด

## โต้ตอบกับผู้แทนต่อ PO + ตาม PO (2026-12-11)

- ตาราง `po_message` (migration `20261224000000_po_message`): `by` shop|rep, `kind` message|follow_up, `internal` = ผู้แทนไม่เห็น; รูปอยู่ใน `attachment` (`po_message`, `po_round`)
- `POST /pos/:id/messages {kind, text, fileIds, internal}` (`po.rep_round`) — `follow_up` ต้องมี text; ไม่ internal ได้เฉพาะ PO ที่ผู้แทนเห็น (`OPEN_FOR_REP`)
- `POST /pos/:id/send {text?, fileIds?}` · `POST /pos/:id/rounds {…, fileIds}` · `POST /pos/:id/cancel {reason, tellRep}` (tellRep = ผู้แทนเห็นเหตุผล)
- `POST /public/rep/:token/pos/:poId/messages` (≤ 50 ข้อความ/วัน/PO) · `GET /public/rep/:token/files/:fileId` (เฉพาะรูปของ PO/ข้อเสนอของผู้แทนคนนั้น ไม่รวมบันทึกในร้าน)
- รอบของผู้แทน: บรรทัดที่เปลี่ยนจำนวน/แถม/ราคา/สถานะ/ยาทดแทน ต้องมี `reason` (`needReasons`); สถานะบรรทัด `ok|partial|wait|out` — มีแค่ `out` ที่ปิดบรรทัดตอนยืนยัน
- `src/po-thread.ts` `threadOf(…, 'shop'|'rep')` = ลำดับเหตุการณ์ชุดเดียว คืนใน `GET /pos/:id` และ `GET /public/rep/:token` เป็น `thread` — เพิ่มเหตุการณ์ใหม่ให้ดูเสมอว่าฝั่ง `rep` ต้องตัดอะไรออก
- `agree` ใช้ค่ารอบล่าสุดไม่ว่าฝั่งไหนแก้ (เดิมใช้เฉพาะรอบของผู้แทน — ร้านแก้กลับแล้วยืนยันเองค่าจะไม่เข้า PO)
- `GET /pos?status=open` = ยังค้าง เก่าสุดก่อน; ทั้งรายการ PO และ `openPos` ของ `GET /reorder` มี `followUp {count, at, by, text, internal}`

## รับสินค้ารอบ 2 — คิวรอรับ / ชำรุดในฟอร์มเดียว / แก้ใบรับก่อนตรวจ (2026-12-14)

ผู้ใช้เลือก 2026-12-14: แก้ได้เฉพาะใบที่ยัง `wait_check` (เหตุผลบังคับ + นับครั้ง + เก็บประวัติ), ชำรุด/ส่งผิดกรอกในฟอร์มรับ, วันหมดอายุเกิน 3 ปีต้องติ๊กยืนยัน (ไม่บล็อกของหมดอายุแล้ว ไม่แปลงปี พ.ศ. อัตโนมัติ)

- `GET /receiving/queue?q=` — PO ที่รับได้ (ตาม `rep_flow`) ≤ 300 ใบ: ผู้ขาย แผนก กำหนดส่ง (แจ้งส่งล่าสุด หรือ eta บรรทัดที่ค้าง) แจ้งจัดส่ง 3 รายการล่าสุด ใบรับ (+`editCount`, `reviewStatus`) ใบไม่รับ คำขอที่พักรออนุมัติ และรายบรรทัด สั่ง/รับแล้ว/ไม่รับ/ค้าง (หน่วยย่อย)
- `POST /pos/:id/receipts` เพิ่มต่อบรรทัด `rejectQty`, `rejectReason` (รหัสใน `reject_reason`), `rejectAfter` redeliver|close, `rejectNote` → ออกใบไม่รับ RJ ในคำสั่งเดียว (สิทธิ์ `receipt.reject`) · ทั้งใบมี `expiryConfirmed` (ต้อง true ถ้ามีบรรทัดรับจริงที่หมดอายุเกิน 3 ปี — `expiryTooFar` ใน `rules.ts`) · ไม่มีบรรทัดไหนรับจริง = ไม่สร้าง GRN ว่าง (รูปไปติดใบไม่รับแทน) · คืน `rejection {id,no}`
- `GET /receipts/:id` — ใบรับเดียว + ชื่อสินค้า ราคา PO ค้างรับ รูป ประวัติการแก้
- `PUT /receipts/:id` (`receipt.receive`) `{reason ≥ 3 ตัว, invoiceNo?, vat?, lines?:[{id, qtyBase?, unitPrice?, lotNo?, expDate?, locationCode?, reason?}], expiryConfirmed?}` — เฉพาะ `wait_check`; ตรวจความต่างใหม่เทียบยอดค้างก่อนใบนี้ (ของเกิน/อายุสั้น ผู้แก้ต้องเป็นผู้อนุมัติ ไม่งั้น 409); ก่อนแก้ถาม inventory `internal/receipt-reversible` (ล็อตเดิมยังพอให้ถอน) และ finance `internal/payable-paid` (หนี้ของบิลนี้ยังไม่จ่าย) — peer ไม่ตอบ = 503 ไม่แก้; ล็อกด้วย `editCount` กันแก้ชนกัน; บันทึก `goods_receipt_edit` (`changes` อ่านได้จาก `receiptChanges`) แล้วส่ง `goods.adjusted` (before/after ทั้งใบ) ไป inventory + finance · **bridge/MemberSoft ไม่ได้รับการแก้** (ยังเป็นค่าตอนรับครั้งแรก)
- `POST /receipts/:id/photos {kind: invoice|product|location, fileIds}` (`receipt.location_photo`) — เพิ่มรูปภายหลังได้ทุกหมวด
- migration `20261225000000_receipt_edit` (`goods_receipt.edit_count/edited_by/edited_at` + ตาราง `goods_receipt_edit`)
- e2e: ส่วน "รับสินค้า: ชำรุดในฟอร์มเดียว + วันหมดอายุไกล + แก้ใบรับก่อนตรวจ" ใน `test/e2e-flow.mjs`

## แจ้งเตือนกลาง (เพิ่ม 2026-12-15)

`GET /internal/alerts` (`src/alerts.internal.ts`, header `x-internal-key`) คืนเรื่องที่ยังค้างให้ service notify ดึงไปทำกระดิ่งบนแถบด้านบน — รายการเรื่อง/สิทธิ์/ลิงก์ของ service นี้ดูตารางใน [`../notify/CLAUDE.md`](../notify/CLAUDE.md)

## แผนกย่อย + ระบบผู้แทน (เพิ่ม 2026-12-20 — คู่กับ service `partner`)

- `department.parent_id` (migration `20261231000000_department_parent`) — แผนกซ้อนหลายชั้นใต้บริษัท · `PATCH /departments/:id {parentId, name, active}` (supplier.manage) ตรวจในโค้ด + trigger `department_parent_guard` (แม่ต้องบริษัทเดียวกัน ห้ามวน ≤ 50 ชั้น)
- **ขอบเขตผู้แทน = แผนกตัวเอง + แผนกย่อยทุกชั้น** (ผู้ใช้เลือก 2026-12-20): `findRepLink` แนบ `deptIds` (`deptScope` ใน `src/common/rep-link.ts`), `poInScope(link, po)` — ใช้กับลิงก์ทุกชนิด (PO, ดีล, ของคืน, ดูสต๊อก, ข้อเสนอ) · ลิงก์ของเซลล์ที่ปิดใช้งาน (`sales_rep.active=false`) เปิดไม่ได้
- `POST /internal/rep-sessions {repId, purpose: po|deals, hours≤24}` (x-internal-key) — service partner ขอลิงก์อายุสั้นของเซลล์ที่บัญชีผู้แทนผูก (`created_by = svc:partner`, ไม่แสดงใน `GET /rep-links`) แล้วเรียก `public/rep*` แทนผู้แทน → กฎทุกข้อยังอยู่ที่นี่
- `POST /internal/reps/resolve {ids}` — ชื่อ/แผนก/บริษัท/สถานะเซลล์ ให้หน้าผูกบัญชีผู้แทน
- `POST /internal/suppliers/resolve {ids?, codes?}` — รหัส/ชื่อ/สถานะบริษัท ให้ partner ตรวจตอนร้านแนบเอกสาร/สัญญา (เพิ่ม 2026-12-21) · `codes` (≤ 3,000) = รหัสผู้ขาย MemberSoft ให้ finance นำเข้ายอดยกมาเจ้าหนี้ (2026-12-25)
- ลิงก์แบบเดิม (ร้านส่งให้ผู้แทน) ยังใช้ได้ตามเดิม — ผู้ใช้: "ไม่เน้นเป็น link แล้ว ทำเป็นระบบเลย" → ปิดเมื่อผู้แทนย้ายไปใช้ระบบผู้แทนครบ (ยังไม่กำหนดวัน)

## นำเข้าโปรของแถมจาก MemberSoft (เพิ่ม 2026-12-26 — VAL-0028 / SRC-0124)

ร้านยืนยัน: ยกโปรเดิมมาแบบ**ปิด** ติดป้ายตัวที่เปิดอยู่ (`mprod.PRO_FG=3`) ให้เปิดทีเดียว · ซื้อครบนับ**หน่วยขาย** (`UNIT_SA` × `QTY_P_SA`) · ของแถมนับ**หน่วยเล็กสุด** (`UNIT_TYPE`) · ทวีคูณ · หลายขั้นได้**ขั้นสูงสุดอย่างเดียว** · ไม่มีวันหมด · รหัส "แถม…" ยุบเข้าสินค้าตัวจริง

- migration `20261236000000_promotion_source`: `promotion.source` (null = ตั้งในระบบนี้ / `membersoft`), `source_ref` unique (`ms:<รหัสตัด 0>:<ขั้น>` — นำเข้าซ้ำไม่สร้างซ้ำ), `legacy_active`
- `src/tools/ms-promo-map.ts` (unit test `ms-promo-map.spec.ts`): `MPRD_PRO.P3_1QTY/2/3` × `mprd_p3` (`P3_FG` = ขั้น, `ID_FREE`, `QTY1`) → 1 ขั้น = 1 โปร ขอบเขต `products` [รหัสตัด 0 = pro_id] · **ขั้นสูงสร้างก่อน = เลขโปรน้อยกว่า** → POS (`choosePromos` เลือกตามเลขโปร ใช้ได้ทีละโปรต่อสินค้า) ได้ขั้นสูงสุดที่ถึง · ของแถมชื่อ "แถม X" → จับคู่ X ด้วยชื่อ (ไม่สนช่องว่าง/วงเล็บ ต้องเจอตัวเดียว) หรือไฟล์ `--free-map` — ไม่เจอ = ของพรีเมียม (แก้วน้ำ กระเป๋า เสื้อ — ชื่อแบบ `แถม**<ของ> / <ยา>**`) ใช้รหัสเดิมเป็นสินค้าของแถมเท่านั้น (ข้อมูลจริง 2026-12: ใช้ในโปร 483 รหัส ตรงสินค้าขาย 29) · `P3_FG=0`, `P1_*` (ส่วนลด 4 สินค้า), `P2_*` (ว่าง) ไม่นำเข้า
- `src/tools/import-membersoft-promos.ts` (`src/tools/dbf.ts` สำเนาจาก master-data): `node dist/tools/import-membersoft-promos.js --dir=<data> --out=<โฟลเดอร์> [--start=YYYY-MM-DD] [--free-map=ไฟล์.csv] [--apply]` — env `PURCHASING_DATABASE_URL` · ค่าเริ่ม = รายงาน (`promos.csv`, `free-matches.csv` ให้ร้านตรวจ/แก้รหัสตัวจริงแล้วส่งกลับเป็น `--free-map`, `issues.csv`, `summary.txt`) · `--apply` สร้าง `draft`, `createdBy = import:membersoft`, ผู้ออกของแถม = ร้าน (บริษัทออก → แก้ทีละโปร), วันหมด 2099-12-31 + audit
- `GET /promotions?source=membersoft|manual&legacyActive=1&q=` — ไม่ส่งตัวกรองเลย = ซ่อนโปร MemberSoft ที่ยัง draft (ไม่ท่วมหน้าเดิม) · `GET /promotions-import/summary` · `POST /promotions-import/approve {legacyActive: true} | {ids}` (`promo.approve`) draft → approved ทีเดียว + audit ทุกโปร
- `GET /pos/:id/context` เพดานโปรที่ใช้อยู่ 300 → 5,000 (โปร MemberSoft เปิดพร้อมกันได้ ~1,000)
- ⚠️ ไฟล์ .DBF/รายงานมีข้อมูลจริง ห้ามเข้า repo · การยุบรหัส "แถม…" ในข้อมูลหลัก (ปิดขาย) และโอนสต๊อก ทำตอนนำเข้าสินค้า/สต๊อกตั้งต้น — ยังไม่ทำในเครื่องมือนี้
