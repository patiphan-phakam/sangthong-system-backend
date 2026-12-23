# service: notify (แจ้งเตือนกลาง — เพิ่ม 2026-12-15, ปรับตาม VAL-0010 2026-12-16, ยังไม่ deploy production)

กระดิ่งบนแถบด้านบนของหน้าเว็บ: รวม "เรื่องที่ต้องทำ" จากทุก service → จำนวนที่ยังไม่อ่าน, อ่านแล้ว/ยังไม่อ่านต่อผู้ใช้, กดแล้วไปหน้าที่เกี่ยวข้อง — path `/api/notify/*`, port 4900, schema `notify`

## ทำงานยังไง (ดึง ไม่ใช่ webhook)

1. ทุก service ต้นทางมี `GET /api/<service>/internal/alerts` (header `x-internal-key` = `INTERNAL_EVENT_KEY`) คืนรายการ `{ key, kind, level, title, detail, link, permission, rev? }` ของเรื่องที่ **ยังค้างอยู่ตอนนี้** (คำนวณสดจากข้อมูลของตัวเอง ไม่เก็บตารางแจ้งเตือนเอง)
2. notify ดึงทุก service ใน `PEER_URLS` (ยกเว้น core) ทุก 60 วินาที (`NOTIFY_POLL_SECONDS`, ปิดด้วย `NOTIFY_POLL_DISABLED=true`) แล้วเทียบกับที่เก็บไว้ (`src/rules.ts` `plan`):
   - key ใหม่ = สร้าง · หายจากรายการ = จบ (`resolved_at`, ไม่แสดงแล้ว, ลบทิ้งหลัง 30 วัน)
   - `rev` เปลี่ยน หรือจบแล้วกลับมาใหม่ = **แจ้งใหม่** (ล้างการอ่านของทุกคน) — เช่น ระดับรถ ใกล้ถึง → เลยกำหนด, แจ้งเตือนราคามีรายการใหม่, CN รอตรวจ → รออนุมัติ
   - ข้อความเปลี่ยนเฉย ๆ = แก้ข้อความ ไม่เด้งใหม่
   - ดึง service ไหนไม่ได้ = ไม่แตะเรื่องของ service นั้น (ไม่ถือว่าจบ)
3. ผู้ใช้เห็นเฉพาะเรื่องที่มี `permission` ใน service ต้นทาง — notify ถาม `GET /api/<service>/me` ด้วย token ของผู้ใช้เอง (จำไว้ 1 นาที) จึงใช้สิทธิ์ชุดเดียวกับหน้าตั้งค่าสิทธิ์ของแต่ละระบบ
4. `link` ต้องขึ้นต้น `/page/` (กันลิงก์ออกนอกระบบ / `javascript:`)

5. ตั้งค่า (`app_setting.rules`, หน้า `/page/notifications/settings`, สิทธิ์ `notify.manage`): **ตัวเลข** (`src/catalog.ts` `PARAMS` — ส่งให้ service ต้นทางเป็น query ตอนดึง เช่น `finance.soonDays` → `?soonDays=7`) และ **รายเรื่อง** `<service>:<kind>` → `off` (ไม่แจ้งใคร) / `users` (ให้เห็นเพิ่มแม้ไม่มีสิทธิ์) / `exclude` (ไม่ให้เห็นแม้มีสิทธิ์)

ทำไมไม่ใช่ webhook: ให้ service ต้นทางไม่ต้องจำว่าส่งแล้วหรือยัง และเรื่องที่ทำเสร็จหายเองโดยไม่ต้องส่ง "ยกเลิก" · server ↔ server ดึงทุก 1 นาที

**หน้าเว็บห้ามยิง API วนทุกนาที (VAL-0010 N-07)**: แต่ละแท็บเปิด `GET /notifications/stream` (Server-Sent Events) เส้นเดียวค้างไว้ — notify ส่ง `event: count` `{unread,total,latest}` ตอนเปิดและเฉพาะเมื่อตัวเลขของคนนั้นเปลี่ยน (หลังดึงรอบที่มีเรื่องเปลี่ยน / อ่าน / ตั้งค่า) · `: ping` ทุก 25 วินาที · ตัดสายทุก 30 นาทีให้ต่อใหม่ด้วย token ล่าสุด · header `x-accel-buffering: no` + `cache-control: no-transform` กัน nginx/บีบอัดกักข้อมูล · รายการ (`GET /notifications`) โหลดเฉพาะตอนเปิดกระดิ่ง/อยู่หน้าแจ้งเตือน

## แหล่งแจ้งเตือนตอนนี้

| service | เรื่อง (kind) | สิทธิ์ที่เห็น | ตัวเลขที่ตั้งได้ |
|---|---|---|---|
| purchasing | PO รออนุมัติ (`po`) · ผู้แทนตอบกลับ PO (`po_replied`, rev = รอบ) · PO ค้างส่งเกินวันนัด (`po_late`) · รับสินค้ารออนุมัติ (`receipt`) · ใบรับรอตรวจ/รออนุมัติราคา (`receipt_review`) · ดีลผู้แทน (`deal`) · โปร (`promo`) · สต๊อกต่ำกว่าจุดสั่ง (`reorder`, รวมเป็นเรื่องเดียว, คิดใหม่ทุก 10 นาที) | `po.approve` · `po.agree` · `po.send` · `receipt.over_approve` · `receipt.check`/`receipt.price_decide` · `deal.submission` · `promo.approve` · `reorder.create_po` | `poLateDays` (1) |
| inventory | ยาหมดอายุแล้วยังขายได้ / จะหมดใน N วัน (`expiry`, รวม 2 เรื่อง) | `alert.expiry` | `expiryDays` (90) |
| returns | CN ลูกค้ารอตรวจ/รออนุมัติ (`credit`) · ของคืนจากลูกค้ารอตรวจ (`return_inspect`, ต่อใบ RT) · ส่งคืนบริษัทแล้วยังไม่ได้ CN (`supplier_no_cn`) | `credit.check`/`credit.approve` · `rt.inspect` · `sr.followup` | `noCnDays` (30) |
| master | ขายต่ำกว่าทุนหน้าร้าน (`pos_below_cost`, price alert refType POS) · แจ้งเตือนราคาอื่น (`price`, รวมต่อชนิด) · บัญชีธนาคารผู้ขาย (`supplier_bank`) | `price_alert.ack` · `supplier_bank.approve` | — |
| finance | เจ้าหนี้เลยกำหนด / ครบใน N วัน (`payable`, รวม 2 เรื่อง) | `payment.create` | `soonDays` (7) |
| finance | รับเงินลูกหนี้รอยืนยัน (`ar_receipt`, ลิงก์ `/page/ar/receipts`) | `ar.receipt.confirm` | — |
| finance | คืนเงินลูกค้ารออนุมัติ (`ar_refund`, ลิงก์ `/page/ar/adjustments`) | `ar.refund.approve` | — |
| finance | ขออนุมัติขายเชื่อ (`ar_credit`, ลิงก์ `/page/ar/credit-approvals`) | `ar.credit.approve` | — |
| fleet | เอกสาร รอบบำรุง ใบขับขี่ ซ่อมรออนุมัติ น้ำมันผิดปกติ (ยกเว้นระดับ info) | `fleet.view` / ซ่อม `repair.approve` | ตั้งในระบบรถ |
| hr | มือถือ/คำขอแก้เวลา/ใบลา รออนุมัติ (`hr_device`, `hr_correction`, `hr_leave`) · เงินเดือน (`hr_pay`, 2026-12-22): เปลี่ยนบัญชีรับเงิน / เบิก-กู้ รออนุมัติ, ครบเวลาอนุมัติเบี้ยขยันครั้งแรก, รอบคำนวณแล้วรออนุมัติ — ลิงก์ `/page/hr/pay-profiles`, `/page/hr/advances`, `/page/hr/payroll` | `hr.device.approve` · `hr.correction.approve` · `hr.leave.approve` · `hr.pay.approve` | — |
| partner | นัดผู้แทนใหม่ / ผู้แทนยกเลิก รอรับทราบ (`partner_appt`, ต่อผู้รับนัด) · นัดวันนี้ (`partner_appt_today`) — ลิงก์ `/page/partner/appointments` (เพิ่ม 2026-12-21) | `partner.appointment.view` | — |
| partner | สินค้าใหม่จากผู้แทนรอตรวจ (`partner_product`) — `/page/partner/product-proposals` · เอกสาร/สัญญาใหม่จากผู้แทน (`partner_doc`) — `/page/partner/documents` (เพิ่ม 2026-12-21 ช่วงที่ 3) | `partner.product.review` · `partner.view` | — |

เพิ่มแหล่งใหม่: เขียน `src/alerts.internal.ts` ใน service นั้น (ดูตัวอย่าง purchasing) + ใส่ชื่อ service ใน `PEER_URLS` ของ notify + เพิ่มบรรทัดใน `src/catalog.ts` (`KINDS`, และ `PARAMS` ถ้ามีตัวเลขให้ตั้ง)

## Endpoint

| Endpoint | ทำอะไร |
|---|---|
| `GET /notifications?filter=unread|read|all&limit` | รายการที่ผู้ใช้เห็น (ยังไม่อ่านก่อน → ระดับ → ใหม่ก่อน) + `unread`, `total`, สถานะการดึงแต่ละแหล่ง |
| `GET /notifications/count` | จำนวนยังไม่อ่าน/ทั้งหมด |
| `POST /notifications/:id/read`, `POST /notifications/:id/unread`, `POST /notifications/read-all` | อ่านแล้ว / ยังไม่อ่าน / อ่านทั้งหมด (ของตัวเอง) |
| `GET /notifications/stream` | สายสด SSE (ดูข้างบน) |
| `POST /notifications/refresh` | ดึงทุกแหล่งใหม่ทันที (ไม่ถี่กว่า 10 วินาที) |
| `GET /settings` · `PUT /settings` (`notify.manage`) | ตัวเลข + รายเรื่อง (`{params:{key:n}, kinds:{"svc:kind":{off,users,exclude}}}`) |

## Dev commands (จากโฟลเดอร์นี้)

```bash
ln -s ../finance/node_modules node_modules   # dependency ชุดเดียวกับ finance
npm run generate
npm test               # src/rules.spec.ts
npm run dev
npm run migrate:deploy # ใช้ migrate deploy เท่านั้น
```

## ฐานข้อมูล / Docker

- schema `notify`, user `notify_app` ([scripts/db/create-notify-user.sql](scripts/db/create-notify-user.sql)) · ตาราง `notification`, `notification_read` (+ `app_setting`, `audit_log` append-only)
- `docker build -f services/notify/Dockerfile -t sangthong-notify .` จาก root · image ไม่ migrate เอง (ไม่มีโฟลเดอร์ `prisma` ใน image — mount ตอน migrate) · ⚠️ production: ผู้ใช้ทำเอง
