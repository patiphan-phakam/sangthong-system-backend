# service: master-data

เจ้าของข้อมูลหลักที่เดียว: สินค้า หน่วย บาร์โค้ด หมวด ข้อมูลยา ราคาขาย ราคาพิเศษลูกค้า ลูกค้า ผู้ขาย (ตัวตน) ภาษี — path `/api/master/*`, port 4600, schema `master`, user `master_app`

แบบเต็ม: [`../../../docs/design/MASTER-DATA-DESIGN-v1.md`](../../../docs/design/MASTER-DATA-DESIGN-v1.md) (repo เอกสาร all_feature)

## สถานะ (2026-12-09)

- [x] schema + migration 8 ตัว (ตัวที่ 8 = `product.sale_mode` การขาย: `normal` ขายปกติ / `freebie_only` ของแถมเท่านั้น / `not_for_sale` ไม่ขาย (ของรางวัล) — spec sales-promo 4B; ตัวที่ 7 = ระดับราคา `P7` "ราคา 7"; ตัวที่ 6 = `product_drug.indication/usage/caution` ข้อมูลบนฉลากยา; ตัวที่ 5 = ประเภทลูกค้า `POS_MEMBER` สมาชิกหน้าร้าน; ตัวที่ 4 = `audit_log.scope/scope_ref` + `product_unit.label`; ตัวที่ 3 = seed ประเภทยาตามกฎหมาย/รูปแบบยา/วิธีบริหารยา — ⚠️ ให้เภสัชกรทวนชื่อก่อนขึ้น production) (ลง dev DB ในเครื่องแล้ว — **ยังไม่ลง UAT/production**)
- [x] API ตามตารางด้านล่าง, unit test กฎ (`src/rules.spec.ts`), e2e กับ service ที่รันอยู่ (`test/e2e-master.mjs` 54 ข้อ — ใช้ผู้ใช้สมมติ `kla` = warehouse, `tum` = transport ใน `MASTER_ROLES`)
- [x] หน้าเว็บ (sangthong-system-frontend `app/page/master/*`): สินค้า/หน่วย/บาร์โค้ด/ราคา/ราคาพิเศษ/แจ้งเตือน + พิมพ์ป้าย `/print/labels`, ลูกค้า, ผู้ขาย (+บัญชีธนาคาร, สินค้าของผู้ขาย), ข้อมูลอ้างอิง + หมวดสินค้า, แท็บหมวดและแท็บข้อมูลยาในหน้าสินค้า, ประวัติการทำงาน (`/page/master/audit` + แท็บ "ประวัติ" ในสินค้า/ลูกค้า/ผู้ขาย), ปักหมุดลูกค้า (`/page/master/customer-pins`)
- [x] CI (`.github/workflows/ci-purchasing-inventory-finance.yml`): unit, migrate + e2e-master บน Postgres ชั่วคราว, trigger append-only, docker build — ตรวจอย่างเดียว ไม่ push image ไม่ deploy
- [x] นำเข้าครั้งแรกจาก core (2026-12-10): `src/tools/import-core.ts` (กฎแปลงที่ `src/tools/core-map.ts` + unit test `core-map.spec.ts`) — ดูหัวข้อ "นำเข้าจาก core" ด้านล่าง
- [x] ตรวจไฟล์ MemberSoft (.DBF) เทียบข้อมูลหลัก — รายงานอย่างเดียว (`src/tools/import-membersoft.ts`, 2026-12-16) ดูหัวข้อ "ไฟล์ข้อมูล MemberSoft" ด้านล่าง
- [x] นำเข้า .DBF จริง: สินค้า ลูกค้า ผู้ขาย (`--apply`, `src/tools/apply-membersoft.ts`, SRC-0090 — ลง UAT 2026-12-16)
- [x] ลูกค้าที่เดียว (VAL-0014/0015, 2026-12-18 — migration ตัวที่ 11): ecommerce สมัคร/ขอแก้ผ่าน `ext/customers/*`, แท็บรออนุมัติ, feed ลูกค้า, ส่งลูกค้ากลับ core (ปิดอยู่จนตั้ง `CUSTOMER_CORE_SYNC_ENABLED`) — ดูหัวข้อ "ลูกค้าที่เดียว" ด้านล่าง
- [x] สต๊อกตั้งต้น / ยอดค้าง AP/AR จาก .DBF (2026-12-25, VAL-0026): `stock-opening.csv` (มีคอลัมน์ `pro_id (core)`) → inventory `import-opening --csv` · `ar-open.csv` → finance `POST /ar/opening` · `ap-open.csv` → finance `POST /ap/opening` (หน้าเว็บ ยอดยกมาลูกหนี้/เจ้าหนี้)
- [ ] วงเงินลูกค้าจาก .DBF ("(ยกเลิก)" ไม่นำเข้า → ใช้ `--cancelled=skip`), ปลายทางรับ event (projection) ใน service อื่น

## Endpoint

อ่าน (GET) ได้ทุกคนที่ล็อกอิน; แก้ต้องมีสิทธิ์ตาม `src/permissions.catalog.ts` (แก้บทบาทได้จากหน้าตั้งค่าสิทธิ์ `/permissions`)

| Endpoint | สิทธิ์ | ทำอะไร |
|---|---|---|
| `GET /ref`, `GET/POST /ref/:kind`, `PATCH /ref/:kind/:id` | reference.manage | ข้อมูลอ้างอิง: uom, sales-channel, tax-code (อ่านอย่างเดียว), price-level, product-type, brand, manufacturer, category-type, customer-type, customer-group, dosage-form, route, drug-class, legal-class, active-ingredient — ไม่มีลบ ใช้ active=false |
| `GET /products?q=&type=&status=&saleMode=` | — | ค้นด้วยรหัสใหม่/รหัส Membersoft/pro_id core/บาร์โค้ด (ตรงตัว) + ชื่อไทย/อังกฤษ/สามัญ/ชื่อเรียกอื่น (สะกดผิดได้, pg_trgm) |
| `GET /products/:id` | — | สินค้าเต็ม + ราคาที่มีผลตอนนี้ + ผู้ขาย |
| `GET /products/:id/breakdown?qtyBase=` | — | แตกหน่วย "1 ลัง 23 โหล 11 แพ็ค 5 ขวด" |
| `POST /products` | product.manage | สร้างพร้อมหน่วย (`units: [{uom, contains, containsQty, น้ำหนัก, barcodes, channels}]`) — ออกรหัส 7 หลัก + บาร์โค้ดภายในให้หน่วยที่ไม่มี |
| `PATCH /products/:id` (ส่ง `version`) | product.manage | แก้ข้อมูลสินค้า (รวม `saleMode` — ของแถมเท่านั้นเข้าบิล POS ได้เฉพาะเป็นบรรทัดของแถม, ไม่ขาย = POS ปฏิเสธ) |
| `POST /products/:id/units`, `PATCH /units/:unitId`, `PUT /units/:unitId/channels` | product.manage (PATCH: หรือ unit_weight.manage = แก้ได้เฉพาะน้ำหนัก/ขนาด) | เพิ่ม/แก้หน่วย (แก้ตัวคูณได้เฉพาะหน่วยที่ยังไม่ locked — หน่วยที่ซ้อนอยู่คำนวณใหม่ให้), `label` = ชื่อเรียกเฉพาะสินค้า (ลัง/กล่องแต่ละยี่ห้อ) ใช้แทนชื่อหน่วยในการแตกหน่วย/หาราคา, ตั้งช่องทางขาย |
| `PUT /products/:id/aliases`, `PUT /products/:id/categories`, `POST /products/:id/categories/:cid/verify`, `PUT /products/:id/drug` | product.manage | ชื่อเรียกอื่น, หมวด (primary 1 ตัว/ประเภท), ยืนยันหมวดที่ต้องตรวจ (อาการ), ข้อมูลยา (+ สรรพคุณ/วิธีใช้/ข้อควรระวัง สำหรับฉลาก) |
| `GET /categories?type=`, `POST /categories`, `PATCH /categories/:id` | reference.manage | หมวดแบบ tree (ย้ายหมวดแม่ยังไม่รองรับ) |
| `GET /barcodes/:code` | — | ยิงแล้วได้สินค้า + ทุกหน่วย + หน่วยที่ยิง; รองรับแป้นไทยค้าง และ GS1 DataMatrix (คืน lot/วันหมดอายุ) |
| `POST /units/:unitId/barcodes` (`{code}` หรือว่าง = ออกบาร์โค้ดภายใน), `PATCH /barcodes/:id` | barcode.manage | เพิ่ม / ตั้งตัวหลัก / ปิด (ต้องมีเหตุผล) |
| `POST /barcodes/labels` | barcode.manage | ข้อมูลพิมพ์ป้าย (หน่วยไม่มีบาร์โค้ด → ออกให้ก่อน) |
| `GET /products/:id/prices`, `POST /prices` (หลายแถว), `POST /prices/:id/close`, `POST /prices/suggest` | price.manage | ราคาระดับ × หน่วย × ขั้นจำนวน × วันที่มีผล — เปลี่ยนราคา = ปิดแถวเดิม + เพิ่มแถวใหม่; ตั้งต่ำกว่าทุน → ตอบ `belowCost` + บันทึกแจ้งเตือน |
| `POST /prices/resolve` | — | หาราคาจุดเดียวของทุกช่องทาง (`priceLevel` = เลือกระดับราคาเอง เช่น หน้าร้านเลือก "ราคา 2" — ราคาพิเศษลูกค้ายังมาก่อน; `record: {refType, refId}` = เอกสารจริง → บันทึกแจ้งเตือน) |
| `GET /customers/:id/special-prices`, `GET /products/:id/special-prices`, `POST /customer-prices`, `POST /customer-prices/reset`, `GET /customer-prices/resets` | customer_price.manage (ค่าตั้งต้น owner = พี่แจ็ค) | ราคาพิเศษรายสินค้า (+เงื่อนไขหน่วย/จำนวน) ใช้จนกว่าจะ reset — reset รายลูกค้า/รายสินค้า/คู่/ทั้งหมด ต้องมีเหตุผล ไม่ลบประวัติ |
| `GET /price-alerts`, `POST /price-alerts/:id/ack` | price_alert.ack | แจ้งเตือนขายต่ำกว่าทุน / ราคาพิเศษแพงกว่าราคาปกติ |
| `GET/POST /customers`, `GET/PATCH /customers/:id`, `PUT /customers/:id/groups` | customer.manage | ลูกค้า (เลขภาษี+สาขาตรงผู้ขาย → ใช้ party เดียวกัน) |
| `PUT /customers/:id/credit` | customer_credit.manage | เครดิต: `paymentTerm`, `creditLimit`, `creditDays`, `billingCycle` (`per_bill` รายใบ / `monthly` วางบิลรายเดือน — ลูกหนี้ R16-A2), `billingDay` (1–31, null = สิ้นเดือน), `deliveryVat` (ใบส่งสินค้าขายส่งมี VAT ค่าเริ่ม true — ไม่ส่ง = คงค่าเดิม; VAL-0025 R23-S2, migration `20261232000000_customer_delivery_vat`), `onHold` — migration `20261219200000_customer_billing_cycle` |
| `POST/PATCH /(customers\|suppliers)/:id/addresses[/:addressId]`, `.../contacts[/:contactId]` | customer.manage / supplier.manage | ที่อยู่ (lat/lng + geoSource) และผู้ติดต่อ |
| `PUT /customers/:id/addresses/:addressId/location`, `GET /customer-pins?missing=&q=` | customer.manage หรือ customer_location.manage (ขนส่ง) | ปักหมุดอย่างเดียว (lat/lng/geoSource/pinNote) บันทึกคนปัก; รายการที่อยู่ลูกค้าที่ยังไม่มีพิกัด |
| `GET /audit?scope=&scopeRef=&entity=&actor=&q=&from=&to=`, `GET /audit/facets` | audit.view (ค่าเริ่มทุกบทบาท) | ประวัติการทำงาน — `scope/scopeRef` = เจ้าของเรื่อง (PRODUCT/CUSTOMER/SUPPLIER) ดูทุกอย่างของสินค้า/ลูกค้า/ผู้ขายรายเดียว; คืน `scopeName` (รหัส+ชื่อ) |
| `GET/POST /suppliers`, `GET/PATCH /suppliers/:id`, `PUT /suppliers/:id/products/:productId` | supplier.manage | ผู้ขาย + สินค้าของผู้ขาย (หน่วยซื้อ, MOQ, lead time, preferred) |
| `POST /suppliers/:id/bank-accounts`, `POST /bank-accounts/:id/approve` | supplier_bank.request / .approve | บัญชีธนาคาร: pending → อนุมัติโดยคนที่ไม่ใช่ผู้ขอ; API ทั่วไปปิดบังเลขบัญชี |
| `POST /internal/customers/member` `{name, phone, by, kind?, taxId?, branchNo?, contactName?, email?, lineId?, note?, address?}`, `POST /internal/customers` `{ids}` | x-internal-key | ให้ sales/POS: เพิ่มลูกค้า/สมัครสมาชิกหน้าร้าน (party บุคคลหรือนิติบุคคล + ผู้ติดต่อ (อีเมล/LINE) + ที่อยู่ (มีเลขภาษี = billing ไม่งั้น shipping) + หมายเหตุ — ช่องเพิ่มไม่บังคับ ตรวจด้วย `partyFields/addressFields/contactFields` เดียวกับหน้าลูกค้า; เลขภาษี+สาขาซ้ำกับลูกค้าเดิม = คืนลูกค้าเดิม, ซ้ำกับผู้ขาย = ใช้ party เดียวกัน, ประเภท `POS_MEMBER`, ระดับราคาจากช่องทาง POS — เบอร์ซ้ำ (เทียบตัวเลขล้วน, +66 → 0) = ไม่สร้าง คืน `created: false` + ลูกค้าเดิม, ล็อกตามเบอร์กันสมัครซ้อน), ลูกค้าแบบสรุป (ประเภท กลุ่มที่มีผล เบอร์ `legacyCode` — sales ใช้หาราคาครั้งก่อนจาก MemberSoft) |
| `POST /internal/customers/resolve` `{codes?, legacyCodes?, ids?, coreIds?, q?}` | x-internal-key | ให้ finance (ลูกหนี้): ลูกค้า + เครดิต (รวม billingCycle/billingDay/onHold) + `salesRepUser` + `coreCusId` + `typeCode`/`typeName` + `area {district, province, transportLineRef}` (ที่อยู่จัดส่งที่ใช้งานก่อน — รายงานลูกหนี้ค้างชำระ VAL-0025) · `coreIds` = cus_id ของ core (CN จากระบบคืน) · `q` ค้นชื่อ/รหัส ≤ 30 ราย · รหัสที่ไม่พบไม่อยู่ในผล |
| `POST /internal/customers/:id/hold` `{onHold, reason?, by}` | x-internal-key | ลูกหนี้พัก/ปลดพักร้าน (เช็คคืน = งดรับออเดอร์ — VAL-0017 R17-A1) → `customer_credit.on_hold/hold_reason` (ไม่มีแถว = สร้าง) + audit |
| `POST /internal/products`, `/internal/units/lock`, `/internal/prices/resolve`, `/internal/price-alerts`, `/internal/supplier-bank-accounts` | x-internal-key | ให้ service อื่น: สรุปสินค้า (มี brand + brandName, categoryIds + categories `[{id, name, type, typeName, primary}]` (รายงานขายตามหมวด), ingredients, legalClass, `drug` = ข้อมูลฉลาก/ประเภทยา/ความแรง หรือ null), ล็อกหน่วยที่ใช้ในเอกสาร, หาราคา, บันทึกแจ้งเตือนขายต่ำกว่าทุนด้วยราคาที่ขายจริง (sales/POS ใช้ตอนแก้ราคา/ให้ส่วนลด), เลขบัญชีเต็ม (เฉพาะที่อนุมัติ) |

ต้นทุนเฉลี่ยอ่านจาก inventory `POST /api/inventory/internal/avg-costs` (อ้างสินค้าด้วย `product.core_pro_id`) — inventory ไม่ตอบ = ไม่เตือน ไม่บล็อกการขาย

## Card Data (SRC-0074, 2026-12-14 — `src/cards.controller.ts`, สิทธิ์ `cards.view`)

รายงานไขว้ของข้อมูลหลัก (ลูกค้า × สินค้า × พนักงาน × บริษัทยา × ช่องทาง × เวลา) — **อ่านอย่างเดียว ไม่มีตาราง/migration ใหม่** รวมยอดขาย 2 แหล่ง:

| แหล่ง | ช่องทาง | อ่านจาก | จับคู่ |
|---|---|---|---|
| บิล core (`bill`/`bill_detail`, เปิดโดย ecommerce `/api/bill/vender` แทบทั้งหมด) | `ECOM` — ผู้ขาย "ไม่ระบุ" (บิลไม่บอกว่าใครขาย) | core `POST /api/report/sales-lines/query`, `/group` (token บริการเซ็นด้วย `jwtSecret`) | `cus_id_membersoft` = `customer.legacyCode`, `pro_id` = `product.coreProId` |
| บิลหน้าร้าน (sales) | `POS` — ผู้ขาย = username | sales `internal/sale-lines[/group]` (x-internal-key) | ตรง id ของ master |

ต้องมี `core=`, `sales=`, `purchasing=` ใน `PEER_URLS` (ไม่มี = ข้ามแหล่งนั้น + `warnings`) — purchasing ใช้หาบริษัทยาหลักของสินค้า (`/product-settings`, ส่ง token ผู้ใช้ต่อ, cache 10 นาที)

| Endpoint | ทำอะไร |
|---|---|
| `GET /cards/sales?customerId=&productId=&supplierId=&seller=&channel=ECOM\|POS&from=&to=&page=&pageSize=` | รายการขายทีละบรรทัด รวม 2 แหล่ง เรียงใหม่ก่อน (≤ 5,000 แถวต่อการดู) → `{total, amount, bySource, rows, warnings}`; ค่าเริ่ม 90 วันล่าสุด; กรองผู้ขาย = ไม่ดึงบิล core; หลาย id คั่นด้วย `,` |
| `GET /cards/sales/group?by=a[,b]&…` | จัดกลุ่ม 1–2 มิติ: customer, customerType, product, category (หมวดหลัก), productType, supplier, seller, channel, month, day → `{rows: [{[dim]: {key, code, label}, bills, qtyBase, amount, lastAt, ECOM, POS}], totals, warnings}` |
| `GET /cards/dims` | รายชื่อมิติสำหรับตารางไขว้ |
| `GET /cards/customers/:id/prices?q=&special=1&page=&pageSize=` | ราคาที่ลูกค้าได้ต่อหน่วยขาย (ตัวคิดราคาเดียวกับ POS, จำนวน 1) เทียบราคาตามระดับ |
| `GET /cards/staff`, `GET /cards/staff/:username/customers` | พนักงาน = ผู้ขายหน้าร้าน 365 วัน + เซลล์ประจำลูกค้า (`salesRepUser`) / ลูกค้าที่ดูแล |

ข้อจำกัด: บิล core ยังไม่มีช่องทาง/ผู้ขายจริง → ข้อเสนอให้ ecommerce ส่ง `channel` + `seller` มาใน payload บิล (ยังไม่ทำ ต้องตกลงกับผู้พัฒนา ecommerce)

## กฎที่ฐานข้อมูลบังคับเอง (migration แรก ท้ายไฟล์)

| กฎ | วิธี |
|---|---|
| หน่วยฐาน 1 ตัว/สินค้า, factor ฐาน = 1, หน่วยอื่นต้องมี contains_qty > 0 | partial unique + CHECK |
| หน่วยที่ `locked` (ใช้ในเอกสารแล้ว) ห้ามแก้ตัวคูณ/uom/ปลด lock | trigger `product_unit_lock_guard` |
| บาร์โค้ด active ห้ามซ้ำ, บาร์โค้ดหลัก 1 ตัว/หน่วย | partial unique |
| `product_price`, `customer_price` ห้ามลบ ห้ามแก้ราคา/min_qty/วันที่เริ่ม | trigger `price_close_only` |
| ราคาพิเศษที่ใช้อยู่ห้ามซ้ำ (ลูกค้า×สินค้า×หน่วยราคา×เงื่อนไข×min_qty) | partial unique |
| `audit_log`, `customer_price_reset` append-only | trigger `forbid_change` (migration 4 ปิด trigger ชั่วคราวเฉพาะตอนเติม `scope` ให้แถวเก่า) |
| พิกัด lat/lng ต้องมาคู่และอยู่ในช่วง | CHECK |

## Log (ใครทำอะไร)

ทุก endpoint ที่เขียนข้อมูลต้องเรียก `audit(tx, actor, entity, entityRef, action, detail, [scope, scopeRef])` ใน transaction เดียวกับข้อมูล — ของที่อยู่ใต้สินค้า (หน่วย บาร์โค้ด ราคา แจ้งเตือน) ส่ง `['PRODUCT', productId]`, ที่อยู่/ผู้ติดต่อ/ราคาพิเศษ → `['CUSTOMER'|'SUPPLIER', id]`; ไม่ส่ง = ตัวมันเอง · ห้ามใส่ข้อมูลลับเต็ม ๆ ใน detail (เลขบัญชีใช้ `mask`)

## กฎในโค้ด (`src/rules.ts` — มี unit test)

- **ตัวคูณ**: `computeFactors` — มีหน่วยฐาน 1 ตัว, ไม่วน, ไม่ต้องเป็นสายเดียว (ซอง = 4 เม็ด คู่กับ แผง/กล่อง ได้)
- **รหัสสินค้า**: เลข 7 หลัก เริ่ม 1000001 จาก `doc_sequence` (ล็อกแถว ไม่ข้าม ไม่ซ้ำ); ลูกค้า `C000001`, ผู้ขาย `S00001`
- **บาร์โค้ดภายใน**: `20` + รหัสสินค้า 7 หลัก + unit_seq 3 หลัก + check digit GS1 (`internal_barcode_prefix`, `auto_barcode_on_create`)
- **บาร์โค้ดที่กรอก**: ตัวเลข 8/12/13/14 หลักต้อง check digit ถูก; แป้นไทยค้างแปลงกลับ
- **หาราคา** (resolve คืนต้นทุนเฉลี่ยแม้หาราคาไม่ได้ — ใช้กับของแถม): ราคาพิเศษลูกค้าก่อนเสมอ (แม้ราคาปกติถูกกว่า) → ราคาระดับ (ขั้นจำนวนสูงสุดที่ถึง) → คูณจากหน่วยเล็กที่ใหญ่ที่สุดที่มีราคา (`price_fallback_compute`) ; เทียบทุนแบบก่อน VAT ต่อหน่วยฐาน
- ค้นชื่อด้วย pg_trgm ที่อยู่ schema public → ใช้ `public.similarity(…)` (search_path ของ Prisma = master)

## ปัญหาที่เจอบ่อย

### `prisma migrate diff` สร้าง DROP INDEX ของ index ที่ทำมือ

index ที่สร้างด้วย SQL เองใน migration (pg_trgm `product_*_trgm`, `audit_log_scope_idx/actor_idx/at_idx`) ไม่อยู่ใน `schema.prisma` → `migrate diff --from-schema-datasource` จะใส่ `DROP INDEX` ให้ทุกครั้ง — **ตรวจไฟล์ migration ที่ generate ทุกครั้ง ลบบรรทัด DROP INDEX ของพวกนี้ก่อน deploy** (เคยหลุดลง dev 2026-12-09 แล้วต้องสร้างคืน)

## นำเข้าจาก core (`src/tools/import-core.ts`)

`node dist/tools/import-core.js <products|customers|all> [--apply] [--only=รหัส,…] [--limit=n] [--tax=VAT7] [--product-type=GENERAL] [--customer-type=RETAIL] [--default-level=P1] [--report=ไฟล์.csv] [--schema=public] [--barcode-multi=skip|base] [--type-map=ไฟล์.json] [--legacy-group=LEGACY_GROUP|none]` — env `MASTER_DATABASE_URL` (เขียน) + `CORE_DATABASE_URL` (DB ของ core, อ่านใน transaction `READ ONLY` — เขียนไม่ได้แม้ user มีสิทธิ์) · อยู่ใน image แล้ว (`docker run --rm … sangthong-master-data:<tag> node dist/tools/import-core.js …`)

- **แหล่งสินค้า = ecommerce (ตัดสินใจ 2026-12-10)**: core `public.product_price` ว่างบน production (ราคาอยู่ใน MemberSoft → ecommerce ดึงมา — พี่แจ็คยืนยันว่าราคา ecommerce = MemberSoft) และหน่วยใน core ซ้ำ ไม่มีช่อง `is_enabled` → คัดลอกตาราง MySQL ของ ecommerce (`products`, `products_unit` เฉพาะ `is_enabled=1`, `products_price`, `product_barcode`, `products_type`) ไว้ schema `ecom` ด้วยชื่อตาราง/คอลัมน์แบบ core แล้วใช้ `--schema=ecom` (สคริปต์คัดลอกบน UAT: `/opt/uat-import/ecom-stage.sh`) · ลูกค้ายังอ่านจาก core `public`
- ค่าเริ่ม = dry-run: สรุปจำนวน, หน่วยชื่อใหม่, ระดับราคาที่ขาด, ประเภท core → master, **ตัวอย่างราคาต่อหน่วย 8 สินค้า (ให้คนรู้ราคาตรวจก่อน --apply)**, รายการผิด/เตือน
- รันซ้ำได้: สินค้าที่มี `core_pro_id` แล้ว / ลูกค้าที่มี `legacy_code` แล้ว = ข้าม (ไม่ทับที่แก้ใน master) · ผิดเป็นรายตัว = ข้ามตัวนั้น · 1 ตัว = 1 transaction + `audit_log` ผู้ทำ `import:core`
- **สินค้า**: `pro_id` → `core_pro_id` (+ `legacy_code` ถ้าไม่ใช่ uuid; ยาวเกิน 30 = ข้าม) · ชื่อไทย/อังกฤษ · `name_keyword` → ชื่อเรียกอื่น · ประเภท: ตาราง `CORE_PRODUCT_TYPE` ใน core-map (44 ประเภทของ ecommerce → DRUG/HERBAL/SUPPLEMENT/DEVICE/MEDICAL_SUPPLY/COSMETIC/HEALTHCARE/GENERAL) ทับได้ด้วย `--type-map` → ชื่อตรงกับ master → `--product-type` · ประเภทเดิมเก็บเป็นหมวด primary ในชุด `LEGACY_GROUP` "กลุ่มสินค้าเดิม" (สร้างให้ แก้/ย้ายทีหลังได้) · ไม่มีราคาเลย → `saleMode = freebie_only` + `extra.noPrice`, ประเภท "ของรางวัล" → `not_for_sale` (`saleModeOf` ใน core-map) · ภาษีขาย `--tax` (core ไม่มีข้อมูล) · `extra = {importedFrom, coreType, coreGroup}`
- **หน่วย**: `unit_num` = ตัวคูณ (ต้องมีหน่วยตัวคูณ 1 ตัวเดียว, ชื่อ/ตัวคูณห้ามซ้ำ) · ชื่อหน่วยจับคู่ `uom.name_th` (ตัดช่องว่าง) ไม่เจอ = สร้าง uom `IMPxxx` · หน่วยใหญ่บรรจุหน่วยเล็กกว่าตัวใหญ่สุดที่หารลงตัว
- **ราคา**: `product_price.order_price` n → ระดับ `Pn` · ราคาของหน่วย = `price ÷ unit_num_price` (สูตรเดียวกับ core `BillCheckDetail.service`; ยืนยันกับตัวอย่างจริง SRC-0048) — ราคาต่อหน่วยเล็กสุดไม่เท่ากันระหว่างหน่วย = เตือน (ยังนำเข้าตามสูตร) · ไม่มีตัวหาร = ไม่ใส่ราคาหน่วยนั้น (ใช้ `price_fallback_compute`)
- **บาร์โค้ด**: `product_barcode` ผูกหน่วยที่ชื่อตรง · ไม่ตรง/ไม่ระบุ (`product.barcode`, และ `product_barcode.unit_name` ของ ecommerce ที่เป็นตัวเลข "0"/"1"/"12" — พี่แจ็คบอกว่าไม่ใช่ตัวคูณ ความหมายยังไม่รู้) → สินค้าหน่วยเดียว = หน่วยนั้น, หลายหน่วย = `--barcode-multi` (ค่าเริ่ม `skip` ลงรายงานให้ผูกเอง; `base` = หน่วยเล็กสุด) · check digit ผิด / ซ้ำกับที่มี = ข้าม (source `membersoft`) · หน่วยที่ไม่มีบาร์โค้ด → ออกบาร์โค้ดภายในตาม `auto_barcode_on_create`
- **ลูกค้า**: เฉพาะที่มี `cus_id_membersoft` (→ `legacy_code`) · ชื่อร้าน = นิติบุคคล ไม่งั้นบุคคล · ระดับราคา `cus_price_no` → `customers_price.price_key` → `Pn` (ไม่มี = `--default-level`) · ประเภท: ตาราง `CORE_CUSTOMER_TYPE` ใน core-map (ลูกค้าร้านยา → PHARMACY, คลินิก → CLINIC, มินิมาร์ท/ร้านขายของชำ → GENERAL_STORE, ทั่วไป → RETAIL) แล้วจับชื่อตรงตัว ไม่เจอ = `--customer-type` · `cus_price_no` ที่ไม่อยู่ใน `customers_price` (ข้อมูลเก่าใน core): `LEGACY_PRICE_LEVEL` ขายปลีก → P4, ขายส่ง 1/2/3 → P1/P2/P3 (พี่แจ็ค 2026-12-10) · อื่น ๆ (เช่น "P100") → `--default-level` · ที่อยู่ + พิกัด (0,0/นอกช่วง = ไม่ใส่) · เบอร์/อีเมล/LINE → ผู้ติดต่อ (สมัครสมาชิก POS ด้วยเบอร์เดิม = ได้ลูกค้าเดิม)

## Dev commands (จากโฟลเดอร์นี้)

```bash
# ครั้งแรก/สร้างใหม่: ../../../tools/dev-db/setup-services.sh (สร้าง user + .env + migrate ทุก service รวม master-data)
ln -s ../membersoft-bridge/node_modules node_modules   # dependency ชุดเดียวกับ service อื่น (เครื่อง dev)
npm run generate       # prisma generate → generated/prisma
npm test               # jest — src/rules.spec.ts
npm run start          # หรือรันพร้อม service อื่น: tools/dev-db/run-services.sh (launch config "services" / "master-data")
npm run migrate:deploy # migrate deploy เท่านั้น
set -a && . ./.env && set +a && node test/e2e-master.mjs   # e2e กับ service ที่รันอยู่ (สร้างข้อมูลชื่อขึ้นต้น E2E ใน DB dev)
```

## Docker

`docker build -f services/master-data/Dockerfile -t sangthong-master-data .` — **รันจาก root ของ repo**; image ไม่รัน migrate เอง

⚠️ production/UAT: สร้าง user (`scripts/db/create-master-user.sql` — ติดตั้ง pg_trgm ด้วย) และ migrate ต้องให้ผู้ใช้อนุมัติและรันเองทุกครั้ง (กฎใน root CLAUDE.md)

## แจ้งเตือนกลาง (เพิ่ม 2026-12-15)

`GET /internal/alerts` (`src/alerts.internal.ts`, header `x-internal-key`) คืนเรื่องที่ยังค้างให้ service notify ดึงไปทำกระดิ่งบนแถบด้านบน — รายการเรื่อง/สิทธิ์/ลิงก์ของ service นี้ดูตารางใน [`../notify/CLAUDE.md`](../notify/CLAUDE.md)

## ต้นฉบับสินค้า → ส่งกลับ core + จุดวางขายหน้าร้าน (VAL-0011, เพิ่ม 2026-12-16)

ผู้ใช้ยืนยัน (VPACK-011 P-02 แบบ ข): **master-data เป็นต้นฉบับสินค้าตั้งแต่ 2026-12-16** — แก้สินค้าที่นี่ที่เดียว แล้วส่งไปทับตารางเดิมของ core (`product`, `product_unit`, `product_barcode`, `shelf`, `shelf_product`) ให้หน้าตรวจบิล/เบิก/ecommerce เดิมใช้ต่อ · เมนู "สินค้า (ระบบเดิม)" ในหน้าเว็บเป็นดูอย่างเดียว

- `src/core-sync.ts`: `Catalog.touch` (ทุกการแก้สินค้า/หน่วย/บาร์โค้ด/หมวด) + ย้ายจุดวาง → `core_sync.queued_at = now` · ตัวส่งทุก 5 วินาที **เปิดเมื่อ `CORE_SYNC_ENABLED=true`** และมี `core` ใน `PEER_URLS` → `PUT core /api/product-sync/:proId` (token ของ service เอง `svc-master`, ลงชื่อ `CORE_JWT_SECRET`) · ไม่สำเร็จลองใหม่ 2,4,…,300 วินาที (`tried_at`, `attempts`, `last_error`)
- สิ่งที่ส่ง (`corePayload`, มี unit test): ชื่อไทย/อังกฤษ, หน่วยที่ใช้งาน (ชื่อ = `label` หรือชื่อหน่วย, `unit_num` = ตัวคูณ — ต้องเป็นจำนวนเต็ม ชื่อห้ามซ้ำ), บาร์โค้ดที่ใช้งาน (core เพิ่มที่ยังไม่มี — ไม่แตะ `unit_name` เดิม) + `removedBarcodes` ที่ปิดในข้อมูลหลัก (core ลบเฉพาะพวกนี้ — บาร์โค้ดใน core ที่ master ไม่รู้จักไม่ลบ เพราะหน้าตรวจบิลสแกนหา `pro_id` จากตารางนี้), บาร์โค้ดหลักของหน่วยฐาน → `product.barcode`, หมวด "กลุ่มสินค้าเดิม" (LEGACY_GROUP) → `product.type_no` (VAL-0011 P-06), จุดวาง → `shelf`/`shelf_product`
- core ไม่ลบหน่วยที่ master ไม่มี (บิลเก่าอ้างชื่อหน่วย) และไม่แตะ `product_price` · สินค้าใหม่ที่ยังไม่มี `core_pro_id` → ใช้ `code` และสั่ง `mustCreate` (ถ้ามี pro_id นี้ใน core แล้ว = error ไม่ทับ — ผูกรหัสเดิมเองที่หน้าสินค้า)
- **ก่อนเปิดบน production**: (1) `import-core products` รอบใหม่ (นำเข้าสินค้าที่ขาด — `--active-months=12`: ไม่มีขาย 12 เดือนและไม่มีสต๊อก = inactive, VAL-0011 P-03) (2) `import-shelf --apply` (จุดวาง + บาร์โค้ดใน core ที่ master ยังไม่มี — `unit_name` ใน core ส่วนใหญ่เป็นตัวเลข = ตัวคูณของหน่วย, "0"/ว่าง = ไม่ระบุ → ผูกหน่วยเล็กสุด (ผู้ใช้ตัดสิน Q-0239)) (3) หน้า "ข้อมูลหลัก → จุดวางขายหน้าร้าน" กด "ลองดูตัวอย่าง" (`POST /core-sync/preview` → core `dryRun` rollback ไม่เขียน) ตรวจสิ่งที่จะเปลี่ยน (4) ตั้ง `CORE_SYNC_ENABLED=true` แล้ว "ส่งทุกตัวใหม่" (`POST /core-sync/retry {all:true}`)
- ⚠️ ecommerce ยังส่งสินค้า/หน่วย/บาร์โค้ดจาก MemberSoft เข้า core ทาง `/api/venders/*` — ถ้า MemberSoft เลิกแก้สินค้าแล้วแต่ ecommerce ยังส่งค่าเก่า จะทับค่าที่ master เขียน (ต้องคุยผู้พัฒนา ecommerce)
- จุดวางขายหน้าร้าน (`shelf_location`, เพิ่มเองได้ — SRC-0080): `GET /shelf-locations` (ทุกคน), `POST`/`PATCH /shelf-locations[/:id]`, `PUT /products/:id/shelf {shelfLocationId, shelfSlot}` (สิทธิ์ `shelf.manage`) · `code` = `shelf_id` ใน core, `sort_order` = `shelf.level` (ลำดับเดินหยิบ), `shelf_slot` = `shelf_product.level` · แสดงใน POS (`summarize().shelf`, รายการค้นหา) · คนละเรื่องกับจุดวางในคลัง (inventory location)
- บาร์โค้ดที่เดียว (VAL-0011 P-04): `GET /internal/barcodes/:code`, `POST /internal/barcodes {code, proId(รหัส core), unitName, by}`, `POST /internal/barcodes/deactivate {code, reason, by}` (x-internal-key) — inventory ใช้แทนตารางของตัวเองเมื่อตั้ง `master` ใน `PEER_URLS` ของ inventory
- `GET /core-sync` สถานะคิว/ข้อผิดพลาด · `POST /core-sync/retry` (`{all:true}` = ส่งทุกตัวใหม่) — สิทธิ์ `product.manage`
- `src/tools/import-shelf.ts` (`node dist/tools/import-shelf.js [--apply]`, env `MASTER_DATABASE_URL` + `CORE_DATABASE_URL` อ่านอย่างเดียว) — dry-run เป็นค่าเริ่มต้น

## ช่องให้ ecommerce ดึงสินค้า (`src/feed.controller.ts`, เพิ่ม 2026-12-16 — VAL-0011 P-01 / SRC-0084, SRC-0085)

แก้สินค้าที่ข้อมูลหลักที่เดียว แล้ว ecommerce มาดึงไปใช้ (ข้อมูลทั้งหมด ราคา หน่วย stock — รูปสินค้า ecommerce เก็บเอง ไม่ส่ง) · header `x-api-key` = `ECOMMERCE_FEED_KEY` (≥ 32 ตัว, ไม่ตั้ง = 404 ปิดช่อง) · ผ่าน nginx `/svc/master/feed/*`
- `GET /feed/products?since=ISO&limit≤500&after=<code>` — สินค้าเรียงตามรหัส ต่อหน้าด้วย `after = next` · `since` = เฉพาะที่เปลี่ยน (สินค้า/หน่วย/บาร์โค้ด/หมวด/จุดวาง หรือราคาตั้ง/เริ่มมีผล/หมดผล) — เก็บ `serverTime` ของรอบก่อนไว้ใช้ · รวม inactive/discontinued และ `deleted: true` · ต่อสินค้า: ทุก field ของ `summarize()` + `genericName`, `tradeName`, `description`, `legacyGroup`, `aliases`, `manufacturer`, หน่วย (ตัวคูณ บาร์โค้ด น้ำหนัก/ขนาด ช่องทาง), `prices` ที่มีผลตอนนี้ (หน่วย × ระดับ × ขั้นจำนวน, `priceIncludesVat`), `stock` (หน่วยฐาน จาก inventory `internal/stock-summary`)
- `GET /feed/stock[?proIds=…]` — คงเหลือ (หน่วยฐาน) ต่อรหัส core เท่านั้น ดึงถี่ได้ · `GET /feed/price-levels`
- **MemberSoft** (`src/feed-membersoft.ts`, SRC-0086 — อ่านได้ทั้ง JSON/CSV): FoxPro ส่ง header ไม่ได้ → `?key=` = `MEMBERSOFT_FEED_KEY` (≥ 32 ตัว ไม่ตั้ง = 404; key อยู่ใน URL → nginx access log เห็น เหมือน bridge) · `GET /feed/membersoft/products?key=&since=&fmt=csv|json` ทั้งหมดในครั้งเดียว (ไม่แบ่งหน้า) — เวลาเซิร์ฟเวอร์ใน header `X-Server-Time` + `GET /feed/membersoft/time` · CSV 1 แถว = สินค้า × หน่วย (หน่วยฐานก่อน) คอลัมน์ `CSV_COLS` + ราคาขั้นจำนวน 1 ต่อระดับ, `stock_base` = ขายได้หน่วยฐาน · ค่าตั้งใน `app_setting.membersoft_feed` (รูปแบบ, ตัวคั่น , | ; tab, หัวคอลัมน์, CRLF/LF, UTF-8/TIS-620, เฉพาะที่ใช้งาน, ระดับราคา) — หน้าเว็บ "ข้อมูลหลัก → ช่องส่งข้อมูลสินค้า" (`GET /feed-settings`, `PUT /feed-settings/membersoft`, `PUT /feed-settings/membersoft/preview`; สิทธิ์ `feed.manage`) · unit test `feed-membersoft.spec.ts`
- ยังไม่มี: ราคาพิเศษรายลูกค้า (ผู้ใช้: ไว้ทีหลัง)

## ไฟล์ข้อมูล MemberSoft (.DBF) → ข้อมูลตั้งต้น (เพิ่ม 2026-12-16 — SRC-0087, SRC-0089)

ผู้ใช้จะส่งโฟลเดอร์ `data/` ของ MemberSoft (FoxPro .DBF) ชุดใหม่ตอนขึ้นจริง (รูปแบบเดิม ข้อมูลล่าสุด) → เครื่องมือต้องรันซ้ำกับไฟล์ชุดใหม่ได้โดยไม่แก้โค้ด · ความหมายของแต่ละช่อง: workspace `requirement-knowledge/10-validation/ANALYSIS-0003-membersoft-data-2026-12-14.md`

- `src/tools/dbf.ts` — ตัวอ่าน .DBF (ไม่มีไลบรารีภายนอก, ภาษาไทย cp874, ข้ามแถวที่ลบ `*`, อ่านทีละก้อน) · ปีในหัวไฟล์ FoxPro เก็บ 2 หลัก (26 = 2026)
- `src/tools/membersoft-map.ts` — กฎแปลง (unit test `membersoft-map.spec.ts`): หน่วย `UNIT_TYPE` = หน่วยเล็ก, `UNIT_SA`×`QTY_P_SA` = หน่วยขาย (ราคา `PRICE_1..4,6,7` → P1–P4, P6, P7 อยู่ที่หน่วยนี้), `PACK_UNIT`×`PACK_QTY1` = ลัง · บาร์โค้ด `BARCODE/2/3` ผูกหน่วยด้วย `QTY_BAR1..3` (= กี่หน่วยเล็ก, 0 = หน่วยเล็ก) · ชื่อมี (ยกเลิก)/(เลิกผลิต) = inactive · รหัสตัวเลขจับคู่แบบตัด 0 หน้า (ecommerce ตัด) · ลูกค้า `TYPE` → ระดับราคา (ขายปลีก P4, ขายส่ง n Pn), `REGION` → ประเภท, วงเงิน 10,000,000 = ค่าตั้งต้นโปรแกรม (ไม่ตั้ง) · สต๊อก: ล็อต `mstkmove` ถ้าผลรวมตรงยอด `mstock` ไม่งั้นยอดคลังเป็นล็อตเดียว (ทุน `COST_PA` ต่อหน่วยเล็ก)
- `src/tools/import-membersoft.ts` — รายงาน (ค่าเริ่ม) และ `--apply` เขียนสินค้า/ลูกค้า/ผู้ขาย (สต๊อก/ยอดค้างลงที่ inventory/finance จากไฟล์ CSV ที่ออก — ดูสถานะด้านบน): `node dist/tools/import-membersoft.js --dir=<data> --out=<โฟลเดอร์> [--warehouse=1] [--stock=lots|total] [--as-of=] [--cutoff=] [--cancelled=inactive|skip] [--credit-default=10000000] [--no-db] [--apply] [--name-decisions=ไฟล์.csv] [--customer-type=RETAIL]` — env `MASTER_DATABASE_URL` (รายงานอ่านใน transaction READ ONLY) · ออก CSV (UTF-8 BOM): products, product-diffs, barcode-issues, price-issues, customers, suppliers, stock-opening, ap-open, ar-open, last-prices (ราคาครั้งก่อนต่อลูกค้าจาก `price_sa` → sales `import-last-prices`, 2026-12-25), commissions (ค่าเชียร์ `COMM_RATE` บาท/หน่วยขาย + `COMM_AMT` บาท/ลัง + หน่วยลัง → sales `import-commissions`, 2026-12-26) + summary.txt
- `--apply` (`src/tools/apply-membersoft.ts`, ผู้ใช้ตัดสิน SRC-0090 = **ใช้ค่า MemberSoft ทับ**): 1 รายการ = 1 transaction + `audit_log` ผู้ทำ `import:membersoft` + เข้าคิว `core_sync` (ส่งกลับ core) · รันซ้ำได้ (ตรงแล้ว = ไม่เปลี่ยน) · ข้าม/เตือนลง `apply-issues.csv`
  - สินค้าที่มีแล้ว (จับคู่ `legacy_code`/`core_pro_id` แบบตัด 0 หน้า): ชื่อ (ยกเว้นความเหมือน < `NAME_RISK` 60% หรือชื่อว่าง — ทับเมื่อร้านเลือก "เดียวกัน" ใน `--name-decisions`; "คนละสินค้า" ยังไม่แยกให้), ชื่ออังกฤษ, สถานะ, การขาย (ไม่มีราคาเลย = ของแถมเท่านั้น) · หน่วย: เพิ่มที่ขาด, ชื่อไม่ตรง → `label`, หน่วยที่ MemberSoft ไม่มี → inactive + ปิดบาร์โค้ดของหน่วยนั้น · บาร์โค้ด: เพิ่ม/ย้ายหน่วย (ผูกกับสินค้าอื่นอยู่ = ไม่ย้าย) · ราคา: ปิดแถวเดิม + เพิ่มใหม่ เฉพาะระดับที่ MemberSoft มีราคา > 0 ที่หน่วยราคา (ราคาหน่วย/ระดับอื่นไม่แตะ)
  - สินค้าใหม่: `legacy_code` = รหัส MemberSoft, `core_pro_id` = รหัสตัด 0 หน้า (แบบ ecommerce — core สร้างให้ตอน sync), ประเภทตาม `CORE_PRODUCT_TYPE`, หมวดกลุ่มสินค้าเดิมถ้ามีรหัสตรง, บาร์โค้ดภายในให้หน่วยที่ไม่มี
  - ลูกค้า: มีแล้ว → ระดับราคา (`TYPE`), ประเภท (`REGION`), ชื่อ, เลขภาษี · ใหม่ → party + ที่อยู่ + ผู้ติดต่อ (ระดับไม่รู้จัก = P4) · ผู้ขาย: สร้างเฉพาะที่ยังไม่มี (`Cancel` ข้าม) — ตาราง supplier ของ purchasing ไม่แตะ
- ⚠️ ไฟล์ .DBF และรายงานมีข้อมูลจริงของลูกค้า/คู่ค้า — ห้ามเอาเข้า repo · บน UAT เอาไปรันแล้วลบทิ้ง · ห้ามรันไฟล์ .exe ในชุดข้อมูล
- ใช้ตารางแค่ `mprod, MPROD_TY, mprod_grp, mvend, mcust, mstock, mstkmove, ap_d, ar_d` (ชื่อไฟล์ตัวเล็ก/ใหญ่ไม่สำคัญ)

## ลูกค้าที่เดียว — ecommerce ↔ ข้อมูลหลัก ↔ core (เพิ่ม 2026-12-18 — VAL-0014, VAL-0015)

แบบเต็ม: workspace `docs/design/CUSTOMER-SINGLE-SOURCE-v1.md` · ข้อมูลหลักเก็บลูกค้าทุกอย่าง, ตาราง `customer` ของ core กลายเป็นสำเนาที่ master-data เขียนให้ · โค้ด `src/customer-profile.ts` (กฎ — unit test `customer-profile.spec.ts`), `src/customers-ext.ts` (endpoint + ตัวส่ง)

ตาราง (migration `20261218100000_customer_single_source`): `customer.approval` (pending/approved/rejected, ค่าเริ่ม approved — ลูกค้าเดิมทั้งหมด), `customer.core_cus_id` (cus_id ใน core), `customer_account` (username, reference, coin สำเนาอ่านอย่างเดียว, **ไม่มีรหัสผ่าน**), `customer_document` (รูปใบอนุญาต/หน้าร้าน — เปลี่ยน = ปิดแถวเดิม), `customer_request` (คำขอ signup/update: payload, diff, duplicates, ผลตัดสิน — trigger ห้ามลบ/ห้ามแก้เนื้อคำขอ/ตัดสินครั้งเดียว, ไม่อนุมัติต้องมีเหตุผล, pending ได้ 1 ต่อชนิดต่อลูกค้า), `customer_core_sync` (คิว)

| Endpoint | สิทธิ์ | ทำอะไร |
|---|---|---|
| `POST /ext/customers/signup` | `x-api-key` = `ECOMMERCE_FEED_KEY` | สมัครใหม่ (ช่องแบบ core.customer + `username` บังคับ, `customerType` ชื่อแบบ ecommerce/รหัส) → ลูกค้าใหม่ทันที `approval=pending`, ระดับราคา `SIGNUP_PRICE_LEVEL` (ค่าเริ่ม P4), ออก `coreCusId` ให้เลย · username ซ้ำ = 409 · เบอร์/เลขภาษีตรงลูกค้าเดิม = ยังสร้าง แต่ติด `duplicates` ให้ admin ดู · `password` ที่ส่งมาไม่เก็บ |
| `POST /ext/customers/:coreCusId/update-request` | key เดียวกัน | ลูกค้าขอแก้ (เฉพาะช่องที่ส่ง) → คำขอ update, ยังไม่แตะข้อมูลหลัก · คำขอเก่าที่ยังรอ → `superseded` · ไม่มีอะไรต่าง = `no-change` |
| `POST /ext/customers/:coreCusId/coin` | key เดียวกัน | ยอดเหรียญล่าสุด (`{coin, at}` — at เก่ากว่าที่มีไม่ทับ) |
| `GET /feed/customers?since=&limit=&after=` | key เดียวกัน | ลูกค้าเรียงตามรหัส + approval, ระดับราคา, ประเภท, profile, ที่อยู่, ผู้ติดต่อ, username |
| `GET /customer-requests?status=`, `POST /customer-requests/:id/approve`, `POST …/reject {reason}` | `customer.approve` (ค่าเริ่ม owner, approver, customer_admin) | แท็บรออนุมัติ — signup: `{customerType?, priceLevel?, salesRepUser?}` · update: `{fields?}` อนุมัติบางช่อง · ไม่อนุมัติ signup = `approval=rejected` + inactive |
| `GET /customer-core-sync`, `POST …/preview {codes?, limit}`, `POST …/retry {all?}`, `POST …/link {apply?}` | `customer.manage` | สถานะคิว, ลองส่งแบบ dryRun, ส่งใหม่, ผูก `core_cus_id` ด้วย `cus_id_membersoft` = `legacy_code` (ตัด 0 หน้ารหัสตัวเลข) |

- **log ละเอียด (C-06)**: `PATCH /customers/:id` และการอนุมัติคำขอลง `audit_log.detail.changes = [{field, from, to}]` ทุกช่อง (`customerChanges` ใน parties.controller)
- **ส่ง core**: `emitCustomer` เข้าคิวทุกครั้งที่ลูกค้าเปลี่ยน · ตัวส่งทุก 5 วินาที เมื่อ `CUSTOMER_CORE_SYNC_ENABLED=true` และมี `core` ใน `PEER_URLS` → `PUT core /api/customer-sync/:cusId` (token `svc-master`, `createIfMissing`) · รูปที่ส่ง `customerCorePayload`: `cus_id_membersoft` = รหัส MemberSoft (ไม่มี = รหัสใหม่ C…), ชื่อ/ร้าน, ที่อยู่, เบอร์/LINE/อีเมล, พิกัด, รูป, ประเภท (ชื่อแบบ core), ระดับราคา (`priceKey` = เลขของ Pn), `confirm` (pending → `pending`, rejected → `no`, approved → `yes` เฉพาะลูกค้าที่มีบัญชี ecommerce — ลูกค้าเดิมสถานะ New ไม่แตะ) · **ไม่ส่ง username/password/coin**
- **ก่อนเปิดจริง** (แบบ §4.6): (1) `import-core customers` รอบใหม่ (ลูกค้าที่มีใน core แต่ยังไม่มีในข้อมูลหลัก) (2) หน้า ลูกค้ารออนุมัติ → "ตรวจการผูก" แล้วผูก (3) "ลองดูตัวอย่าง" ตรวจสิ่งที่จะเปลี่ยน (4) ตั้ง `CUSTOMER_CORE_SYNC_ENABLED=true` แล้ว "ส่งทุกรายใหม่" (5) ecommerce เลิกเขียน core `customer` ตรง (ไม่งั้นค่าจะถูกทับคืน) และรองรับ `confirm = pending` (ห้ามล็อกอิน) (6) หน้า Customers Management เดิมเป็นดูอย่างเดียว (ยังไม่ทำ)
- ยังไม่ทำ: รวมลูกค้าซ้ำ (ตอนนี้ admin ไม่อนุมัติตัวใหม่พร้อมเหตุผล), ย้ายสายส่ง (`transportation_line_customer`)

