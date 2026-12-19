# service: hr (HR ช่วงที่ 1 ลงเวลา + ช่วงที่ 2 ลา/ขาด/สาย/ใบเตือน + ช่วงที่ 4 ปฏิทินวันหยุด — เพิ่ม 2026-12-18/19, ยังไม่ deploy production)

พนักงาน + ลงเวลา — path `/api/hr/*`, port **5100** (5000 ชนกับ AirPlay ของ macOS), schema `hr` · แบบอยู่ที่ workspace `../docs/design/HR-DESIGN-v1.md` · ที่มา VAL-0013 (H-01–H-04, H-17, H-18), VAL-0015 (R15-H1–H5, H12)

## ข้อมูล

- **พนักงาน = ผู้ใช้เดิมใน core** ผูกด้วย `core_user_id` + `username` (ไม่มี FK ข้าม schema) — ดึงเข้าด้วย `POST /employees/import-core {apply?}` (ไม่ส่ง apply = ดูก่อน · มีแล้วข้าม ไม่ทับ) ซึ่งเรียก core `GET /api/user/options` ด้วย token `svc-hr` · เพิ่มทีละคน `POST /employees`
- ข้อมูลเพิ่ม (H-17): แผนก/ตำแหน่ง/หัวหน้า, ประเภทจ้าง (monthly/daily), วันเริ่มงาน, เลขประกันสังคม, ผู้ติดต่อฉุกเฉิน, ขนาดเสื้อ, ลาออก (วันสุดท้าย + เหตุผล → ปิดเครื่องอัตโนมัติ) — **ยังไม่ทำ** อัตราเงินเดือน/รูปเอกสาร (ช่วงเงินเดือน)
- `GET /employees` คนทั่วไปเห็นแค่ชื่อ/แผนก/ตำแหน่ง · ข้อมูลส่วนตัวเห็นเฉพาะ `hr.admin`
- เวลางาน `work_schedule` (ค่าเริ่ม "เวลางานร้าน" 07:40–17:00 จ.–ส. ผ่อนผัน 0) → ตั้งต่อตำแหน่ง ทับรายคนได้ (H-04) · จุดลงเวลา `work_site` (รัศมีค่าเริ่ม 50 ม.) จุดแรกที่สร้าง = ค่าเริ่มของทุกคน ทับรายคนได้ (H-02)
- ค่าตั้ง `app_setting.hr`: `photoRetentionDays` (30), `maxAccuracyM` (100), `defaultSiteId`, `defaultScheduleId` · ช่วงที่ 2: `hoursPerDay` (8), `lunch` ({12:00, 13:00}), `lateBucketMinutes` (5), `leaveApproval` ({steps: [{kind:'head'}], fallback: 'jack'})

## ลงเวลา (`POST /punch {kind, lat, lng, accuracy, deviceKey, photo}`)

ไม่ผ่านข้อไหน = 403 `{code}` + ลง `audit_log` entity `PUNCH_REJECTED` (ดูย้อนหลังว่าใครพยายามลงจากไหน):

1. `DEVICE` — มือถือต้องผูกและอนุมัติแล้ว (H-01: 1 คน 1 เครื่อง — unique index `device_one_active`) · เบราว์เซอร์สุ่ม `deviceKey` เก็บใน localStorage, server เก็บแค่ sha256 · ขอผูก `POST /devices/request` → อนุมัติ `POST /devices/:id/approve` (`hr.device.approve`, อนุมัติของตัวเองไม่ได้; อนุมัติเครื่องใหม่ = เครื่องเก่าถูก revoke)
2. `GEO` — ในรัศมีจุดลงเวลา และ GPS คลาดเคลื่อน ≤ `maxAccuracyM` · ไม่มีพิกัด = ไม่รับ (R15-H2) · ปิดเช็กรายคนได้ (`employee.geo_check=false`) ยกเว้นลงแทนที่ต้องอยู่ที่จุดเสมอ
3. `PHOTO` — data URL jpeg/png/webp ≤ 900KB ตรวจ magic bytes · เก็บไฟล์ที่ `HR_PHOTO_DIR/<วันที่>/<uuid>.jpg` (ไม่เก็บใน DB) · `PhotoStore` ลบโฟลเดอร์วันที่เก่ากว่าวันเก็บทุก 6 ชม. (R15-H3) — แถวลงเวลายังอยู่
4. `SEQUENCE` — เข้า → (เริ่มพัก → จบพัก)* → ออก → เข้าใหม่ได้ · พักไม่บังคับ (H-04) · ตรวจซ้ำใน advisory lock กันกดซ้ำพร้อมกัน

เวลา = เวลาเซิร์ฟเวอร์เสมอ · `work_date` = วันที่ตามเวลาไทย · **`time_punch` แก้/ลบไม่ได้ (trigger)**

- **ลงแทน** (H-03) `POST /punch/proxy {employeeId, ...}` สิทธิ์ `hr.punch.proxy` — ใช้มือถือ/พิกัดของคนกด + รูปของพนักงาน · `source=proxy`, `by` = คนกด
- **ขอแก้เวลา** `POST /corrections {date, kind, time, reason}` (ย้อนหลัง ≤ 62 วัน) → `approve` (`hr.correction.approve`, คนขอเองไม่ได้ — DB CHECK ด้วย) = เพิ่ม `time_punch source=correction` อ้าง `correction_id` · `reject` ต้องมีเหตุผล · คนขอยกเลิกเองได้ตอนยังรอ
- รูป `GET /punches/:id/photo` — เจ้าของ หรือ `hr.attendance.view` (คนอื่นดู = ลง audit `PHOTO_VIEW`)

## สรุปวัน (`src/rules.ts` `summarizeDay` — คำนวณสดทุกครั้ง ไม่เก็บตาราง)

สาย = เข้าแรก > เวลาเข้า + ผ่อนผัน (นาที) · ขาด = วันทำงานที่ไม่มีลงเข้าเมื่อพ้นวัน และไม่มีใบลาครอบทั้งวัน · ไม่ลงออกเมื่อพ้นวัน = `incomplete` · วันหยุดประจำสัปดาห์ (ไม่อยู่ใน `work_days`, ค่าเริ่มอาทิตย์ R15-H4) = `off` · รวมนาทีพัก/กลับก่อน · นับเฉพาะวันเริ่มงาน (ไม่ตั้ง = วันที่เพิ่มเข้าระบบ) ถึงวันสุดท้ายที่ทำงาน
**ใบลา**: อนุมัติแล้วครอบทั้งวัน = `leave` · รออนุมัติครอบทั้งวัน = `leave_pending` (ไม่ใช่ขาด) · ลาบางส่วน (ครึ่งเช้า/รายชั่วโมงตอนเช้า) = นับสายจากเวลาที่ลาจบ (จบในพักเที่ยง → นับจากจบพัก) · ลาครึ่งบ่าย = ออกตอนเริ่มพักไม่นับกลับก่อน · ใบรออนุมัติไม่ลดนาทีสาย
**วันหยุดบริษัท** (ช่วงที่ 4): ไม่ใช่วันทำงาน → สถานะ `holiday` ไม่สาย/ไม่ขาด (มาทำงาน = มา ไม่นับสาย/กลับก่อน)
**ยังไม่รวม**: กฎหักเบี้ยขยัน/โบนัสเป็นเงิน (H-08, H-16 — รอพี่แจ็คตอบ Q-0290–0294) — คำนวณเงินอยู่ช่วงเงินเดือน

- `GET /me/today?deviceKey=` · `GET /me/history?days=` · `GET /attendance/day?date=&departmentId=` · `GET /attendance?from&to&employeeId&departmentId` (≤ 93 วัน) · `GET /attendance/export.csv` (UTF-8 BOM, ลง audit EXPORT — มีคอลัมน์ลา)
- `GET /attendance/summary?from&to&departmentId` (H-08) สรุปต่อคน: วันทำงาน (ไม่รวมวันหยุดบริษัท)/วันหยุดบริษัท (+ มาทำ)/มา/สาย (ครั้ง, นาที, แยก "ไม่เกิน/เกิน `lateBucketMinutes`")/ขาด/ไม่ลงออก/วันลาตามประเภท (เฉพาะใบอนุมัติ ส่วนที่ตกในช่วง)/ใบลารออนุมัติ

## ช่วงที่ 2: ลา (`src/leave.controller.ts` — H-06, H-07, R15-H12)

- `leave_type` (ค่าเริ่ม 7 ประเภท แก้ได้): หน่วยที่ลาได้ `full|half|hour`, `daysPerYear` (null = ไม่จำกัด), `paidDaysPerYear` (ได้ค่าจ้างไม่เกินกี่วัน — ใช้ช่วงเงินเดือน, ลาเกินยังยื่นได้), `yearBasis` `calendar`/`anniversary` · ค่าเริ่มตามกฎหมายแรงงาน (VAL-0017 R15-H10 — migration `20261228000000_hr_leave_year_basis`, เปลี่ยนเฉพาะค่าที่ยังเป็นค่าตั้งต้น, ให้บัญชีทวน): ลาป่วยไม่จำกัด ได้ค่าจ้าง 30, ลากิจ 3 วัน, ลาคลอด 98 (ได้ค่าจ้าง 45), ลารับราชการทหาร (ได้ค่าจ้าง 60) · `requireYears` (พักร้อน 6 วัน เมื่อครบ 1 ปี), `advanceDays`/`backdateDays` (ขอเอง), `paid`, `deductBonus` (ใช้ช่วงโบนัส)
- ยอดวันลา `GET /leave-balance?employeeId=&year=` = สิทธิ์ (`leave_entitlement` รายคนที่ HR ตั้ง พร้อมเหตุผล — `PUT /leave-entitlements`, days=null = ล้าง ?? ค่าของประเภท) − ใช้ (อนุมัติ) − รอ · ปีหักสิทธิ์ต่อประเภท (`leaveYear` ใน rules.ts): `calendar` = ปีปฏิทินของวันเริ่มลา · `anniversary` = **รอบวันเริ่มงาน** (พักร้อน — VAL-0017 R15-H11; `year` = ปีที่รอบเริ่ม, ไม่มีวันเริ่มงาน = ปีปฏิทิน) — คืน `period {from, to, basis}` · `?year=` ปีนี้ = ดูรอบที่วันนี้อยู่, ปีอื่น = รอบที่ 31 ธ.ค. ของปีนั้นอยู่ · migration คำนวณ `year` ของใบลาพักร้อนเดิมใหม่ · ครบปี = วันเริ่มงาน + N ปี (ไม่ตั้งวันเริ่มงาน = ใช้ประเภทนั้นไม่ได้ จนกว่า HR ตั้งวันเริ่มงานหรือสิทธิ์รายคน)
- ยื่น `POST /leaves {leaveTypeId, unit, startDate, endDate?, halfPart?, startTime?, endTime?, reason, employeeId? (HR ลาแทน — hr.leave.manage, ย้อนได้ 62 วัน)}` · วันลา: เต็มวันนับเฉพาะวันทำงานตามเวลางาน · ครึ่งวัน 0.5 · รายชั่วโมง = ชม. ÷ `hoursPerDay` · ช่วงเวลาจริง (`start_at`/`end_at`): ครึ่งเช้า 00:00–เริ่มพักเที่ยง, ครึ่งบ่าย เริ่มพัก–24:00
- ขั้นอนุมัติ (ถ่ายจากค่าตั้งลงใบตอนยื่น `flow`): ขั้น `head` = หัวหน้ารายคน ?? หัวหน้าแผนก · `user` = คนที่ระบุ · ไม่มี/เป็นตัวเอง/ลาออก → `fallback` (พี่แจ็ค) → ถ้า fallback เป็นตัวเอง = null (ผู้มี `hr.leave.manage`) · `current_approver` เก็บบนใบ · อนุมัติได้ = ผู้อนุมัติของใบ หรือ `hr.leave.manage` · ขั้นถัดไปที่เป็นคนเดิมข้ามให้
- `GET /leaves?scope=mine|approve|all&status&from&to&employeeId` (approve: ใบรอที่ `current_approver` = ฉัน — manage เห็นทุกใบที่รอ) · `POST /leaves/:id/approve {note?}` · `reject {note}` · `cancel` (เจ้าของ/คนยื่น ยกเลิกใบที่รอได้ · ใบอนุมัติแล้ว = `hr.leave.manage` + เหตุผล)
- **ปฏิทินการลาบริษัท** `GET /leave-calendar?from&to&departmentId&pending=0|1` (≤ 62 วัน, ทุกคน `hr.leave`): ใบรอ + อนุมัติที่ทับช่วง พร้อม `dates` = วันทำงานจริงที่ลา (ไม่รวมวันหยุดประจำสัปดาห์/วันหยุดบริษัท) + `holidays` · ทุกคนเห็นชื่อ/ประเภท/วัน/สถานะ · **เหตุผล + ประวัติอนุมัติ** เห็นเฉพาะ `hr.leave.manage`/`hr.attendance.view`/เจ้าของ/ผู้อนุมัติของใบ/คนที่เคยตัดสินใบนั้น (คนอื่นได้ `reason: null, actions: []`)
- กฎใน DB: ใบซ้อนช่วงเวลา (รอ/อนุมัติ) ไม่ได้ — trigger `leave_no_overlap` + advisory lock ต่อพนักงาน · รายละเอียดใบลาแก้ไม่ได้ ลบไม่ได้ ใบที่ปิดแล้ว (ไม่อนุมัติ/ยกเลิก) แก้ไม่ได้ (`leave_request_guard`) · `leave_action` append-only + CHECK อนุมัติใบตัวเองไม่ได้

## ช่วงที่ 4: ปฏิทินวันหยุดบริษัท (`src/holiday.controller.ts` — H-14)

- `holiday` วันละแถว (unique date) ใช้กับทุกคน · วันหยุดประจำสัปดาห์อยู่ใน `work_schedule` (อาทิตย์ R15-H4)
- `GET /holidays?year=` (ทุกคน `hr.leave`) → `{count, legalMin: 13, items}` · `POST /holidays {from, to?, name, note?, reason?}` ครั้งละ ≤ 31 วัน วันที่มีแล้ว = ไม่รับทั้งชุด · `POST /holidays/copy {fromYear, toYear}` วัน/เดือนเดิม ข้ามที่มีแล้ว · `PATCH /holidays/:id {name, note}` · `DELETE /holidays/:id {reason?}` — สิทธิ์ `hr.holiday` ลง audit `HOLIDAY` ทุกครั้ง · **วันที่ผ่านไปแล้วต้องมีเหตุผล** (สรุปขาด/สายย้อนหลังเปลี่ยน)
- ผล: สรุปวัน/สรุปต่อคน/CSV, ลาเต็มวันไม่หักวันหยุด (`leaveSpan`, `leaveDaysWithin`), ลาครึ่งวัน/รายชั่วโมงในวันหยุดไม่ได้
- ใบลาที่ยื่นไว้ก่อนเพิ่ม/ลบวันหยุด: จำนวนวันในใบ**ไม่เปลี่ยน** (ใบลาแก้ไม่ได้) — API ส่ง `leaves` (ใบรอ/อนุมัติที่ทับ) กลับให้ HR ยกเลิกแล้วยื่นใหม่
- `legalMin` = 13 วัน/ปี (กฎหมายแรงงาน วันหยุดตามประเพณี รวมวันแรงงาน) แสดงเตือนเท่านั้น ไม่บังคับ — VAL-0013 หมายเหตุ: ให้บัญชี/ผู้รู้กฎหมายตรวจ

## ใบเตือน (H-18)

`warning_notice` ระดับ verbal/written/final · `POST /warnings` · `POST /warnings/:id/void {reason}` (สิทธิ์ `hr.warning`) · `GET /warnings?employeeId&year` · `GET /me/warnings` · แก้ไม่ได้ ยกเลิกได้ครั้งเดียวพร้อมเหตุผล ลบไม่ได้ (trigger `warning_guard`) — ใช้หักโบนัสช่วงที่ 3

## สิทธิ์ (`src/permissions.catalog.ts`)

`hr.punch` ทุกคน · `hr.punch.proxy` / `hr.device.approve` / `hr.correction.approve` / `hr.admin` = `hr_admin`, `approver` · `hr.attendance.view` = + `supervisor` · ช่วงที่ 2: `hr.leave` ทุกคน · `hr.leave.approve` (แค่รับแจ้งเตือน — อนุมัติจริงตามผู้อนุมัติของใบ) = `hr_admin`, `approver`, `supervisor` · `hr.leave.manage` / `hr.warning` = `hr_admin`, `approver` · ช่วงที่ 4: `hr.holiday` = `hr_admin`, `approver` — ตั้งคนผ่าน `HR_ROLES` แล้วแก้ได้ที่หน้าตั้งค่าสิทธิ์ (ผู้ดูแล HR assign ได้ เริ่มต้นพี่แจ็ค)

แจ้งเตือน (`src/alerts.internal.ts` → notify): มือถือรออนุมัติ (`hr_device`), คำขอแก้เวลารออนุมัติ (`hr_correction`), ใบลารออนุมัติ (`hr_leave` — นับทุกใบที่รอ ให้ทุกคนที่มี `hr.leave.approve`) — notify ต้องมี `hr=` ใน PEER_URLS (UAT ใส่แล้ว)

## Dev commands (จากโฟลเดอร์นี้)

```bash
ln -s ../finance/node_modules node_modules   # dependency ชุดเดียวกับ finance
npm run generate
npm test               # src/rules.spec.ts
npm run start          # หรือ preview "hr" ใน .claude/launch.json
CORE_JWT_SECRET=... node test/e2e-hr.mjs     # e2e ลงเวลา 44 ข้อ (ต้องมี hr_admin = dev_tester, approver = jack)
CORE_JWT_SECRET=... node test/e2e-leave.mjs  # e2e ลา/ใบเตือน/สรุป/ปฏิทินการลา 52 ข้อ (เปลี่ยนขั้นอนุมัติชั่วคราวแล้วคืนค่า)
CORE_JWT_SECRET=... node test/e2e-holiday.mjs # e2e วันหยุดบริษัท 24 ข้อ (สัปดาห์ราว 5 เดือนข้างหน้าที่ไม่มีวันหยุด + ปี 2098/2099/2001 — ลบวันหยุด e2e ตอนจบ)
npm run migrate:deploy # ใช้ migrate deploy เท่านั้น
```

DB dev ในเครื่อง: `tools/dev-db/setup-services.sh` (ส่วน `== hr`)

## ฐานข้อมูล / Docker

- schema `hr`, user `hr_app` ([scripts/db/create-hr-user.sql](scripts/db/create-hr-user.sql)) · ตาราง `department`, `position`, `work_schedule`, `work_site`, `employee`, `device`, `time_punch`, `time_correction`, `app_setting`, `audit_log` · ช่วงที่ 2 (migration `20261219090000_hr_leave`): `leave_type`, `leave_entitlement`, `leave_request`, `leave_action`, `warning_notice` · ช่วงที่ 4 (`20261219150000_hr_holiday`): `holiday`
- กฎใน DB: `time_punch`/`audit_log` append-only, CHECK kind/source/สถานะ/พิกัด, correction ต้องมี `correction_id`, ผู้ตัดสิน ≠ ผู้ขอ
- `docker build -f services/hr/Dockerfile -t sangthong-hr .` (จาก root) · image ไม่ migrate เอง · รูปอยู่ `/data/photos` ต้อง mount volume
- CI ตรวจอย่างเดียว (unit + e2e-hr + e2e-leave + e2e-holiday + trigger + docker build) — ไม่ deploy

## ยังไม่ทำ (ช่วงถัดไปตาม HR-DESIGN-v1)

โบนัส (3), เงินเดือน/ประกันสังคม/ภาษี/ไฟล์ TTB/เบี้ยขยันเป็นเงิน (5), OT รายวัน (`day_multiplier`), แนบไฟล์ใบลา/ใบเตือน, ขอยกเลิกใบอนุมัติแล้วโดยพนักงาน (ตอนนี้ให้ HR ยกเลิก), ยอดพักร้อนเหลือจ่ายเงิน (ตัดรอบไหน Q-0320)
