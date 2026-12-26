# service: sales (ขายหน้าร้าน / POS)

ขายหน้าร้าน: กะ บิล พักบิล รับชำระหลายช่องทาง เลขที่เอกสารตั้งรูปแบบเองได้ ยกเลิกบิล — path `/api/sales/*`, port 4700, schema `sales`, user `sales_app`

แบบเต็ม: [`../../../docs/design/POS-DESIGN-v1.md`](../../../docs/design/POS-DESIGN-v1.md) (repo เอกสาร all_feature) — ช่วงที่ 1 "ขายได้จริง"

## สถานะ (2026-12-09)

- [x] ของแถมขั้นที่ 3 (spec sales-promo 4B/5/7, 2026-12-10): migration `20261221100000_promo_return_deduct` (`sale_promotion.rule` = เงื่อนไข ณ ตอนขาย, `sale_return.free_deduct` + `free_deduct_detail`) — รับคืนแล้วบิลไม่ถึงเกณฑ์โปรและไม่คืนของแถม → หักทุนของแถมจากยอดคืน (`freeDeduct` ใน `src/returns.ts`, unit test ใน `src/returns.spec.ts`; หักสะสมไม่ซ้ำ, คืนครบทั้งบิล = ไม่หัก); งบของแถมจากบริษัท `budgetSets` (ชุด) ใน `src/promo.ts`; ให้ purchasing อ่านของแถมที่แจก `internal/free-gifts` / `internal/promo-usage` (`src/promo-internal.controller.ts`) — e2e หัวข้อ "promo3:"
- [x] โปรของแถมอัตโนมัติ (spec sales-promo 4B ขั้นที่ 2, 2026-12-10): migration `20261220100000_sale_promotion` (`sale.promo_discount` + `sale_promotion` append-only = โปรที่บิลได้ ชุด/ส่วนลด/ของแถมที่เอาออก + `sale_guard` ล็อก promo_discount) — โปรตั้ง/อนุมัติที่ purchasing (`internal/promotions/active`), ตัวคิดที่ `src/promo.ts` (unit test `src/promo.spec.ts`), e2e หัวข้อ "promo:"
- [x] ของแถมในบิล (spec sales-promo 4B ขั้นที่ 1, 2026-12-10): migration `20261219100000_free_gift_line` (`sale_line.line_type` normal/free_gift, `promotion_id`, `auto_applied`, `free_reason` + CHECK ของแถมราคา/ส่วนลด/ยอด = 0) — บรรทัด `free: true` ราคา 0 ตัดสต๊อกปกติ เก็บราคาปกติ/ต้นทุน ไม่เตือนต่ำกว่าทุน ไม่ได้แต้ม; สินค้า `saleMode` ของแถมเท่านั้น ขายปกติไม่ได้ / ไม่ขาย = error; แถมนอกโปรต้องมีสิทธิ์ `pos.free_gift` + เหตุผล (ตรวจตอนชำระ) ลง log `notable`; รายงานมี `freeCost` — e2e หัวข้อ "free:"
- [x] schema + migration 8 ตัว (ตัวที่ 8 = รับคืนบางรายการ `sale_return`/`sale_return_line`/`sale_return_refund` append-only + trigger คืนได้เฉพาะบิลชำระแล้ว / บิลที่มีใบคืนห้ามยกเลิก; ตัวที่ 6–7 = ใบกำกับภาษีเต็มรูป `tax_invoice` + `sale.rounding` + ชุดเลขที่ `INV{BB}{MM}-{SEQ:5}` ทุกสาขา; ตัวที่ 5 = ร้านยา: `drug_set`/`drug_set_item` ชุดยา, `label_template` แบบฉลาก + แบบเริ่มต้น 70×50 มม., `sale_line_control` ข้อมูลยาควบคุมต่อรายการ append-only, `sale_line.legal_class/label_usage`; ตัวที่ 3 = แต้มสะสม `loyalty_*` + ข้อมูลสุขภาพ `customer_health` + ช่องแต้มในบิล, ตัวที่ 4 = โปรแกรมแต้มเริ่มต้น 25 บาท = 1 แต้ม / 1 แต้ม = 0.25 บาท / ใช้ขั้นต่ำ 100 / ไม่หมดอายุ — แก้ได้ที่หน้าตั้งค่า; ตัวที่ 2 = `user_pref` ปุ่มลัดรายคน; ตัวแรก = กฎ DB + ค่าเริ่ม: สาขา HQ, เครื่อง P01/P02, เลขที่ `TV{BB}{MM}-{SEQ:5}` / ใบยกเลิก `CN{BB}{MM}-{SEQ:4}`, ช่องทางชำระ 6 แบบ, ช่วงกะ เช้า/บ่าย/ดึก) — ลง dev DB ในเครื่องแล้ว **ยังไม่ลง UAT/production**
- [x] API ตามตารางด้านล่าง, unit test (`src/rules.spec.ts` — เลขที่เอกสาร, VAT ใน/นอก/ไม่มี, ส่วนลดกระจาย, รับชำระ/ทอน), e2e (`test/e2e-sales.mjs` — ต้องรัน master-data + inventory ด้วย)
- [x] หน้าเว็บ (frontend `app/page/pos/*`): หน้าขาย, บิลขาย/กะ, ตั้งค่า, ใบเสร็จ 80 มม. `/print/pos-receipt/[id]`
- [x] ปุ่มลัดตั้งได้รายคน + ค่าเริ่มของร้าน (2026-12-09) — รายการคำสั่ง/ปุ่มเริ่มต้นอยู่ฝั่งหน้าเว็บ `app/lib/pif/pos-keys.tsx`; service เก็บแค่คำสั่งที่เปลี่ยน
- [x] CI ตรวจอย่างเดียว (unit + e2e + docker build ในไฟล์ CI เดียวกับ purchasing)
- [x] ช่วงที่ 2 (2026-12-09): สมัครสมาชิกหน้าร้าน (ชื่อ + เบอร์ → master-data), แต้มสะสม (กฎ × + − ไม่ให้แต้ม, ใช้แต้มเป็นส่วนลด, หมดอายุ, ยกเลิกบิลคืนแต้ม), ประวัติแพ้ยา/โรคประจำตัว + เตือนตอนขาย — unit test `src/loyalty.spec.ts`, e2e หัวข้อ "สมาชิก / แต้ม / แพ้ยา"; ขอความยินยอม (consent) ทำแล้ว — ดูบรรทัดถัดไป
- [x] ความยินยอมเก็บข้อมูลสุขภาพ (PDPA ม.26, 2026-12-09): migration `20261216100000_health_consent` (`consent_version/consent_method/withdrawn_*`), ข้อความใน `src/consent.ts` + app_setting `pos.health_consent` — unit test ใน `src/rules.spec.ts`, e2e หัวข้อ "consent:"
- [x] ช่วงที่ 3 ร้านยา (2026-12-09): ชุดยา, ฉลากยา (แบบตั้งได้ + ข้อมูลฉลากของบิล), ยาควบคุม (กฎต่อประเภทยา, กรอกตอนชำระ, บัญชี ขย.), จอลูกค้า (หน้าเว็บอย่างเดียว) — unit test `src/pharmacy.spec.ts`, e2e หัวข้อ "ร้านยา"
- [x] ใบกำกับเต็มรูปรวมหลายบิล (2026-12-09): migration `20261218100000_tax_invoice_multi` (`tax_invoice_sale` — ใบเดิมเติมให้ 1 บิล), e2e หัวข้อ "tim:"
- [x] ใบกำกับภาษีเต็มรูป + ปัดเศษเงินสด (2026-12-09, merge แล้ว): `src/tax-invoice.controller.ts`, `cashRound`/`checkBuyer` ใน `src/rules.ts` — unit test ใน `src/rules.spec.ts`, e2e หัวข้อ "ปัดเศษเงินสด / ใบกำกับภาษีเต็มรูป"
- [x] ยกเลิกใบรับคืน (2026-12-09): migration `20261217100000_sale_return_void`, e2e หัวข้อ "rvoid:"
- [x] รับคืนสินค้าบางรายการ (2026-12-09): `src/returns.controller.ts` + คิดยอดที่ `src/returns.ts` (unit test `src/returns.spec.ts`), e2e หัวข้อ "return:"
- [x] ช่วงที่ 4 รายงาน (2026-12-09): `GET /reports/sales` (สิทธิ์ `pos.report`) + มุมมองหมวด/ยี่ห้อ, เทียบช่วงก่อนหน้า, ยอดปัดเศษ — e2e หัวข้อ "รายงาน"; รายงานปิดกะพิมพ์ฝั่งหน้าเว็บจาก `GET /shifts/:id`

## ทำงานร่วมกับ service อื่น

| กับ | ทาง | ใช้ทำอะไร |
|---|---|---|
| master-data | `POST /api/master/internal/prices/resolve` (+ `priceLevel` เลือกระดับราคาเอง), `internal/products` | ราคา/หน่วย/ภาษี/ต้นทุนเฉลี่ย ทุกครั้งที่คำนวณบิล (หน้าขายค้นสินค้า/ลูกค้า/บาร์โค้ดจาก master-data ตรง) |
| master-data | `internal/customers/member` (สมัครสมาชิก), `internal/customers` (ประเภท/กลุ่มลูกค้า ใช้คิดแต้ม) | สมัครสมาชิกหน้าร้าน (เบอร์ซ้ำ = คืนลูกค้าเดิม), เงื่อนไขกฎแต้ม; สรุปสินค้า (`internal/products`) มียี่ห้อ หมวด ตัวยา ใช้คิดแต้ม/เทียบแพ้ยา |
| master-data | `internal/units/lock`, `internal/price-alerts` (หลังบันทึกบิล ไม่สำเร็จไม่กระทบบิล) | ล็อกหน่วยที่ใช้แล้ว, บันทึกแจ้งเตือน "ขายต่ำกว่าทุน" ด้วยราคาที่ขายจริง (แก้ราคา/ส่วนลด) อ้างเลขที่บิล |
| purchasing | `POST /api/purchasing/internal/promotions/active` `{channel, date}` (cache `PROMO_CACHE_SEC` ค่าเริ่ม 30 วิ) | โปรที่อนุมัติแล้วในวันนั้นของช่องทาง (ค่าตั้ง `promo_channel` ค่าเริ่ม `หน้าร้าน`; ว่าง = ปิดโปรอัตโนมัติ) — บริษัท/แผนกขยายเป็น pro_id ให้แล้ว; ไม่มี `purchasing=` ใน `PEER_URLS` = ไม่ใช้โปร, ดึงไม่ได้ = ขายต่อได้ + `promo.error` |
| purchasing (เรียกเข้ามา) | `POST /api/sales/internal/free-gifts` `{from, to, promotionIds?, saleLineIds?, outOfPromo?}`, `POST internal/promo-usage` `{promotionIds}` (x-internal-key) | บรรทัดของแถมในบิลชำระแล้ว (หักที่คืนแล้ว `returnedBase`) → รายงานของแถม/ใบเบิกคืน CL; สรุปต่อโปร (บิล ชุด ทุนของแถม ยอดขาย/ทุนสินค้าในโปรหลังหักคืน ยอดหักตอนคืน) → หน้าโปร/วิเคราะห์โปร |
| finance | `internal/credit-check`, `internal/credit-requests`, `internal/ar-credit-used` + outbox `ar.invoice` / `ar.invoice.void` / `ar.credit` / `ar.credit.void` (`SALES_AR_TARGET`, ค่าเริ่ม finance) | ขายเชื่อ: ตรวจเครดิต/ขออนุมัติ, ตั้งหนี้, ยกเลิก, ลดหนี้จากใบรับคืน (หัวข้อ "ขายเชื่อหน้าร้าน") |
| inventory | `internal/stock-summary` | สต๊อกขายได้ของของแถม — ไม่พอ + โปรมีของแถมสำรอง → ใช้ตัวสำรอง |
| inventory | outbox → `sale.completed` / `sale.voided` / `sale.returned` / `sale.revised` (แก้ไขบิล) (`SALES_EVENT_TARGETS=inventory`) | ตัดสต๊อกทีละล็อต: ล็อตที่ระบุ (เลือกเอง/ยิง GS1) ก่อน → ตามค่าตั้ง `lot_pick_mode` fefo (ค่าเริ่ม) / fifo; สต๊อกไม่พอไม่บล็อก (ลงล็อต UNKNOWN ติดลบให้คลังตามแก้); ยกเลิก = คืนเข้าล็อต/จุดวางเดิม; รับคืนบางรายการ = คืนเข้าล็อตที่บิลตัดไป (`restock: false` → สถานะ hold) |
| master-data (เรียกเข้ามา, Card Data) | `POST /api/sales/internal/sale-lines` `{from, to, customerIds?, productIds?, proIds?, sellers?, limit, offset}`, `POST internal/sale-lines/group` `{…, by: [customer\|product\|seller\|terminal\|month\|day]}` (x-internal-key, `src/sale-lines-internal.controller.ts`) | รายการขายทีละบรรทัดของบิลชำระแล้ว (วันที่ = `paid_at` เวลาไทย) / ยอดจัดกลุ่ม 1–2 มิติ → หน้า Card Data (SRC-0074, 2026-12-14) |

สินค้าใน inventory อ้างด้วย `stockProId` = `product.coreProId` ของ master-data — สินค้าที่ไม่มี core pro_id ใช้รหัสสินค้าใหม่ (7 หลัก) แทน

## Endpoint

| Endpoint | สิทธิ์ | ทำอะไร |
|---|---|---|
| `GET /setup?terminalId=` | ล็อกอิน | สาขา เครื่อง ช่องทางชำระ ช่วงกะ ชุดเลขที่ ค่าตั้ง + ค่าที่มีผลกับเครื่องนั้น (`effective`) |
| `PUT /settings` `{scopeType: branch\|terminal, scopeId, key, value}` | pos.settings | ค่าตั้ง (ดู `src/settings.ts`): promo_channel (ช่องทางของโปรของแถม — ว่าง = ปิด), vat_mode, receipt_print, shift_mode, require_shift, shift_cash_count, lot_pick_mode, sales_channel, default_price_level, label_auto (พิมพ์ฉลากยาอัตโนมัติ), customer_display (จอลูกค้า), allow_payment (แสดงปุ่มชำระเงิน — ขายส่ง = ปิด), cash_rounding (ปัดเศษเงินสด: none / down_ / nearest_ × 0.25 / 0.50 / 1 — เฉพาะบิลจ่ายเงินสดล้วน), promptpay_id (พร้อมเพย์ของร้าน ตรวจด้วย `promptPayId` — หน้าเว็บสร้าง QR เอง ไม่เชื่อมธนาคาร) — เครื่องทับสาขา, `value: null` ที่เครื่อง = กลับไปใช้ค่าสาขา |
| `POST /doc-series/preview`, `POST /doc-series` | — / pos.settings | รูปแบบเลขที่: ข้อความ + token `{BRANCH} {TERMINAL} {YYYY} {YY} {BBBB} {BB} {MM} {DD} {SEQ:n}`, รันต่อสาขา/ต่อเครื่อง, รีเซ็ต ไม่/ปี/เดือน/วัน — ปฏิเสธรูปแบบที่ทำให้เลขชน (`checkPattern`); เปลี่ยน = ปิดชุดเดิม + ชุดใหม่ |
| `PATCH /branches/:id`, `POST/PATCH /terminals`, `/payment-methods`, `/shift-templates` | pos.settings | หัวใบกำกับภาษี, เครื่องขาย, ช่องทางชำระ (`needsRef` = บังคับเลขอ้างอิง — โอนปิดเป็นค่าเริ่มตั้งแต่ 2026-12-20), ช่วงกะ — ไม่มีลบ ใช้ active=false |
| `GET /keymap`, `PUT /keymap/me` `{keys \| null}`, `PUT /keymap/default` `{keys \| null}` | ล็อกอิน / pos.sell (ของตัวเองเท่านั้น) / pos.settings | ปุ่มลัดหน้าขาย: `{ actionId: ["Alt+Q", …] }` เก็บเฉพาะที่ต่างจากค่าเริ่ม (ตรวจรูปแบบด้วย `checkKeymap`) — ของผู้ใช้อยู่ `user_pref` key `pos.keymap`, ของร้านอยู่ `app_setting` key `pos.keymap.default`; ใช้ ผู้ใช้ → ร้าน → ค่าในโค้ดหน้าเว็บ; `null` = ล้าง |
| `GET /shifts/current?terminalId=`, `GET /shifts`, `GET /shifts/:id` | pos.sell | กะ + ยอดที่ระบบคิด (แยกช่องทาง หักเงินคืนของใบรับคืนในกะนี้ (`byMethod[].refund`), เงินสด = ตั้งต้น + ขายสด − คืนเงินสด + เข้า − ออก, `returns` = จำนวน/ยอดใบคืน, ไม่นับบิลยกเลิก) — ไม่มี shift.manage เห็นเฉพาะกะตัวเอง |
| `POST /shifts/open`, `POST /shifts/:id/cash`, `POST /shifts/:id/close` | pos.sell (กะคนอื่น: shift.manage) | เปิดกะ (1 กะ/เครื่อง), เงินเข้า/ออก (ต้องมีเหตุผล), ปิดกะ (นับเงินสดถ้า `shift_cash_count`; ช่องทางอื่นว่าง = ตรงกับระบบ) |
| `POST /sales/quote` | pos.sell | คำนวณบิล (ไม่บันทึก): **โปรของแถม** — นับเฉพาะบรรทัดขายปกติที่ไม่มี error (ของแถมไม่นับเข้าโปรอื่น), จำนวน = รวมหน่วยฐานทุกหน่วยเทียบ `minValue × unitNum`, ยอดเงิน = หลังลดรายแถว; รอบ = ปัดลง (ไม่ซ้ำ = 1), เพดานชุด ต่อบิล/ต่อลูกค้าตลอดโปร (ต้องเลือกลูกค้า)/รวมทั้งโปร (นับบิลชำระแล้ว ไม่นับบิลยกเลิก) + งบของแถมจากบริษัท `budgetSets` (หมด = "ของแถมจากบริษัทหมดแล้ว — จบโปร"); หลายโปรใช้สินค้าซ้อนกัน = ใช้ได้ทีละโปร ระบบเลือกตามเลขโปร หรือ `promoChoice: [id…]` ตามลำดับ; ของแถมต่อท้ายเป็นบรรทัด `autoApplied: true, promotionId` (หน่วย: ชื่อหน่วยตรง → ตัวคูณตรง → หน่วยฐาน × ตัวคูณ), โปรลดเงิน → `promoDiscount` (ส่วนลดท้ายบิล ลำดับ ให้เอง → โปร → แต้ม); `promoRemoved: [{promotionId, proId, reason}]` = เอาของแถมออก; คืน `promo: {results (progress/threshold/sets/reason/applied), applied, conflictIds, discount, removed, notes, error}` — หน้าบ้านไม่ต้องส่งบรรทัด autoApplied กลับมา (ส่งมาก็ถูกคิดใหม่); บรรทัด `{free: true, freeReason}` = ของแถม (คืน `lineType`, `saleMode`, `freeReason`), ต่อบรรทัดมี `drug` (ข้อมูลยาจาก master-data), `labelUsage` (ที่ส่งมา หรือวิธีใช้จากข้อมูลยา), `control` (กฎของประเภทยานั้น); ทั้งบิลมี `control: {fields, lines}` = กฎที่เข้มสุดรวมทุกบรรทัด (null = ไม่มียาควบคุม); ราคา คำเตือน (ต่ำกว่าทุน/หน่วยไม่เปิดขาย) error ต่อบรรทัด ยอด VAT; มีลูกค้า → `loyalty` (ยอดแต้ม, แต้มที่จะได้, `redeemPoints` → ส่วนลด/error) + `health` (มีแพ้ยา/โรคประจำตัว, บรรทัดที่ตรงกับยาที่แพ้ — ไม่มี health.view เห็นแค่ "(ซ่อน)") — คืนแม้บิลยังว่าง |
| `POST /sales/hold`, `GET /sales/held`, `DELETE /sales/:id` | pos.sell | พักบิล (ยังไม่มีเลขที่), ส่ง `saleId` = แทนบิลพักเดิม; ลบได้เฉพาะบิลพัก |
| `POST /sales/checkout` | pos.sell (แถมนอกโปร: + pos.free_gift) | รับชำระ: ของแถมนอกโปรต้องมีเหตุผล; ของแถมตามโปรไม่ต้องมีสิทธิ์ เอาออกต้องมีเหตุผล (ลง log `notable`) → บันทึก `sale_promotion` ต่อโปร; `control: {buyerName, buyerIdNo, pharmacist, reason}` (ตรวจตาม `quote.control` — ช่องบังคับ, เลขบัตร 13 หลัก check digit → บันทึก `sale_line_control` ต่อรายการ), `payments: [{method, amount, ref}]` รวม ≥ ยอด, เกินได้เฉพาะเงินสด (ทอน) → ออกเลขที่ (ตอนนี้เท่านั้น) → บันทึก → `sale.completed`; จ่ายเงินสดล้วน + `cash_rounding` = ต้องรับ ≥ `quote.cashPayable` และเก็บส่วนต่างใน `sale.rounding` (ยอด/VAT ไม่เปลี่ยน) |
| `POST /sales/:id/void` `{reason}` | sale.void | ยกเลิกบิลที่ชำระแล้ว: ออกเลขใบยกเลิก + `sale.voided` (คืนสต๊อก) + คืนแต้มที่ใช้เข้าก้อนเดิม / ถอนแต้มที่ได้ — บิลเดิมยังอยู่ |
| `POST /sales/:id/returns/preview` `{lines: [{saleLineId, qty}]}` | sale.return | คิดยอดคืน (ไม่บันทึก): ราคาหลังลดรายแถว, ส่วนลดท้ายบิล+แต้มแบ่งตามสัดส่วน, `freeDeduct`/`freeDeductDetail` = หักทุนของแถมเมื่อของที่เหลือไม่ถึงเกณฑ์โปร (ตาม `sale_promotion.rule`) และไม่ได้คืนของแถมมาด้วย (หักผ่านส่วนลด → VAT ถูกต้อง, ไม่เกินยอดคืน), VAT, แต้มที่ถอน/คืน, `full` = ใบนี้ทำให้คืนครบ (ใช้ยอดที่เหลือ) |
| `POST /sales/:id/returns` `{terminalId, reason, lines: [{saleLineId, qty, restock}], refunds: [{method, amount, ref}]}` | sale.return | ออกใบรับคืน/ใบลดหนี้ (เลขที่ชุด `VOID_NOTE`) — ยอดคืนเงินรวมต้องเท่ายอดคืน, ผูกกะที่เปิดอยู่ของเครื่อง (`require_shift` = ต้องมีกะ), ถอนแต้มที่ได้ (ก้อนของบิลก่อน) + คืนแต้มที่ใช้เข้าก้อนเดิม, `sale.returned` → inventory; ล็อกแถวบิลกันคืนซ้อน; บิลที่มีใบคืนแล้วยกเลิกทั้งบิลไม่ได้ |
| `GET /sale-returns?from=&to=&terminalId=&shiftId=&saleId=&q=`, `GET /sale-returns/:id` | pos.sell | ค้นใบรับคืน / ใบ + บิลเดิม + สาขา (พิมพ์ 80 มม.) — `GET /sales/:id` มี `returns` ด้วย · `GET /sale-returns/:id` มี `fullInvoice` เมื่อบิลมีใบกำกับเต็มรูปใช้อยู่ ณ เวลารับคืน (ผู้ซื้อ, ใบกำกับเดิม + บิลในใบ, `originalValue` ไม่รวม VAT, `priorNotes/priorValue` ใบคืนหลังออกใบกำกับก่อนใบนี้ที่ยังไม่ยกเลิก, `correctValue`, `diffValue`, `diffVat`) → หน้าเว็บพิมพ์ใบลดหนี้เต็มรูป A4 (ม.86/10) เลขเดียวกับใบคืน |
| `POST /sale-returns/:id/void` `{reason}` | sale.void | ยกเลิกใบรับคืน (แถว `sale_return_void` append-only — ใบคืนเดิมไม่แก้): ได้เฉพาะ**ใบล่าสุดที่ยังไม่ยกเลิก**ของบิล และ**กะที่รับคืนยังเปิดอยู่** → กะไม่หักเงินคืนใบนั้น, `sale.return_voided` (inventory ตัดของที่รับคืนกลับ), แต้ม: ตัดแต้มที่เคยคืนกลับ (`void_restore` — แต้มไม่พอ = ยกเลิกไม่ได้) / ให้แต้มที่ถอนกลับ (`void_reverse`); รายงาน/กะ/ยอดที่คืนได้ไม่นับใบที่ยกเลิก; ใบคืนถูกยกเลิกหมด = ยกเลิกทั้งบิลได้ |
| `POST /members` `{name, phone, kind?, taxId?, branchNo?, contactName?, email?, lineId?, note?, address?: {line1, line2?, subdistrict?, district?, province?, postcode?}}` | pos.sell | เพิ่มลูกค้า/สมัครสมาชิกหน้าร้าน (ส่งต่อ master-data: ประเภท `POS_MEMBER`) — บังคับแค่ชื่อ + เบอร์ (2026-12-16 เพิ่มช่องไม่บังคับตามที่ผู้ใช้ขอ) · เบอร์ซ้ำ หรือเลขภาษี+สาขาซ้ำ → `created: false` + ลูกค้าเดิม · master-data ตอบ 400 (ช่องผิด) → ตอบ 400 ข้อความเดิม |
| `GET /members/:id/points`, `POST /members/:id/points/adjust` `{points, reason}` | pos.sell / loyalty.adjust | ยอดแต้มที่ใช้ได้ (หักก้อนที่ถึงวันหมดอายุแล้ว), หมดอายุถัดไป, สมุดแต้ม; ปรับมือ + = ก้อนใหม่, − = ตัดก้อนใกล้หมดอายุก่อน ห้ามติดลบ |
| `GET/PUT /loyalty/program`, `POST/PUT/DELETE /loyalty/rules[/:rid]` | ล็อกอิน / pos.settings | โปรแกรมแต้ม (บาทต่อแต้ม, ปัด, มูลค่าแต้ม, ขั้นต่ำ, เพดาน %, หมดอายุ never/months/year_end, ประเภทลูกค้าที่ได้แต้ม) + กฎ (`checkRule`) |
| `GET/PUT /members/:id/health` | health.view / health.manage | แพ้ยา `[{name, ingredientId?, reaction?}]`, โรคประจำตัว, หมายเหตุ — เปิดดู/แก้ลง log ทุกครั้ง (log ไม่เก็บชื่อยา/โรค เก็บแค่จำนวน); **PUT ต้องมีความยินยอมแล้ว** หรือส่ง `consent: {method: verbal\|signed, version}` มาพร้อมกัน (version ต้องเป็นฉบับปัจจุบัน); GET คืน `consentAt/By/Version/Method`, `withdrawnAt/By`, `consentCurrentVersion` |
| `GET /health-consent`, `PUT /health-consent` `{text}` | ล็อกอิน / pos.settings | ข้อความขอความยินยอม `{version, text}` (app_setting `pos.health_consent`, ไม่ตั้ง = `DEFAULT_CONSENT` ⚠️ ร่างโดยผู้พัฒนา ให้ร้าน/DPO ทวน) — แก้ข้อความ = version + 1 |
| `POST /members/:id/health/consent` `{method, version}`, `POST /members/:id/health/withdraw` `{reason?}` | health.manage | บันทึกความยินยอม (ใหม่/ฉบับใหม่) · ถอนความยินยอม = **ลบแพ้ยา/โรค/หมายเหตุทันที** + บันทึกคนถอน (log เก็บแค่จำนวนที่ลบ) |
| `GET/POST /drug-sets`, `PUT /drug-sets/:id` (`?q=&productId=&all=1`) | ล็อกอิน / drugset.manage | ชุดยา — รายการแก้ทั้งชุด (ชื่อ/รหัส/หน่วยดึงจาก master-data ตอนบันทึก), ไม่มีลบ ใช้ active=false |
| `GET /label-templates`, `POST`, `PATCH /label-templates/:id` | ล็อกอิน / pos.settings | แบบฉลาก (`checkTemplate`: 15–300 มม., ตัวอักษร 5–30 pt, ช่องใน `LABEL_KEYS`) — ค่าเริ่ม 1 แบบ |
| `GET /sales/:id/labels` | pos.sell | ข้อมูลฉลากของบิล (เฉพาะสินค้าที่มีข้อมูลยา) สำหรับพิมพ์ซ้ำ |
| `GET/PUT /control-rules` | ล็อกอิน / pos.settings | กฎยาควบคุม `{ประเภทยา: {buyerName, buyerIdNo, pharmacist, reason: off\|ask\|required}}` เก็บ `app_setting` key `pos.control_rules` (ไม่ตั้ง = ค่าในโค้ด `DEFAULT_CONTROL_RULES`) |
| `GET /controlled-sales?from=&to=&legalClass=&q=` | control.report | บัญชีขายยาควบคุม (ขย.) + สถานะบิล (ยกเลิกยังแสดง) |
| `POST /sales/:id/tax-invoice` `{buyerName, buyerAddress, buyerTaxId?, buyerBranchNo?, customerId?}` | pos.sell | ออกใบกำกับภาษีเต็มรูปจากบิลที่ชำระแล้ว (บิลต้องมี VAT, สาขาต้องมีชื่อนิติบุคคล + เลขผู้เสียภาษี, บิลหนึ่งอยู่ในใบที่ใช้อยู่ได้ใบเดียว) — เลขที่ชนิด `TAX_INVOICE_FULL` |
| `POST /tax-invoices` `{saleIds: [...], buyer…}` | pos.sell | ใบเดียวรวมหลายบิล (≤ 100, สาขาเดียวกัน, ชำระแล้ว มี VAT ยังไม่มีใบใช้อยู่) — บิลเรียงตามเวลาชำระ, `tax_invoice.sale_id` = บิลแรก, ลูกค้าคนเดียวกันทุกบิล = ผูก customerId; ค้นบิลที่ยังไม่มีใบ: `GET /sales?status=paid&noTaxInvoice=1&customerId=` |
| `POST /tax-invoices/:id/void` `{reason}` | sale.void | ยกเลิกใบกำกับเต็มรูป (ออกใหม่ได้เลขใหม่); ยกเลิกบิล = ยกเลิกใบที่มีบิลนั้นให้ด้วย (ใบรวม = ยกเลิกทั้งใบ แล้วออกใหม่ให้บิลที่เหลือ) |
| `GET /tax-invoices?status=&from=&to=&q=`, `GET /tax-invoices/:id` | pos.sell | ค้นใบกำกับ (q = เลขใบ/ผู้ซื้อ/เลขภาษี/เลขบิลใดก็ได้ในใบ; คืน `bills`, `total`, `vatAmount` รวม) / ใบ + `bills` (รายการ ชำระ) + `totals` รวมทุกบิล + `sale` (บิลแรก) + สาขา สำหรับพิมพ์ A4 · `GET /sales/:id` → `taxInvoices` มี `billCount` |
| `GET /sales?from=&to=&status=&q=&terminalId=&shiftId=`, `GET /sales/:id` | pos.sell | บิลขาย (`GET /sales/:id` มี `promotions` = โปรที่บิลได้) — ไม่มี shift.manage เห็นเฉพาะบิลที่ตัวเองเป็นผู้ขาย |
| `GET /reports/sales?from=&to=&groupBy=&terminalId=&shiftId=&seller=` | pos.report | ยอดขาย (วันที่ = วันชำระ เวลาไทย, YYYY-MM-DD, ค่าเริ่มวันนี้, ยาวสุด 400 วัน) groupBy: day, month, hour, weekday, seller, terminal, shift, customer → บิล ยอด VAT ส่วนลด ลดจากแต้ม ทุน (ทุนเฉลี่ย ณ ตอนขาย รวมของแถม) `freeCost` ทุนของแถม กำไร เฉลี่ย/บิล ยกเลิก (แยก ไม่รวมยอด); `method` = ยอดแยกช่องทาง หลังแก้ประเภทการชำระ (+ `totalAtSale`, `fix`); `product` = รายสินค้า (หลังลดรายแถว ก่อนลดท้ายบิล, จำนวนหน่วยฐาน, ทุน/กำไร ก่อน VAT, 1,000 แถวแรก); `brand` / `category` (+ `categoryType` ค่าเริ่ม THERAPEUTIC — หมวดหลักของประเภทนั้น) = รวมรายสินค้าตามข้อมูลจาก master-data `internal/products` ณ ตอนดู (บิลไม่นับซ้ำ, `products` = จำนวนสินค้า); มุมมองรายบิลมี `rounding` (ปัดเศษเงินสด); `compare=prev` → `previous: {from, to, totals}` ช่วงยาวเท่ากันก่อนหน้า (มุมมองสินค้า/หมวด/ยี่ห้อใช้ยอดแบบเดียวกัน) + `totals`; `totals.returns` = ใบรับคืนในช่วง (ตามวันที่ออกใบคืน, กรองเครื่อง/กะของใบคืน, พนักงานของบิลเดิม) + `totalAfterReturns` / `profitAfterReturns` |
| `GET /audit?entity=&scope=&scopeRef=&actor=&from=&to=` | audit.view | ประวัติ — scope `TERMINAL`/`BRANCH` = ทุกอย่างของเครื่อง/สาขา |

## รูปสลิป / หลักฐานการชำระ (เพิ่ม 2026-12-20 — SRC-0101 P8, `src/sale-attachments.controller.ts`)

ผู้ใช้สั่ง: โอนเงินไม่บังคับเลขอ้างอิง ใช้รูปสลิปแทน (ไม่บังคับ) · migration `20261230000000_sale_attachment` สร้างตาราง `sale_attachment` (append-only — trigger `forbid_change`) และตั้ง `payment_method.needs_ref = false` ให้ช่องทางแบบ `transfer` (เปิดกลับได้ที่หน้าตั้งค่า POS)

| Endpoint | สิทธิ์ | ทำอะไร |
|---|---|---|
| `GET /sales/:id/attachments` | pos.sell | ไฟล์ของบิล |
| `POST /sales/:id/attachments` (multipart `file`, `kind` slip\|other) | pos.sell | แนบได้เฉพาะบิล `paid`, ≤ 5 ไฟล์/บิล, ตรวจชนิดจากเนื้อไฟล์ (JPG/PNG/WEBP/PDF) ≤ 8 MB, เก็บ `UPLOAD_DIR/<เดือน>/<uuid>.<ext>` 5 ปี + audit |
| `GET /sale-attachments/:id/file` | pos.sell | ไฟล์ (nosniff) |

- หน้า POS: ช่องทางที่ไม่ใช่เงินสดมีช่อง "รูปสลิปโอน (ไม่บังคับ)" ในหน้ารับชำระ → อัปโหลดหลังชำระสำเร็จ (ไม่สำเร็จ = เตือน บิลยังชำระแล้ว)
- ⚠️ UAT/production: ต้อง mount volume ให้ `UPLOAD_DIR` ของ sales (`tools/deploy/server/run-services.sh` เพิ่ม sales แล้ว) + migrate sales

## กฎที่ฐานข้อมูลบังคับเอง (migration ท้ายไฟล์)

| กฎ | วิธี |
|---|---|
| ใบกำกับเต็มรูปห้ามลบ เปลี่ยนได้ทางเดียว issued → voided, ใบที่ใช้อยู่ 1 ใบ/บิล, เลขผู้เสียภาษี 13 หลัก/สาขา 5 หลัก; บิลในใบ (`tax_invoice_sale`) append-only ต้องชำระแล้ว มี VAT สาขาเดียวกับใบ และไม่อยู่ในใบอื่นที่ใช้อยู่ | trigger `tax_invoice_guard`, `tax_invoice_sale_guard`, partial unique `tax_invoice_issued_one`, CHECK |
| บิลชำระแล้วห้ามลบ ห้ามแก้ยอด/ปัดเศษ/เลขที่/ลูกค้า/ผู้ขาย — เปลี่ยนได้ทางเดียว paid → voided หรือผ่าน "แก้ไขบิล" (ต้องมี `sale_revision` — หัวข้อแก้ไขบิล); บิลยกเลิกอ่านอย่างเดียว | trigger `sale_lock`, `sale_revision_required` |
| รายการ/การชำระแก้ได้เฉพาะตอนบิลยัง held (checkout จึงใส่รายการตอน held แล้วค่อยเปลี่ยนเป็น paid ใน transaction เดียว) | trigger `sale_line_lock`, `sale_payment_lock` |
| เลขที่/เลขใบยกเลิกห้ามซ้ำในสาขา, ชุดเลขที่ใช้อยู่ 1 ชุด/ชนิดเอกสาร/สาขา, กะเปิด 1 กะ/เครื่อง | partial unique |
| `audit_log`, `cash_movement`, `loyalty_ledger`, `sale_line_control`, `sale_return*` append-only | trigger `forbid_change` |
| ใบรับคืนออกได้เฉพาะบิล paid; บิลที่มีใบรับคืนห้ามเปลี่ยนเป็น voided | trigger `sale_return_paid_only`, `sale_void_after_return` |
| จำนวน > 0, ส่วนลด ≤ ราคา, ยอด ≥ 0, ชำระ > 0, รูปแบบต้องมี `{SEQ` | CHECK |

## แต้มสะสม (`src/loyalty.ts` — มี unit test)

- **คิดแต้ม** `earnPoints`: ต่อบรรทัด = ยอดหลังส่วนลด (กระจายส่วนลดท้ายบิล/แต้มตามสัดส่วน) ÷ บาทต่อแต้ม → กฎ "รายสินค้า" ตามลำดับ → รวม → กฎ "ทั้งบิล" ตามลำดับ → ปัด; กฎที่เข้าเงื่อนไขทำต่อกัน (× + −), `none` = 0, `stop` = ไม่ดูกฎถัดไป, ไม่ติดลบ; เงื่อนไข: สินค้า/หมวด/ยี่ห้อ (เฉพาะรายสินค้า), ประเภท/กลุ่มลูกค้า, วันในสัปดาห์, ช่วงวันที่ (เวลาไทย), ยอดบิลขั้นต่ำ
- **ใช้แต้ม** = ส่วนลดท้ายบิลอีกก้อน (`sale.points_discount`; `bill_discount` = ส่วนลดที่ให้เองเท่านั้น) — ขั้นต่ำ / ต้องมีพอ / ไม่เกิน `redeem_max_pct` ของบิล
- **ก้อนแต้ม** `loyalty_lot` (วันหมดอายุตามโปรแกรม ณ วันที่ได้) + **สมุด** `loyalty_ledger` append-only (ยอด = ผลรวม); ใช้แต้มตัดก้อนใกล้หมดอายุก่อน (เก็บ `uses` ไว้คืนตอนยกเลิก); ก้อนหมดอายุลงสมุด `expire` ตอนลูกค้ามาใช้/ซื้อครั้งถัดไป — ทุกการตัด/เพิ่มล็อกตามลูกค้า (`pg_advisory_xact_lock`) ใน transaction เดียวกับบิล
- **แพ้ยา** `allergyHits`: ตรง `ingredientId` หรือชื่อที่แพ้ (≥ 3 ตัวอักษร) อยู่ในชื่อสินค้า/ชื่อตัวยา — เตือนอย่างเดียว ไม่บล็อก (หน้าขายให้ยืนยันก่อนชำระ)

## เลขที่เอกสาร (`src/support.ts` `nextDocNo`)

ตัวนับ `doc_counter` (ชุด × เครื่อง/ทั้งสาขา × งวด ตามเวลาไทย) ล็อกแถวด้วย `INSERT … ON CONFLICT DO UPDATE … RETURNING` ใน transaction เดียวกับบิล → ไม่ข้าม ไม่ซ้ำ; ถ้าเลขที่ได้เคยออกไปแล้วในสาขา (เช่น เปลี่ยนรูปแบบกลับเป็นแบบเดิม) ข้ามไปเลขถัดไปให้เอง

## Log (ใครทำอะไร)

ทุก endpoint ที่เขียนข้อมูลเรียก `audit(tx, actor, entity, ref, action, detail, [scope, scopeRef])` ใน transaction เดียวกัน — บิล/กะ ส่ง `['TERMINAL', terminalId]`; log การขายเก็บ `notable` = แก้ราคา (จาก→เป็น), ส่วนลดต่อหน่วย, ต่ำกว่าทุน, ส่วนลดท้ายบิล (ส่วนลดไม่จำกัด แค่บันทึก — ตกลงกับผู้ใช้ 2026-12-09)

## Dev commands (จากโฟลเดอร์นี้)

```bash
# ครั้งแรก/สร้างใหม่: ../../../tools/dev-db/setup-services.sh (สร้าง user + .env + migrate ทุก service รวม sales)
ln -s ../membersoft-bridge/node_modules node_modules   # dependency ชุดเดียวกับ service อื่น (เครื่อง dev)
npm run generate       # prisma generate → generated/prisma
npm test               # jest — src/promo.spec.ts, src/rules.spec.ts (รวม cashRound/checkBuyer/promptPayId + ความยินยอม), src/loyalty.spec.ts, src/pharmacy.spec.ts, src/returns.spec.ts
npm run start          # หรือรันพร้อม service อื่น: tools/dev-db/run-services.sh (launch config "services")
npm run migrate:deploy # migrate deploy เท่านั้น
set -a && . ./.env && set +a && node test/e2e-sales.mjs   # e2e (สร้างสินค้า "E2E POS …" ใน master-data + รับเข้า inventory + ขาย/ยกเลิก/ปิดกะ บนเครื่อง P02)
```

## Docker

`docker build -f services/sales/Dockerfile -t sangthong-sales .` — **รันจาก root ของ repo**; image ไม่รัน migrate เอง

⚠️ production/UAT: สร้าง user (`scripts/db/create-sales-user.sql`) และ migrate ต้องให้ผู้ใช้อนุมัติและรันเองทุกครั้ง (กฎใน root CLAUDE.md)

## หน้าคีย์บิล + การพิมพ์ (เพิ่ม 2026-12-25 — SRC-0115 ข้อ 1–8)

- **การจัดส่งของบิล**: ค่าตั้ง `delivery_methods` (ชนิด `list` — 1–20 รายการ ≤ 40 ตัว, ค่าเริ่ม ซื้อหน้าร้าน / ขนส่งของร้าน / ขนส่งเอกชน / มารับเอง / ส่งรอบเมือง, ตัวแรก = ค่าเริ่มที่หน้าขาย) · `sale.delivery_method` (migration `20261234000000_sale_delivery_method`) — `POST /sales/hold` และ `/sales/checkout` รับ `deliveryMethod` (ต้องอยู่ในรายการ ไม่งั้น 400 · ไม่ส่ง = ไม่ระบุ) · แก้ภายหลังไม่ได้ (ไม่อยู่ในแก้ไขบิล)
- **ลำดับรายการตอนพิมพ์ ตั้งรายผู้ใช้**: `GET /keymap/print-order` → `{order, isDefault}` (ไม่ตั้ง = `shelf`) · `PUT /keymap/print-order {order: shelf|entry|name|code}` (ของตัวเอง, `user_pref` key `pos.print_order`) — หน้าเว็บเรียงเอง
- `GET /sales/:id` และ `GET /tax-invoices/:id` (ทุกบิลในใบ): ทุกบรรทัดมี `shelf {code, name, sortOrder, slot} | null` จาก master-data `internal/products` ณ ตอนอ่าน (อ่านไม่ได้ = null + log เตือน ไม่ทำให้พิมพ์ไม่ได้)
- ใบกำกับรวมหลายบิล "แยกทีละบิล" = หน้าเว็บเรียก `POST /sales/:id/tax-invoice` ทีละบิล (ไม่มี endpoint ใหม่)
- ตรวจ: `CORE_JWT_SECRET=... node test/e2e-pos-print.mjs` (ไม่สร้างบิล — ตั้งลำดับพิมพ์ของผู้ใช้ทดสอบแล้วคืนค่า)

## แก้ไขบิล (เพิ่ม 2026-12-23 — VAL-0025 R23-E1, SRC-0111 Q-0387, `src/bill-edit.controller.ts`)

ผู้ใช้ยืนยัน: แก้ได้ทุกบิล (รวมบิล VAT) · เหตุผลใส่หรือไม่ใส่ก็ได้ · มีประวัติการแก้ · ใบ VAT เก็บใบเดิมไว้แล้วออกใบลดหนี้/เพิ่มหนี้ให้อัตโนมัติ (ยังไม่ส่งให้ลูกค้า = ยกเลิกแล้วออกใหม่เลขใหม่ได้ — ใช้ยกเลิกบิล + ขายใหม่ตามเดิม)

| Endpoint | สิทธิ์ | ทำอะไร |
|---|---|---|
| `POST /sales/:id/edit/preview` `{lines, billDiscount?, priceLevel?, note?}` | sale.edit | คิดใหม่ (ไม่บันทึก) → `before/after` `{header, lines}`, `changes` (add/remove/change/header), `deltaTotal`, `deltaVat`, `adjKind` (credit_note/debit_note เมื่อบิลมี VAT และยอดเปลี่ยน), `settle` `{direction: collect\|refund, amount}` (บิลจ่ายจริง), `ar` `{kind: invoice\|credit, amount}` (บิลที่มีลงบัญชี), `control` (บรรทัดยาควบคุมใหม่ต้องกรอก) |
| `POST /sales/:id/edit` `{terminalId, lines, billDiscount?, note?, reason?, settle?: [{method, amount, ref}], control?, expectRevision?}` | sale.edit | บันทึก: เลขที่เดิม `sale.revision` + 1, `edited_at/by`, แถว `sale_revision` (append-only), รายการแก้แถวเดิมตามลำดับ (คง id) · ไม่มีอะไรเปลี่ยน = 400 · `expectRevision` ไม่ตรง = 400 (มีคนแก้ก่อน) |
| `GET /sales/:id/revisions` | pos.sell | ประวัติการแก้ (ใหม่ก่อน) |

- **ไม่เปลี่ยน:** ลูกค้า ชนิดเอกสาร (pos/delivery) VAT ใน/นอก/ไม่มี วันชำระ ปัดเศษ — ต้องการเปลี่ยน = ยกเลิกบิลแล้วออกใหม่ · ส่วนลดจากโปร/แต้ม คงยอดเดิม (ไม่คิดโปรใหม่ ไม่คิดแต้มใหม่) บรรทัดของแถมตามโปรเดิมคง `promotionId`
- **ห้ามแก้:** บิลยกเลิก · บิลที่มีใบรับคืนที่ใช้อยู่ · บรรทัดยาควบคุมที่บันทึกข้อมูลผู้ซื้อแล้ว (ตำแหน่ง/สินค้า/จำนวนต้องคงเดิม) — บรรทัดยาควบคุมใหม่ต้องส่ง `control`
- **ส่วนต่างเงิน:** บิลที่มีช่องทางลงบัญชี (ขายเชื่อ/ใบส่งสินค้า) → ทั้งส่วนต่างไปลูกหนี้: เพิ่ม = `ar.invoice` source `pos_edit` (sourceRef `<id บิล>:<ครั้งที่>`, `dueLike` = ครบกำหนดเท่าหนี้เดิม — ไม่ตรวจวงเงินซ้ำ ลง log) · ลด = `ar.credit` source `pos_edit` (เครดิตของร้าน หักบิลที่หน้าลูกหนี้) · บิลจ่ายจริง → `settle` รวมต้องเท่าส่วนต่าง (คืนเงินห้ามใช้ช่องทางลงบัญชี) ผูกกะที่เปิดอยู่ของเครื่อง (ต้องมีกะ) — `GET /shifts/:id` นับเข้าช่องทาง + `edits {count, collect, refund}`; กะเดิมของบิลไม่เปลี่ยนเงิน (ยอดบิลในกะเดิมแสดงยอดล่าสุด)
- **เอกสารปรับปรุง:** บิลมี VAT + ยอดเปลี่ยน → เลขใบลดหนี้ชุด `VOID_NOTE` (`CN…`) / ใบเพิ่มหนี้ชุด `DEBIT_NOTE` (`DN{BB}{MM}-{SEQ:4}` migration seed ทุกสาขา) เก็บที่ `sale_revision.adj_doc_no` — หน้าเว็บพิมพ์จากประวัติ
- **สต๊อก:** `sale.revised` → inventory (สภาพบิลล่าสุดทั้งใบ) ตัด/คืนส่วนต่าง refType `POS_EDIT`/`POS_EDIT_BACK` · ยกเลิกบิล/รับคืน นับ movement ของการแก้ด้วย
- **ยกเลิกบิลที่แก้แล้ว:** ถาม finance ก่อนว่าส่วนต่าง `pos_edit` ยังไม่ถูกตัด/หัก → `ar.invoice.void` / `ar.credit.void` ทุกครั้งที่แก้ · กะไม่นับเงินส่วนต่างของบิลที่ยกเลิก
- **รับคืนหลังแก้:** เพดานคืนลงบัญชี/คืนเงินจริงรวมส่วนต่างจากการแก้
- **กฎ DB** (migration `20261233000000_bill_edit`): `sale_guard` ยอมให้แก้บิล paid เฉพาะธุรกรรมที่ตั้ง `set_config('sales.bill_edit', <id บิล>, true)` และ `revision` + 1 เท่านั้น (เลขที่/วันชำระ/ลูกค้า/ชนิด/ปัดเศษ/สาขา ห้ามเปลี่ยน) · constraint trigger `sale_revision_required` (ตอน commit) ต้องมี `sale_revision` ของครั้งนั้น · `sale_child_guard` ให้แก้ `sale_line` ระหว่างแก้บิลนั้น (การชำระเดิมไม่แก้) · `sale_revision` append-only
- e2e หัวข้อ "edit:" (เงินสด, สต๊อก, กะ, ยกเลิก) และ "edit-ar:" (ใบส่งสินค้า → ลูกหนี้, ต้องมี finance)

## แก้ประเภทการชำระ (เพิ่ม 2026-12-26 — ผู้ใช้ขอ, `src/payment-fix.controller.ts` + `src/payment-fix.ts`)

ผู้ใช้เลือก: สิทธิ์เดียวกับแก้ไขบิล (`sale.edit`) · กะของบิลปิดแล้ว = ลงกะปัจจุบัน · เหตุผล/สลิปไม่บังคับ

| Endpoint | สิทธิ์ | ทำอะไร |
|---|---|---|
| `GET /sales/:id/payment-fixes` | pos.sell | `net` = ยอดสุทธิต่อช่องทาง (ชำระตอนขาย + `sale_revision.settle` + การแก้ที่ผ่านมา, `netByMethod`) · `rows` = ประวัติ (ใหม่ก่อน) |
| `POST /sales/:id/payment-fix` `{terminalId, from, to, amount, ref?, reason?}` | sale.edit | ย้ายยอด `amount` จากช่องทาง `from` ไป `to` (`checkFix`: บิล paid, ยอด ≤ ยอดสุทธิของ from, from ≠ to, to เปิดใช้, ไม่ใช่ลงบัญชีทั้งสองฝั่ง, `needsRef` ต้องมีเลขอ้างอิง) — เครื่องต้องสาขาเดียวกับบิล · ล็อกแถวบิล · audit `แก้ประเภทการชำระ` |

- migration `20261239000000_sale_payment_fix`: ตาราง `sale_payment_fix` append-only (`forbid_change`) + trigger `sale_payment_fix_paid_only` + CHECK amount > 0 / from ≠ to · `sale_payment` เดิมไม่แก้ (ยอดบิล/ใบเสร็จเดิมไม่เปลี่ยน)
- **กะ:** กะของบิลยังเปิด = ลงกะนั้น · ปิดแล้ว (หรือบิลไม่มีกะ) = กะที่เปิดอยู่ของเครื่องที่แก้ (ไม่มี = 400) → กะเดิมที่นับเงินแล้วไม่เปลี่ยน · `GET /shifts/:id` (`expected`) นับ from − / to + ที่ `shift_id` นี้ + `paymentFixes {count, amount, byMethod}` · บิลที่ยกเลิกภายหลังไม่นับ (เหมือนส่วนต่างแก้ไขบิล)
- unit test `src/payment-fix.spec.ts` · ทดสอบ API บน dev DB 11 ข้อ (สิทธิ์, กะปิด, ยอดเกิน, ลงบัญชี, เลขอ้างอิง, ย้ายเต็มยอด → กะปัจจุบัน เงินสดลด/โอนเพิ่ม, แก้กลับ)
- **ยอดหลังแก้ (2026-12-26):** `attachPaymentNet` ติด `paymentNet` (= `net`) + `paymentFixCount` ให้บิลที่เคยแก้ใน `GET /sales`, `GET /sales/:id`, `GET /tax-invoices/:id` (ทุกบิลในใบ) — บิลที่ไม่เคยแก้ไม่มีช่องนี้ (ใช้ `payments`) · หน้าเว็บ ใบเสร็จ/ใบกำกับเต็มรูป/หน้าบิล ใช้ `paymentNet` ถ้ามี · `GET /reports/sales?groupBy=method`: `total` = ยอดหลังแก้, `totalAtSale` = ตอนชำระ, `fix` = ส่วนต่าง (นับตามช่วงวันของบิล ไม่ใช่วันที่แก้ · บิลยกเลิกไม่นับ) — ช่องทางที่เกิดจากการแก้อย่างเดียว `bills` = บิลที่ย้ายเข้าสุทธิ > 0 · unit test `attachPaymentNet` ใน `src/payment-fix.spec.ts`
- ยังไม่ทำ: แก้ช่องทางของรับเพิ่ม/คืนจากแก้ไขบิลแยกรายการ (ตอนนี้รวมในยอดสุทธิต่อช่องทาง)

## ซ่อนปุ่มชำระเงิน (เพิ่ม 2026-12-26 — ผู้ใช้ขอ)

ค่าตั้ง `allow_payment` (bool, ค่าเริ่ม true) "แสดงปุ่มชำระเงิน" · ประเภทการขายที่ `docKind` = delivery (ขายส่ง) ทับเป็น false ให้ (`applySaleType`) · ค่าเฉพาะเครื่องทับได้ · `POST /sales/checkout` ที่ไม่ใช่ใบส่งสินค้าบนเครื่องที่ปิด = 400 (กันคีย์ผิด) · unit test ใน `src/sale-types.spec.ts`

## ใบส่งสินค้าขายส่ง (เพิ่ม 2026-12-23 — VAL-0025 R23-S1/S2)

ผู้ใช้ยืนยัน: บิลลูกค้าขายส่ง = ใบส่งสินค้า คีย์ที่หน้าขายเดิม ไม่รับเงิน ตั้งหนี้ → ตัดชำระที่หน้าลูกหนี้ · ตรวจวงเงินเหมือนขายเชื่อ · ตัดสต๊อกตอนบันทึก · VAT/ไม่ VAT ตั้งต่อลูกค้า (master-data `customer_credit.delivery_vat`) · A4 2 สำเนา

- migration `20261232000000_delivery_note` (enum `DocType` + `DELIVERY_NOTE`, `sale.doc_kind` pos|delivery, `sale.due_date`, `sale.buyer` jsonb, CHECK ใบส่งสินค้าต้องมีลูกค้า, `sale_guard` ล็อก 3 ช่องนี้หลังชำระ) + `20261232000001_delivery_note_seed` (ชุดเลขที่ `DO{BB}{MM}-{SEQ:5}` ทุกสาขา)
- `POST /sales/checkout {docKind: 'delivery', customerId, customerCode, buyer: {buyerName, buyerAddress, buyerTaxId?, buyerBranchNo?}, ...}`: ไม่สนใจ `payments` ที่ส่งมา — ระบบลงช่องทางชนิด credit ตัวแรกที่เปิดอยู่เต็มยอด (ไม่มี = 400) · ตรวจเครดิต (409 `CREDIT_BLOCKED` เหมือนขายเชื่อ) · มี VAT = `checkBuyer` + สาขาต้องมีชื่อนิติบุคคล/เลขผู้เสียภาษี (เป็นใบส่งสินค้า/ใบกำกับภาษี) · ไม่มี VAT = ชื่อผู้ซื้อ = ชื่อลูกค้า · เลขที่ชนิด `DELIVERY_NOTE` · `due_date` = วันที่ไทย + `creditDays` จากผลตรวจ · `buyer` = snapshot {code, name, address, taxId, branchNo} · `ar.invoice` channel `delivery`
- ใบส่งสินค้ามี VAT ออกใบกำกับเต็มรูปซ้ำไม่ได้ (400) และไม่อยู่ใน `GET /sales?noTaxInvoice=1` · `GET /sales?docKind=pos|delivery`
- ยกเลิก/รับคืน = เหมือนบิลขายเชื่อ · ไม่เข้าเงินสดในกะ · e2e หัวข้อ "dn:" (ข้ามเองถ้าไม่มี finance)

## ขายเชื่อหน้าร้าน (เพิ่ม 2026-12-21 — VAL-0021 R20-P3, `src/ar-link.ts`)

ผู้ใช้ยืนยัน: ขายเชื่อได้เฉพาะลูกค้าที่มีเครดิต แคชเชียร์ทุกคนทำได้ (สิทธิ์ `pos.sell`) — ตั้งหนี้ที่ลูกหนี้ (finance) source `pos`

- migration `20261231000000_pos_credit_kind` (enum `PaymentKind` + `credit`) และ `20261231000001_pos_credit_method` (ช่องทาง `CREDIT` "ลงบัญชี (ขายเชื่อ)" — ปิด/เปิดได้ที่หน้าตั้งค่า)
- `POST /sales/checkout` ที่มีช่องทางชนิด credit: ต้องมี `customerId` → ถาม finance `internal/credit-check` (ยอด = ส่วนที่ลงบัญชี) → ไม่ ok = **409** `{code: CREDIT_BLOCKED, message, credit}` · ผ่าน → ในธุรกรรมเดียวกับบิลเขียน outbox `ar.invoice` ไปที่ `SALES_AR_TARGET` (ค่าเริ่ม `finance`) `{source: pos, sourceRef: id บิล, docNo, billDate (เวลาไทย), amount, customerId, creditDays (จากผลตรวจ ณ ตอนขาย), seller, approvalId (once)}` · จ่ายผสมเงินสด + ลงบัญชีได้ · ลงบัญชีเกินยอดบิลไม่ได้ (ทอนได้เฉพาะเงินสด)
- `POST /sales/credit-check {customerId, amount}` · `POST /sales/credit-request {customerId, amount, note?, saleId?}` (pos.sell) → ส่งต่อ finance (คำขอ = กระดิ่งผู้อนุมัติ `ar.credit.approve`)
- ยกเลิกบิลขายเชื่อ: ถาม finance `internal/ar-credit-used` ก่อน — ลูกค้าชำระหนี้บิลนี้แล้ว = 400 · ผ่าน → `ar.invoice.void`
- รับคืนบิลขายเชื่อ: คืนแบบ `CREDIT` (ลดหนี้) ได้ไม่เกินยอดลงบัญชีที่ยังไม่คืน · คืนเงินจริงได้ไม่เกินที่ลูกค้าจ่ายจริง (หักทอน + ใบคืนก่อน) → `ar.credit` source `pos_return` (เครดิตของร้าน หักกับบิลที่หน้าลูกหนี้) · ยกเลิกใบคืน: เครดิตถูกหักแล้ว = 400, ไม่งั้น `ar.credit.void`
- outbox: `Events.emit(..., to?)` ส่งเฉพาะปลายทางที่ระบุ (ar.* → finance, sale.* → `SALES_EVENT_TARGETS`) · dispatcher เปิดเมื่อมี `SALES_EVENT_TARGETS` หรือ `finance=` ใน `PEER_URLS`
- กะ: ยอดลงบัญชีแยกเป็นช่องทาง `CREDIT` ไม่นับเงินสดในลิ้นชัก
- ไม่มี `finance=` ใน `PEER_URLS` = ขายเชื่อไม่ได้ (400) ส่วนอื่นขายได้ตามเดิม · e2e หัวข้อ "credit:" (ข้ามเองถ้าไม่มี finance — ต้องเปิด finance + `AR_E2E_RECORDER` มีสิทธิ์ตั้งเครดิตใน master)

## ล็อกราคาต่ำกว่าทุน + สต๊อกที่หน้าขาย (เพิ่ม 2026-12-25 — SRC-0120, `src/below-cost.ts`)

ผู้ใช้เลือก: ล็อกที่ "ต่ำกว่าทุน" · ผู้มีสิทธิ์ปลดล็อกได้

- `calc()` ใส่ `priceLocked` ต่อบรรทัด = ต่ำกว่าทุน **และ** คีย์ราคาเอง/ส่วนลดต่อหน่วย > 0 (ราคาตั้งที่ต่ำกว่าทุนอยู่แล้ว = เตือนอย่างเดียวเหมือนเดิม, ของแถมไม่ล็อก)
- `POST /sales/checkout` (รวมใบส่งสินค้า) และ `POST /sales/:id/edit`: มีบรรทัดล็อก → ต้องเป็นผู้มีสิทธิ์ `sale.below_cost` (บทบาทเริ่ม approver, store_manager) หรือส่ง `belowCostTicket` ที่ยังไม่หมดอายุของผู้มีสิทธิ์ (ตรวจว่าเจ้าของ ticket ยังมีสิทธิ์) ไม่งั้น 400 "รายการที่ N (ชื่อ): ราคาต่ำกว่าทุน — คีย์ไม่ได้ ต้องให้ผู้มีสิทธิ์ปลดล็อก" · แก้ไขบิล: บรรทัดที่สินค้า/ราคา/ส่วนลดเหมือนบรรทัดเดิมของบิลไม่ถูกล็อกซ้ำ · ผู้อนุมัติลง audit `belowCostBy`
- `POST /below-cost/unlock` (sale.below_cost) → `{ticket, by, expiresAt}` (HS256 ด้วย `CORE_JWT_SECRET`, purpose `below_cost`, 10 นาที) — หน้าเว็บเรียกด้วย token ของผู้ปลดล็อกที่ล็อกอินที่เครื่อง แล้วทิ้ง token
- `POST /stock {proIds ≤ 300}` (pos.sell) → `{stock: {proId: ขายได้ (หน่วยฐาน)}}` จาก inventory `internal/stock-summary` (ผ่าน `PromoClient.sellable`) — แสดงคงเหลือในหน้าคีย์บิล
- unit test `src/below-cost.spec.ts`

## ราคาครั้งก่อนของลูกค้า (เพิ่ม 2026-12-25 — VAL-0027 R26-S1 / Q-0404, `src/last-price.ts`)

ผู้ใช้เลือก: ค่าเริ่มตอนคีย์บิล = ราคาระดับ + **โชว์**ราคาครั้งก่อน · ยกราคาครั้งล่าสุดจาก MemberSoft มา

- `POST /sales/last-prices {customerId, productIds ≤ 300}` (pos.sell) → `{prices: {productId: {price, unitName, factor, at, source: pos|membersoft, docNo?}}}` — บิลชำระแล้วล่าสุดของลูกค้า (บรรทัดขายปกติ, ราคา − ส่วนลดต่อหน่วย) ก่อน → ไม่มี = `legacy_last_price` ผ่านรหัส MemberSoft (`legacyCode` ของลูกค้า/สินค้าจาก master-data `internal/customers` / `internal/products` — ถามไม่ได้ = ใช้แค่บิลในระบบใหม่) · ไม่ใช่ราคาพิเศษ ไม่กระทบ quote
- migration `20261235000000_legacy_last_price` (`ms_customer`, `ms_product` = รหัส MemberSoft, หน่วย/ตัวคูณ/ราคาต่อหน่วยขาย/วันที่) + `20261235000001_legacy_last_price_key` (index ตัด 0 หน้า) — จับคู่กับ `legacyCode` ของ master-data แบบตัด 0 หน้า (`msKey`; UAT พบลูกค้า 418 / สินค้า 66 รายต่างแค่ 0 หน้า)
- นำเข้า: master-data `import-membersoft` ออก `last-prices.csv` (จาก `price_sa`: PRICE ต่อหน่วยขาย, PRO_DATE ถ้ามี — ไฟล์ 24 ธ.ค. ว่างทุกแถว จึงไม่มีวันที่ของราคาที่ยกมา · ส่วนลด DISC1–4/DISC_PRICE ยังไม่ใช้) → `node dist/tools/import-last-prices.js --csv=… [--apply] [--replace]` (dry-run ค่าเริ่ม, env `SALES_DATABASE_URL` ?schema=sales, ทีละ 1,000 แถวใน transaction เดียว; ข้อมูลจริงทั้งชุด ~600k แถว ~25 วินาทีในเครื่อง dev)
- unit test `src/last-price.spec.ts`

## ประเภทการขาย + ประวัติซื้อ + รูปแบบบรรทัด (เพิ่ม 2026-12-26 — SRC-0121)

- **ประเภทการขาย** (`src/settings.ts`): ค่าตั้ง `sale_types` (ชนิด `saletypes` ตั้งที่สาขา — 1–20 รายการ `{code A–Z0–9_ ≤20, name ≤40, requireShift, docKind: pos|delivery, priceLevel, deliveryMethod}` ตรวจด้วย `checkSaleTypes`, ค่าเริ่ม `RETAIL` ขายหน้าร้าน มีกะ ใบเสร็จ / `WHOLESALE` ขายส่ง ไม่มีกะ ใบส่งสินค้า) + `sale_type` (รหัสประเภทของเครื่อง ค่าเริ่ม `RETAIL`) + `default_doc_kind` (pos|delivery) · `effectiveSettings`: ค่าในโค้ด ← สาขา ← **ค่าของประเภท** (`applySaleType`: require_shift, default_doc_kind, default_price_level ถ้าไม่ว่าง, default_delivery_method ถ้าไม่ว่าง) ← ค่าเฉพาะเครื่อง · คืน `sale_type_info` (null = รหัสไม่อยู่ในรายการ → ใช้ค่าสาขา) และ `default_delivery_method` (ไม่อยู่ใน `delivery_methods` = ตัวแรก) · ไม่มี migration (เก็บใน `pos_setting`) · เครื่องเดิมไม่ตั้ง = `RETAIL` = พฤติกรรมเดิม · ฝั่ง server ใช้ `require_shift` ตอนขาย/คืนเหมือนเดิม — เอกสารเริ่มต้นเป็นค่าให้หน้าเว็บเลือกปุ่ม (checkout ยังรับ `docKind` ทั้งสองแบบ)
- **ประวัติซื้อ** `POST /sales/customer-history {customerId, bills? ≤50 (20), days? ≤1095 (730)}` (pos.sell, `src/customer-history.ts`): `bills` = บิล paid/voided ล่าสุดของลูกค้า พร้อม `lines` (ราคา − ส่วนลดต่อหน่วย, ของแถม `free`) · `products` = ต่อสินค้า (บรรทัดขายปกติ บิล paid ในช่วงวัน) ครั้งล่าสุด (วันที่ เลขที่ หน่วย จำนวน ราคา) + `times` (จำนวนบิล) + `qtyBase` รวม ≤ 300 รายการ · ทุกคนที่ขายได้เห็นประวัติของลูกค้า (ไม่จำกัดผู้ขาย) · migration `20261236000000_sale_customer_index` (index `sale (customer_id, paid_at DESC)` — ใช้กับราคาครั้งก่อนด้วย) · unit test `src/customer-history.spec.ts`, `src/sale-types.spec.ts`
- **รูปแบบบรรทัดหน้าคีย์บิล ตั้งรายผู้ใช้**: `GET /keymap/line-layout` → `{layout, isDefault}` (ไม่ตั้ง = `product` 1 สินค้า 1 บรรทัด) · `PUT /keymap/line-layout {layout: product|unit}` (`user_pref` key `pos.line_layout`) — หน้าเว็บจัดแสดงเอง ข้อมูลบิลไม่เปลี่ยน
- `GET /sales?q=` ค้นรหัสลูกค้าได้ด้วย (`customer_code` ขึ้นต้นด้วย)

## ค่าเชียร์ (คอมมิชชั่นคนขาย) (เพิ่ม 2026-12-26 — VAL-0021 R20-P8, VAL-0022 R21-P1, VAL-0017 R15-M3, VAL-0028, VAL-0029)

ร้านยืนยัน: ตั้งต่อสินค้า × หน่วย × ช่วงวัน · ผู้ได้ = **คนเปิดบิล** (`sale.seller`) · จ่ายรายเดือน · รับคืน = หักคืน · ค่าเชียร์ผู้แทน/บริษัทแบ่งคนขาย/ร้านตาม % แยกคอลัมน์ · ยกอัตรา MemberSoft มาใช้ต่อ ไม่คิดย้อนหลัง

- migration `20261237000000_commission_rate` ตาราง `commission_rate` (สินค้า หน่วย ตัวคูณ บาทต่อหน่วยนั้น `kind` shop|rep + `supplier_id` + `seller_pct`, `start_date`/`end_date` รวมวันสุดท้าย, `source`/`source_ref` ของที่ยกมา) · trigger `commission_rate_guard`: ห้ามลบ · อัตราที่เริ่มแล้ว (start ≤ วันนี้ เวลาไทย) แก้ได้แค่ `end_date` (ย้อนได้ไม่เกินเมื่อวาน) / `note` → **ยอดเดือนที่ผ่านมาไม่เปลี่ยน**
- `src/commission.ts` (unit test `commission.spec.ts`): ต่อกลุ่ม (ร้าน / ผู้แทนแต่ละบริษัท — ได้พร้อมกัน) ใช้อัตราหน่วยที่ตัวคูณตรง ไม่มี = อัตราหน่วยเล็กสุด คิดตามสัดส่วนหน่วยฐาน · ผู้แทน: คนขาย = ยอด × `seller_pct` % ที่เหลือ = ร้าน · ชนกัน = สินค้า + ตัวคูณ + กลุ่มเดียวกัน ช่วงวันทับ (ตรวจในโค้ดใต้ advisory lock)
- `GET /commission-rates?q=&productId=&state=current|active|future|ended|all&kind=&source=membersoft|manual` (pos.sell) · `POST /commission-rates {productId, unitId, amount, kind?, supplierId?, supplierName?, sellerPct?, startDate? ≥ วันนี้, endDate?, note?}` · `PUT /commission-rates/:id` (commission.manage) — ชื่อ/รหัส/หน่วย/ตัวคูณ ดึงจาก master-data `internal/products` (ไม่เชื่อค่าที่หน้าเว็บส่ง) · audit `COMMISSION_RATE`
- `GET /commissions/report?month=YYYY-MM | from&to&seller&docKind=pos|delivery` → `sellers` (ร้าน, ผู้แทนส่วนคนขาย, ผู้แทนส่วนร้าน, หักคืน, สุทธิ), `products` (ต่อคน × สินค้า: จำนวนในหน่วยของอัตรา ขาย/คืน), `totals` · `GET /commissions/lines?…&seller=` รายบรรทัด (ขาย + ใบคืน) · **ไม่มีสิทธิ์ `commission.report` = เห็นของตัวเองเท่านั้น** (`ownOnly`) · ขาย = บิล paid ตามวันชำระ บรรทัดขายปกติ (ไม่นับของแถม) · คืน = ใบคืนที่ไม่ยกเลิก ตามวันออกใบคืน ด้วยอัตรา ณ วันขายเดิม · บิลยกเลิกไม่นับ (ยกเลิกหลังจ่ายแล้ว → ยอดเดือนนั้นลด) · บิลที่แก้ไข = ตามรายการล่าสุด
- สิทธิ์: `commission.manage`, `commission.report` (ค่าเริ่ม approver, store_manager)
- **ล็อกยอดเดือนที่จ่ายแล้ว** (2026-12-26, migration `20261238000000_commission_lock`): ตาราง `commission_lock` append-only (`forbid_change`) แถวล่าสุดของเดือน = สถานะ (`lock` เก็บ `snapshot` = sellers/products/totals ทั้งเดือน ทุกคน ทุกชนิดเอกสาร + `net`; `unlock` ต้องมีเหตุผลใน `note` — CHECK) · `GET /commissions/periods?year=` (commission.report) → 12 เดือน `{locked, canLock, by, at, note, net, history}` · `POST /commissions/periods/:month/lock {note?}` (commission.manage, เฉพาะเดือนที่จบแล้ว, advisory lock ต่อเดือน, ล็อกซ้ำ = 400) · `POST /commissions/periods/:month/unlock {reason}` · `GET /commissions/report?month=` ของเดือนที่ล็อก = ยอดจาก snapshot (กรอง `seller` / ของตัวเอง, ไม่สนใจ `docKind`) + `lock {by, at, note, net, liveNet, changed}` (liveNet = คิดใหม่ตอนนี้ไว้เทียบ) · `GET /commissions/lines` คิดจากบิลตอนนี้เสมอ + `locked` · audit `COMMISSION_LOCK`
- นำเข้า MemberSoft: master-data `import-membersoft` ออก `commissions.csv` → `node dist/tools/import-commissions.js --csv=… [--start=YYYY-MM-DD] [--max-pack=1000] [--apply]` (env `SALES_DATABASE_URL`, dry-run ค่าเริ่ม, รันซ้ำไม่ซ้ำ `ms:<รหัส>:sale|pack`, unit test `src/tools/import-commissions.spec.ts`): `COMM_RATE` = บาทต่อหน่วยขาย · `COMM_AMT` = บาทต่อลัง (VAL-0029) · มีทั้งสอง = ลังได้ `COMM_AMT + COMM_RATE × ลัง ÷ หน่วยขาย` · `COMM_AMT` เกินเพดาน / สินค้าไม่มีหน่วยลัง = ไม่ยกมา (ลงรายการให้ตั้งเอง) — ข้อมูลจริง 2026-12: ยกได้ 51 อัตรา (หน่วยขาย 50, ลัง 1), ข้าม 8
- ยังไม่ทำ: ยิงบัตรพนักงานต่อบรรทัด (R20-P5 — ตอนนี้ผู้ได้ = คนเปิดบิลทั้งบิล), ส่งยอดเข้าเงินเดือน HR
