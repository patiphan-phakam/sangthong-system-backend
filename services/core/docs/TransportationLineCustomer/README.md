# Feature: TransportationLineCustomer

> ภาพรวมระบบดูที่ [`../../CLAUDE.md`](../../CLAUDE.md) — ไฟล์นี้คือรายละเอียดเฉพาะโมดูล `TransportationLineCustomer` (ตรงกับโฟลเดอร์ `src/TransportationLineCustomer`)

Path: `services/core/src/TransportationLineCustomer`

## คืออะไร

ผูก **ลูกค้า (`cusId`)** เข้ากับ **สายขนส่ง (`tptlId`)** — 1 สายมีลูกค้าได้หลายราย และใช้เป็นตัวกลางในการหา "บิลของลูกค้าในสายนี้" ตอนสร้างโครง (frame)

## Endpoints (`TransportationLineCustomer.controller.ts`)

Prefix: `/api/transportation-line-customer` — ⚠️ controller นี้**ไม่มี** `@UseGuards(AuthGuard)` (ต่างจากกลุ่ม frame)

| Method | Path | หมายเหตุ |
|---|---|---|
| POST | `/` | สร้างทีละ record |
| GET | `/` | list + pagination (`query`, `take`, `skip`) |
| GET | `/:tptlcId` | หา 1 record |
| GET | `/listbill/:tptlId` | **raw SQL** หาบิลของลูกค้าในสายขนส่ง ตามช่วงวันที่ + ประเภทการจัดส่ง (ดูหัวข้อด้านล่าง) |
| GET | `/listbillBybillId/:billId` | **raw SQL** ค้นบิลด้วย `bill_id LIKE '%...%'` |
| PATCH | `/:tptlcId` | แก้ไขทั่วไป |
| POST | `/set/:tptlId` | ตั้งรายชื่อลูกค้าของสายใหม่ทั้งชุด: `deleteMany` ของสายนั้นก่อน แล้ว `createMany` ใหม่ (⚠️ แก้ข้อมูลจริง) |
| DELETE | `/:tptlcId` | ลบ |

## `GET /listbill/:tptlId` — `findListBillByTptlId`

ใช้โดยหน้า "สร้างโครง" ฝั่ง frontend (ปุ่ม "ค้นหา")

**Query params:**

- `date[]` — `[วันที่เริ่ม, วันที่สิ้นสุด]` (ISO string) — backend แปลงด้วย `dayjs(...).startOf('day')` / `.endOf('day')` (อิง timezone ของ server — `Dockerfile` ตั้ง `TZ=Asia/Bangkok`)
- `deliveryType[]` (optional) — ถ้าส่งมาจะเพิ่ม `and b.delivery_status in (...)`
- `take`, `skip` (optional, เพิ่ม 2026-10-13) — pagination ฝั่ง server (ดูหัวข้อ "รูปแบบ response" ด้านล่าง) `take` ถูกบีบให้อยู่ใน 1–100, `skip` ≥ 0

**เงื่อนไขที่ใช้กรอง:**

```sql
b.cus_id in (select cus_id from transportation_line_customer tlc where tlc.tptl_id = :tptlId)
and (coalesce(b.bill_date, b.create_at) at time zone 'UTC' at time zone 'Asia/Bangkok')::date
    between :startDate and :endDate
[and b.delivery_status in (:deliveryType...)]
```

**คืนค่า:** `bill_id`, `store_name`, `create_at`, `bill_date` (เพิ่ม 2026-10-13, เป็น `null` ได้), `cus_id_membersoft`, `delivery_status`

**เรียงลำดับ:** `order by coalesce(b.bill_date, b.create_at), b.bill_id` (เพิ่ม 2026-10-13 — จำเป็นสำหรับ pagination ให้ลำดับคงที่; ก่อนหน้านี้ไม่มี ORDER BY)

### รูปแบบ response (เพิ่ม 2026-10-13)

| ส่ง `take` มาไหม | response |
|---|---|
| ส่ง | `{ data: [...], total: number }` — `data` คือหน้าที่ขอ (`limit take offset skip`), `total` มาจาก `select count(*)` ด้วยเงื่อนไขเดียวกัน |
| ไม่ส่ง | array ของบิลทั้งหมด (เหมือนเดิม) — frontend ใช้ตอนกด "ยืนยัน" สร้างโครง เพื่อผูกบิลครบทุกใบ ไม่ใช่แค่หน้าที่แสดง |

### วันที่ที่ใช้กรอง: `coalesce(bill_date, create_at)` (เปลี่ยน 2026-10-13)

- ตั้งแต่ commit แรกจนถึง 2026-10-13 กรองด้วย `b.create_at` (วันที่สร้างบิล) มาตลอด
- 2026-10-13 ผู้ใช้ต้องการให้ค้นหาตาม **วันที่บิล (`bill_date`)** — แต่ `bill_date` เป็น nullable และบิลส่วนใหญ่ไม่ได้ตั้งค่าไว้ (ตั้งแค่ใน vendor action `billVenderActionUpdateTotal` ของ `src/bill/Bill.service.ts`) ถ้าใช้ `bill_date` อย่างเดียว บิลส่วนใหญ่จะหายจากผลค้นหา
- จึงเลือก `coalesce(b.bill_date, b.create_at)`: มี `bill_date` ใช้ `bill_date`, ไม่มีใช้ `create_at`
- คืนทั้ง `create_at` และ `bill_date` ให้ frontend แสดงคู่กัน — ช่วงที่ค้นหาจะตรงกับ `bill_date` ถ้ามีค่า, ไม่งั้นตรงกับ `create_at`

## ⚠️ Known issue: SQL injection

`findListBillByTptlId` (`tptlId`, `deliveryType`) และ `findListBillByBillId` (`billId`) เอาค่าจาก request ต่อเข้า SQL string ตรงๆ ไม่ได้ใช้ parameter — ยังไม่ได้แก้ (ลักษณะเดียวกับ [frameDetail](../frameDetail/README.md))
