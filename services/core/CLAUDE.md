# service: core

> เอกสารภาพรวมทั้งระบบ (multi-service architecture, กฎ prod DB แบบเต็ม) อยู่ที่ [`../../CLAUDE.md`](../../CLAUDE.md) — อ่านไฟล์นั้นด้วยถ้ายังไม่เคยอ่าน

`services/core` คือ **service แรกและตัวเดียวที่มีอยู่ตอนนี้** ในโปรเจกต์ sangthong-system-backend ถือเป็นจุดเริ่มต้นของระบบ (service อื่นในอนาคตจะแยกโฟลเดอร์เป็น `services/<ชื่อ>` เพิ่มเติม ไม่รวมกับ core)

## สารบัญ

- [⚠️ Production Database](#️-production-database)
- [Dev commands](#dev-commands)
- [โครงสร้างโมดูล](#โครงสร้างโมดูล)
- [เอกสารเฉพาะ feature](#เอกสารเฉพาะ-feature)
- [Prisma](#prisma)
- [ปัญหาที่เจอบ่อย](#ปัญหาที่เจอบ่อย)

---

## ⚠️ Production Database

Service นี้เชื่อมต่อกับ **production database จริง** ผ่าน `DATABASE_URL` (ดู `.env` — ไม่อยู่ใน git ตั้งแต่ 2026-12-10, แม่แบบที่ `.env.example`) — ก่อนรันอะไรที่มีผลต่อข้อมูลจริง (migrate, seed, create/update/delete, ยิง API ที่เปลี่ยนแปลงข้อมูล) **ต้องถามผู้ใช้และรอยืนยันก่อนทุกครั้ง** รายละเอียดเต็มดูที่ root [`CLAUDE.md`](../../CLAUDE.md#️-คำเตือน-เชื่อมต่อ-production-database)

## Dev commands

รันจากโฟลเดอร์นี้ (`services/core`):

```bash
npm install          # ติดตั้ง dependency
npm run generate      # prisma generate (อ่าน schema จาก ../../libs/prisma/schema.prisma)
npm run dev           # nest start --watch
npm run build         # nest build
npm run start:prod    # node dist/main
```

**Docker build/deploy ไม่ได้ทำจากโฟลเดอร์นี้** — ต้องรันจาก root ของ repo เท่านั้น (`services/core` ไม่มี Dockerfile ของตัวเอง) ดูรายละเอียดที่ root [`CLAUDE.md`](../../CLAUDE.md#docker-build--deploy)

## โครงสร้างโมดูล

Framework: NestJS 9 + Prisma 4. `src/` แบ่งเป็นโฟลเดอร์ตามโดเมนธุรกิจ (1 โฟลเดอร์ต่อ 1 entity/feature) แต่ละโมดูลมักมี 3 ไฟล์คู่กัน:

- `*.controller.ts` — route/endpoint (REST, prefix `/api/...`)
- `*.service.ts` — business logic
- `*.repo.ts` — เรียก Prisma โดยตรง (`this.prisma.<model>.findMany(...)` ฯลฯ)

กลุ่มโมดูลหลักๆ: `bill*` (bill, billCheck, billPack, billCheckImages, billPackImages, billLog, billLogAction, billSummary, billSummaryPriceDaily, billUnitDetail, billWithdraw, ...), `frame*` (frame, frameDetail, frameCarImages, frameBillImages — ระบบขึ้นโครง), `car*`/`carActivity*`, `driver*`, `customer*`, `auth`, `access`, `cronjob`, `TransportLog`, `TransportationLineCustomer`

## เอกสารเฉพาะ feature

โฟลเดอร์ [`docs/`](docs/README.md) จัดโครงสร้าง**ตรงกับ `src/` เป๊ะๆ** — โมดูล `src/<ชื่อ>` คู่กับ `docs/<ชื่อ>/README.md` ชื่อเดียวกัน หาเจอง่ายไม่ต้องเดา (สารบัญเต็มอยู่ที่ [`docs/README.md`](docs/README.md)) ตอนนี้ทำไว้แล้วสำหรับ:

- กลุ่ม `frame*`: [frame](docs/frame/README.md), [frameDetail](docs/frameDetail/README.md), [frameCarImages](docs/frameCarImages/README.md), [frameBillImages](docs/frameBillImages/README.md)
- กลุ่มสายขนส่ง: [TransportationLineCustomer](docs/TransportationLineCustomer/README.md)
- กลุ่มรูปภาพประกอบบิล: [billCheckImages](docs/billCheckImages/README.md), [billPackImages](docs/billPackImages/README.md)

โมดูลอื่นที่ยังไม่มีเอกสาร ให้อ่านจากโค้ดตรงๆ (`*.controller.ts` / `*.service.ts` / `*.repo.ts`) ไปก่อน แล้วสร้าง `docs/<ชื่อโมดูล>/README.md` เพิ่มทีหลังเมื่อได้ทำงานกับโมดูลนั้นจริงจัง (ตามกฎ "กฎการดูแลเอกสาร" ใน root [`CLAUDE.md`](../../CLAUDE.md))

## Prisma

- Schema กลางอยู่ที่ `../../libs/prisma/schema.prisma` (ใช้ร่วมกับ service อื่นในอนาคต) — แก้ schema ที่ไฟล์นี้ไฟล์เดียว
- อ้างอิงผ่าน `package.json` field `"prisma": { "schema": "../../libs/prisma/schema.prisma" }`
- โค้ดใน `src/` import `Prisma`/`PrismaClient` จาก `@prisma/client` ซึ่ง Node resolve มาจาก `services/core/node_modules/@prisma/client` (ของ core เอง) **ไม่ใช่** `libs/prisma/node_modules`

## ปัญหาที่เจอบ่อย

### connection DB ล้น เพราะ PrismaService หลาย instance (แก้ 2026-12-26)

โมดูลส่วนใหญ่ (~68) ใส่ `PrismaService` ใน `providers` ของตัวเอง → Nest สร้าง instance แยกต่อโมดูล แต่ละตัวมี connection pool ของตัวเอง (ค่าเริ่ม cpu×2+1) → UAT พบ core ค้าง idle 54 สาย จน `migrate deploy` ของ service อื่นต่อไม่ได้ ("remaining connection slots are reserved") · แก้ที่ `src/prisma/prisma.service.ts` ให้ constructor คืน instance เดียวกันเสมอ (pool เดียวทั้ง service) — **ห้ามลบ singleton นี้** และโมดูลใหม่ใส่ `PrismaService` ใน providers ได้ตามเดิม · `src/access/access.service.ts` ยังมี `new PrismaClient()` ของตัวเองอีก 1 pool

### `npm run dev` error TS2724 / TS2339 / TS2353 จำนวนมาก (Prisma Client ไม่ sync กับ schema)

**สาเหตุ:** `npm run generate` generate client ไปที่ `libs/prisma/node_modules/@prisma/client` เพราะ Prisma resolve `@prisma/client` โดยเริ่มค้นจากโฟลเดอร์ของ `schema.prisma` (คือ `libs/prisma` ที่มี `node_modules/@prisma/client` ของตัวเอง) แต่โค้ดใน `services/core/src` ใช้ `services/core/node_modules/@prisma/client` (คนละชุด) — พอแก้ schema แล้ว generate ใหม่ ชุดที่ core ใช้จริงจะค้างเป็นเวอร์ชันเก่า

**วิธีแก้ (ทำหลังแก้ `libs/prisma/schema.prisma` ทุกครั้ง):**

```bash
cd services/core
npm run generate
rsync -a --delete ../../libs/prisma/node_modules/.prisma/client/ node_modules/.prisma/client/
rsync -a --delete ../../libs/prisma/node_modules/@prisma/client/ node_modules/@prisma/client/
npm run dev
```

ถ้ายังเจอ error หลังทำตามนี้ ให้เช็คว่า field/model ที่ error พูดถึงมีอยู่จริงใน `libs/prisma/schema.prisma` หรือไม่ก่อน (`grep -n "model <ชื่อ>" ../../libs/prisma/schema.prisma`)

### ลบ record ของโมเดลที่มีตารางลูกไม่ได้ (`Foreign key constraint failed on the field: ..._fkey`)

**สาเหตุ:** หลาย relation ใน `libs/prisma/schema.prisma` ตั้ง `onDelete: NoAction` ไว้ตั้งใจ (เช่น `Frame` ↔ `FrameDetail`/`FrameCarImages`/`FrameBillImages`) เพื่อกันไม่ให้ลบ parent ทั้งที่ยังมีข้อมูลลูกอยู่แบบไม่ตั้งใจ — DB จะ throw `PrismaClientKnownRequestError` (code `P2003`) ทันทีถ้ามี child record ค้างอยู่ นี่คือพฤติกรรมที่ถูกต้องแล้ว **ไม่ใช่ bug**

**ก่อนเพิ่ม endpoint ลบให้โมเดลไหนก็ตาม ให้เช็คก่อนว่ามันมีตารางลูกอ้างอิงอยู่ไหม:**

```bash
grep -n "onDelete: NoAction" ../../libs/prisma/schema.prisma
```

**พฤติกรรมที่เลือกใช้ในโปรเจกต์นี้ (ตัดสินใจแล้ว 2026-09-05): Cascade ลบข้อมูลลูกให้อัตโนมัติ** — เคยลองแบบ "บล็อก + แจ้งเตือน" ไปก่อน แต่พบว่าใช้งานจริงไม่ได้ เพราะ flow การสร้างโครงจะสร้าง `FrameDetail` ผูกเข้ากับ `Frame` ทันทีทุกครั้งที่สร้างเสร็จเสมอ (รายละเอียด flow ฝั่งเรียกใช้อยู่ในเอกสารของ frontend repo แยกต่างหาก) แปลว่าโครงทุกอันที่สร้างผ่านการใช้งานปกติจะมีข้อมูลลูกอยู่เสมอ ทำให้ block+warn บล็อกการลบทุกกรณีไม่มีเว้น — จึงเปลี่ยนกลับมาเป็น cascade ตัวอย่างจริงดูที่ `src/frame/frame.repo.ts` method `deleteWithRelations` (ลบ `frameDetail` → `frameCarImages` → `frameBillImages` ก่อน แล้วค่อยลบ `frame` ทั้งหมดใน `$transaction` เดียว) เรียกจาก `frame.service.ts` → `remove()`

**ข้อยกเว้นสำคัญ (เพิ่ม 2026-09-05):** ก่อน cascade ลบ `remove()` จะเช็คก่อนว่าโครงนี้ถูก **"ยืนยัน" เข้าสายขนส่งไปแล้วหรือยัง** (มี `TransportationRouteDetail.frameId` ตรงกันหรือไม่) ถ้ายืนยันแล้ว **จะบล็อกการลบทันที** ไม่ cascade ให้ — เพราะ `TransportationRouteDetail` ไม่มี FK ผูกกับ `Frame` (DB ไม่บล็อกให้อัตโนมัติ) แต่ backend query `transportationRouteDetailListCheckDetailById` (`src/transportationRouteDetail/transportationRouteDetail.service.ts`) join `frame_detail` กับ `transportation_route_detail` ผ่าน `frame_id` ตรงๆ ใช้แสดงหน้าตรวจสอบฝั่ง frontend — ถ้า cascade ลบ `frame_detail` ของโครงที่ยืนยันแล้ว หน้านั้นจะพังเงียบๆ ไม่มี error เตือน รายละเอียดเต็มดูที่ [docs/frame](docs/frame/README.md#พฤติกรรมการลบ-สำคัญ)

⚠️ **ก่อนเปลี่ยนพฤติกรรมนี้อีก (ไม่ว่าทิศทางไหน) ต้องถามและยืนยันขอบเขตกับผู้ใช้ก่อนทุกครั้ง** — เคยสลับไปมาระหว่าง cascade กับ block+warn มาแล้วในโปรเจกต์นี้ เพราะเป็นการลบข้อมูลจริงถาวรบน production (ดูกฎ prod DB ด้านบน) — หมายเหตุ: cascade แบบนี้ลบแค่ DB row ของ `FrameCarImages`/`FrameBillImages` ไม่ได้ลบไฟล์รูปจริงบน disk ให้ (ไฟล์จะค้างอยู่) ถ้าต้องการให้ลบไฟล์ด้วยต้องทำเพิ่มแยกต่างหาก

## รายงานยอดขายรายเดือน (เพิ่ม 2026-11-12)

`GET /api/report/sales-monthly?from=YYYY-MM&to=YYYY-MM` (AuthGuard) — `src/report/salesMonthly/` อ่านอย่างเดียว: Σ `bill_detail.pro_num × product_unit.unit_num` ต่อสินค้าต่อเดือน + ยอดบาท, ไม่นับบิล `bill_status` ที่มีคำว่า cancel/ยกเลิก และบิลวันที่อนาคต — service purchasing ดึงไปเก็บใน `purchasing.sales_monthly` สำหรับหน้าถึงจุดสั่งซื้อ. ⚠️ ค่า `bill_status` ของบิลยกเลิกบน production ยังไม่ได้ตรวจ (ตรวจแบบอ่านอย่างเดียวก่อน deploy)

## รายการขาย/ยอดจัดกลุ่มสำหรับ Card Data (เพิ่ม 2026-12-14)

`src/report/salesMonthly/SalesLines.ts` (AuthGuard, อ่านอย่างเดียว) — `GET /api/report/sales-lines` (+ `POST …/query` body เดียวกัน เมื่อรายการสินค้ายาว) `cusMs`, `proId` (คั่นด้วย `,`), `from`/`to` (ค่าเริ่ม 90 วัน ยาวสุด 3 ปี), `limit` ≤ 1000, `offset` → บรรทัดบิล + ยอด; `GET|POST /api/report/sales-lines/group?by=customer|product|month|day` (1–2 มิติ) — ตัดบิลยกเลิก/วันอนาคตแบบเดียวกับ sales-monthly; ผู้เรียกหลักคือ master-data `/cards/*`

## ตัดสต๊อกกลางตามบิลส่งของ (เพิ่ม 2026-12-15)

`src/stockSync/stock-sync.service.ts` — หลังบิลเปลี่ยน ส่งสภาพบิลล่าสุดทั้งใบ (หน่วยฐาน = `bill_detail.pro_num × product_unit.unit_num` ของหน่วยที่ขาย, จับคู่ชื่อหน่วยแบบ trim; หาหน่วยไม่เจอ = ข้ามบรรทัด + log warn) ให้ service inventory เป็นเหตุการณ์ `order.synced` (`POST {INVENTORY_URL}/api/inventory/internal/events`, header `x-internal-key`) — จุดที่เรียก: `/bill/vender` ทุก action ยกเว้น `updateTotal`, `PATCH /bill/:id` ที่มี `billStatus`, สร้าง/แก้/ลบ `bill-detail`, `removeBill` · บิลสถานะมีคำว่า cancel/ยกเลิก หรือไม่มีบิลแล้ว = ส่งรายการว่าง (คืนทั้งหมด)

- **ปิดอยู่ถ้าไม่ตั้ง env** `INVENTORY_URL` (เช่น `http://127.0.0.1:4300`) + `INTERNAL_EVENT_KEY` (ค่าเดียวกับของ inventory) — production ยังไม่ได้ตั้ง
- รวมการเรียกต่อบิลภายใน 1.5 วินาที (ecommerce ยิง `add` ทีละบรรทัด) · ไม่สำเร็จลองใหม่ 6 ครั้ง (2,4,…,64 วินาที) แล้ว log error — ไม่มี outbox ใน core (เพื่อไม่ต้อง migrate ตาราง `public`) แต่ปลายทางคิดจากสภาพสุดท้าย การเปลี่ยนครั้งถัดไปของบิลเดียวกันจึงเก็บตกให้เอง
- ไม่ทำให้การเรียกเดิมช้าลงหรือล้ม (ไม่รอผล ไม่โยน error)
- ทดสอบบน UAT: `../tools/uat/probe-stock-sync.mjs` (repo เอกสาร all_feature)

## ข้อมูลให้ระบบรถ (fleet) อ่าน (เพิ่ม 2026-12-15)

`GET /api/report/fleet-feed?part=cars|activities|refuels|mileage|trips` (`src/report/fleet/FleetFeed.ts`, ต้อง login) — SQL อ่านอย่างเดียว ให้ service fleet ดึงทุก 5 นาที: รถ (`car`), รายการ/บันทึกบำรุงเดิม (`car_activity`, `car_activity_log`), เติมน้ำมันจากหน้าคนขับ (`driver_car_refuel`), เลขไมล์ออก/กลับของงานคนขับ (`driver.last_miles_start/end`) · `trips` รับ `from`/`to` (มี `trId`, `totalPrice` = `driver.total_price` หรือรวม `driver_detail.bill_price`, `lines` = สายจาก `transportation_route_detail` — hr ใช้คิดเบี้ยกลับเร็ว/ตารางขนส่ง) · ไม่แก้ข้อมูลใด ๆ — ฝั่ง fleet เขียนรถกลับผ่าน `POST/PATCH /api/car` เดิม (`status=false` = รถซ่อม/พักใช้ หน้าขึ้นรถเลือกไม่ได้)

## รับสินค้าจากข้อมูลหลัก (เพิ่ม 2026-12-16, VAL-0011)

`PUT /api/product-sync/:proId` + `GET` (สภาพปัจจุบันใน core — ตรวจผลการส่ง) (`src/productSync/ProductSync.ts`, AuthGuard + ต้องเป็น token ผู้ใช้ `svc-master` เท่านั้น) — master-data เป็นต้นฉบับสินค้า ส่งทั้งก้อนมาเขียนลง `product` (ชื่อ, `barcode`, `type_no` จากชื่อกลุ่มสินค้าเดิม — หา/สร้าง `product_type`), `product_unit` (จับชื่อหน่วยแบบ trim → `order_unit` เรียงตามตัวคูณ, `unit_num`; หน่วยใหม่ `unit_num_price = unit_num`, `unit_num_check = 1000` ตามข้อมูลส่วนใหญ่; หน่วยที่ master ไม่มี **ไม่ลบ** แค่รายงาน), `product_barcode` (เพิ่มที่ยังไม่มี; ลบเฉพาะ `removedBarcodes` ที่ master ปิดแล้ว — `unit_name` ในตารางนี้ข้อมูลเดิมเป็นตัวคูณ/"0" ไม่ใช่ชื่อหน่วย และหน้าตรวจบิลใช้แค่หา `pro_id`), `shelf` + `shelf_product` (จุดวางขาย) — ทั้งหมดใน transaction เดียว · ไม่แตะ `product_price` · field ที่ไม่ส่งมา = ไม่แตะ · `mustCreate` + มี proId แล้ว = 409 · `dryRun: true` = คำนวณ `changes` แล้ว rollback (ใช้ตรวจก่อนเปิดส่งจริง) · หน้าเมนูสินค้าเดิมในเว็บกลายเป็นดูอย่างเดียว

## รับลูกค้าจากข้อมูลหลัก (เพิ่ม 2026-12-18, VAL-0014)

`PUT /api/customer-sync/:cusId`, `GET /api/customer-sync/:cusId` (สภาพปัจจุบัน ไม่มีรหัสผ่าน), `GET /api/customer-sync/index` (cus_id ↔ cus_id_membersoft ทุกแถว — ใช้ผูก) — `src/customerSync/CustomerSync.ts`, AuthGuard + token `svc-master` เท่านั้น · master-data เป็นต้นฉบับลูกค้า ส่งมาเขียน `customer`: `cus_id_membersoft`, ชื่อ (`fullName` เทียบ "title first last" เดิม — ต่างจึงเขียน first_name และล้าง title/last), `store_name`, ที่อยู่, เบอร์, LINE, อีเมล, พิกัด, รูปใบอนุญาต/หน้าร้าน (ส่ง null = ไม่ลบรูปเดิม), `cus_type_no` (หาจาก `customers_type.name`), `cus_price_no` (หาจาก `customers_price.price_key`), `confirm`, `reference` · **ไม่แตะ `username` / `password` / `coin`** · field ที่ไม่ส่ง = ไม่แตะ · ไม่มีแถว + `createIfMissing` = สร้างด้วย cus_id ที่ส่งมา · `cus_id_membersoft` ซ้ำกับแถวอื่น = 409 · `dryRun: true` = คืน `changes` แล้ว rollback

