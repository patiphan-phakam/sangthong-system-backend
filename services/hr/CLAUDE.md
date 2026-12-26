# service: hr (HR ช่วงที่ 1 ลงเวลา + ช่วงที่ 2 ลา/ขาด/สาย/ใบเตือน + ช่วงที่ 3 โบนัส + ช่วงที่ 4 ปฏิทินวันหยุด + ช่วงที่ 5 เงินเดือน + ช่วงที่ 6 ตารางขนส่ง/เบี้ยกลับเร็ว — เพิ่ม 2026-12-18/19/21/22/23, ยังไม่ deploy production)

พนักงาน + ลงเวลา — path `/api/hr/*`, port **5100** (5000 ชนกับ AirPlay ของ macOS), schema `hr` · แบบอยู่ที่ workspace `../docs/design/HR-DESIGN-v1.md` · ที่มา VAL-0013 (H-01–H-04, H-17, H-18), VAL-0015 (R15-H1–H5, H12)

## ข้อมูล

- **พนักงาน = ผู้ใช้เดิมใน core** ผูกด้วย `core_user_id` + `username` (ไม่มี FK ข้าม schema) — ดึงเข้าด้วย `POST /employees/import-core {apply?}` (ไม่ส่ง apply = ดูก่อน · มีแล้วข้าม ไม่ทับ) ซึ่งเรียก core `GET /api/user/options` ด้วย token `svc-hr` · เพิ่มทีละคน `POST /employees`
- ข้อมูลเพิ่ม (H-17): แผนก/ตำแหน่ง/หัวหน้า, ประเภทจ้าง (monthly/daily), วันเริ่มงาน, เลขประกันสังคม, ผู้ติดต่อฉุกเฉิน, ขนาดเสื้อ, ลาออก (วันสุดท้าย + เหตุผล → ปิดเครื่องอัตโนมัติ) — อัตราเงินเดือน/บัญชีรับเงินอยู่ `pay_profile` (ช่วงที่ 5) · **ยังไม่ทำ** รูปเอกสาร
- `GET /employees` คนทั่วไปเห็นแค่ชื่อ/แผนก/ตำแหน่ง · ข้อมูลส่วนตัวเห็นเฉพาะ `hr.admin`
- เวลางาน `work_schedule` (ค่าเริ่ม "เวลางานร้าน" 07:40–17:00 จ.–ส. ผ่อนผัน 0) → ตั้งต่อตำแหน่ง ทับรายคนได้ (H-04) · จุดลงเวลา `work_site` (รัศมีค่าเริ่ม 50 ม.) จุดแรกที่สร้าง = ค่าเริ่มของทุกคน ทับรายคนได้ (H-02)
- ค่าตั้ง `app_setting.hr`: `photoRetentionDays` (30), `maxAccuracyM` (100), `defaultSiteId`, `defaultScheduleId` · ช่วงที่ 2: `hoursPerDay` (8), `lunch` ({12:00, 13:00}), `lateBucketMinutes` (5), `leaveApproval` ({steps: [{kind:'head'}], fallback: 'jack'}) · `attendanceStart` (YYYY-MM-DD หรือ null — วันเริ่มใช้ลงเวลาจริง VAL-0022 R21-T2 = 1 ม.ค. 2570 บน production: ก่อนวันนี้ไม่นับขาด/สาย เพราะไม่มีข้อมูล; มีลงเวลาวันนั้นจริงยังแสดง · ค่าเริ่ม null)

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
เบี้ยขยันเป็นเงินดูช่วงที่ 5 · โบนัสดูช่วงที่ 3 ด้านล่าง

- `GET /me/today?deviceKey=` · `GET /me/history?days=` · `GET /attendance/day?date=&departmentId=` · `GET /attendance?from&to&employeeId&departmentId` (≤ 93 วัน) · `GET /attendance/export.csv` (UTF-8 BOM, ลง audit EXPORT — มีคอลัมน์ลา)
- `GET /attendance/summary?from&to&departmentId` (H-08) สรุปต่อคน: วันทำงาน (ไม่รวมวันหยุดบริษัท)/วันหยุดบริษัท (+ มาทำ)/มา/สาย (ครั้ง, นาที, แยก "ไม่เกิน/เกิน `lateBucketMinutes`")/ขาด/ไม่ลงออก/วันลาตามประเภท (เฉพาะใบอนุมัติ ส่วนที่ตกในช่วง)/ใบลารออนุมัติ

## ช่วงที่ 2: ลา (`src/leave.controller.ts` — H-06, H-07, R15-H12)

- `leave_type` (ค่าเริ่ม 7 ประเภท แก้ได้): หน่วยที่ลาได้ `full|half|hour`, `daysPerYear` (null = ไม่จำกัด), `paidDaysPerYear` (ได้ค่าจ้างไม่เกินกี่วัน — ใช้ช่วงเงินเดือน, ลาเกินยังยื่นได้), `yearBasis` `calendar`/`anniversary` · ค่าเริ่มตามกฎหมายแรงงาน (VAL-0017 R15-H10 — migration `20261228000000_hr_leave_year_basis`, เปลี่ยนเฉพาะค่าที่ยังเป็นค่าตั้งต้น, ให้บัญชีทวน): ลาป่วยไม่จำกัด ได้ค่าจ้าง 30, ลากิจ 3 วัน, ลาคลอด 98 (ได้ค่าจ้าง 45), ลารับราชการทหาร (ได้ค่าจ้าง 60) · `requireYears` (พักร้อน 6 วัน เมื่อครบ 1 ปี), `advanceDays`/`backdateDays` (ขอเอง), `paid`, `inPool` (นับในสิทธิ์ลารวม 6 วันต่อรอบโบนัส — VAL-0023), `deductBonus` (หักโบนัส เฉพาะประเภทที่ไม่อยู่ในสิทธิ์รวม)
- ยอดวันลา `GET /leave-balance?employeeId=&year=` = สิทธิ์ (`leave_entitlement` รายคนที่ HR ตั้ง พร้อมเหตุผล — `PUT /leave-entitlements`, days=null = ล้าง ?? ค่าของประเภท) − ใช้ (อนุมัติ) − รอ · ปีหักสิทธิ์ต่อประเภท (`leaveYear` ใน rules.ts): `calendar` = ปีปฏิทินของวันเริ่มลา · `anniversary` = **รอบวันเริ่มงาน** (พักร้อน — VAL-0017 R15-H11; `year` = ปีที่รอบเริ่ม, ไม่มีวันเริ่มงาน = ปีปฏิทิน) — คืน `period {from, to, basis}` · `?year=` ปีนี้ = ดูรอบที่วันนี้อยู่, ปีอื่น = รอบที่ 31 ธ.ค. ของปีนั้นอยู่ · migration คำนวณ `year` ของใบลาพักร้อนเดิมใหม่ · ครบปี = วันเริ่มงาน + N ปี (ไม่ตั้งวันเริ่มงาน = ใช้ประเภทนั้นไม่ได้ จนกว่า HR ตั้งวันเริ่มงานหรือสิทธิ์รายคน)
- ยื่น `POST /leaves {leaveTypeId, unit, startDate, endDate?, halfPart?, startTime?, endTime?, reason, employeeId? (HR ลาแทน — hr.leave.manage, ย้อนได้ 62 วัน)}` · วันลา: เต็มวันนับเฉพาะวันทำงานตามเวลางาน · ครึ่งวัน 0.5 · รายชั่วโมง = ชม. ÷ `hoursPerDay` · ช่วงเวลาจริง (`start_at`/`end_at`): ครึ่งเช้า 00:00–เริ่มพักเที่ยง, ครึ่งบ่าย เริ่มพัก–24:00
- ขั้นอนุมัติ (ถ่ายจากค่าตั้งลงใบตอนยื่น `flow`): ขั้น `head` = หัวหน้ารายคน ?? หัวหน้าแผนก · `user` = คนที่ระบุ · ไม่มี/เป็นตัวเอง/ลาออก → `fallback` (พี่แจ็ค) → ถ้า fallback เป็นตัวเอง = null (ผู้มี `hr.leave.manage`) · `current_approver` เก็บบนใบ · อนุมัติได้ = ผู้อนุมัติของใบ หรือ `hr.leave.manage` · ขั้นถัดไปที่เป็นคนเดิมข้ามให้
- `GET /leaves?scope=mine|approve|all&status&from&to&employeeId` (approve: ใบรอที่ `current_approver` = ฉัน — manage เห็นทุกใบที่รอ) · `POST /leaves/:id/approve {note?}` · `reject {note}` · `cancel` (เจ้าของ/คนยื่น ยกเลิกใบที่รอได้ · ใบอนุมัติแล้ว = `hr.leave.manage` + เหตุผล)
- **ปฏิทินการลาบริษัท** `GET /leave-calendar?from&to&departmentId&pending=0|1` (≤ 62 วัน, ทุกคน `hr.leave`): ใบรอ + อนุมัติที่ทับช่วง พร้อม `dates` = วันทำงานจริงที่ลา (ไม่รวมวันหยุดประจำสัปดาห์/วันหยุดบริษัท) + `holidays` · ทุกคนเห็นชื่อ/ประเภท/วัน/สถานะ · **เหตุผล + ประวัติอนุมัติ** เห็นเฉพาะ `hr.leave.manage`/`hr.attendance.view`/เจ้าของ/ผู้อนุมัติของใบ/คนที่เคยตัดสินใบนั้น (คนอื่นได้ `reason: null, actions: []`)
- กฎใน DB: ใบซ้อนช่วงเวลา (รอ/อนุมัติ) ไม่ได้ — trigger `leave_no_overlap` + advisory lock ต่อพนักงาน · รายละเอียดใบลาแก้ไม่ได้ ลบไม่ได้ ใบที่ปิดแล้ว (ไม่อนุมัติ/ยกเลิก) แก้ไม่ได้ (`leave_request_guard`) · `leave_action` append-only + CHECK อนุมัติใบตัวเองไม่ได้

## ช่วงที่ 3: โบนัสประจำปี (`src/bonus.controller.ts` + `src/bonus-rules.ts` — VAL-0013 H-15/H-16, VAL-0017 R15-H9, VAL-0018 R18-H3)

- `bonus_round` (migration `20261229000000_hr_bonus` + `pool_days`/`pool_require_years` ใน `20261230000000_hr_leave_pool`): ชื่อ, ช่วงนับ `period_from`–`period_to` (ตรุษจีนถึงตรุษจีน — HR ตั้งเองทุกปี, ≤ 400 วัน, รอบทับกันไม่ได้), `pay_date`, `daily_rate` (ค่าเริ่ม 360), `full_days` (30), `warning_days` (ใบเตือนหักใบละกี่วัน, 1), สถานะ `draft`/`locked` · `bonus_line` ผลรายคน (snapshot ชื่อ/แผนก, หัก, `adjust` + `adjust_reason`, `amount`, `detail` = วันที่หัก/ใบเตือน/ใบลารอ/พักร้อนคงเหลือ)
- กฎ (`computeBonus`): เต็ม = อัตรา × วัน · หัก 1 วันต่อ **วันที่** ขาด (`summarizeDay` = absent) · **ลา = สิทธิ์ลารวมต่อรอบ (VAL-0023, migration `20261230000000_hr_leave_pool`)**: ใบลา**อนุมัติ**ของประเภท `in_pool=true` (ค่าเริ่มทุกประเภท ตั้งรายประเภทได้) ใช้สิทธิ์ `bonus_round.pool_days` (6) ตามจริง (เต็มวัน 1/วันทำงาน, ครึ่งวัน 0.5, ชั่วโมง ÷ ชม./วัน) ไล่ตามวันที่ — วันที่ทำให้ยอดใช้เกินสิทธิ์ = หักเต็ม 1 วัน (ครึ่งวันก็หักเต็มวัน) · ยังไม่ครบ `pool_require_years` (1) ปี ณ วันลา = ไม่มีสิทธิ์ ลาวันไหนก็หัก · ประเภท `in_pool=false` = หักถ้า `deductBonus` · ผล `pool {days, used, over, left, eligible}` (`left` = วันที่จ่ายคืนเป็นเงินตอนตรุษจีน × `daily_rate` — VAL-0024) อยู่ใน `detail.pool` · วันเดียวกันหักครั้งเดียว, เต็มวันนับเฉพาะวันทำงาน · ใบเตือนที่ไม่ถูกยกเลิกในช่วง = หักใบละ `warning_days` · หักไม่เกินยอดเต็ม · **ต้องครบ 1 ปี ณ วันจ่าย** (วันเริ่มงาน + 1 ปี ≤ `pay_date`; ไม่ตั้งวันเริ่มงาน = ไม่ได้) · **ลาออกก่อนวันจ่าย = ไม่ได้** · สายไม่หัก · ยอดปรับ HR บวก/ลบ ได้ (ยอดไม่ติดลบ)
- `GET /bonus/rounds` (+ `defaults`, `suggestFrom` = วันหลังรอบล่าสุด) · `POST /bonus/rounds` · `PATCH /bonus/rounds/:id` (draft เท่านั้น; เปลี่ยนวันที่/อัตรา = ล้างผลคำนวณ + ยอดปรับ) · `DELETE` (draft) · `GET /bonus/rounds/:id` (lines + total + history) · `POST .../calculate` (คิดใหม่ทั้งรอบ เก็บผล — ยอดปรับคงไว้; วันที่ยังไม่ถึงไม่นับขาด) · `PATCH /bonus/lines/:id {adjust, reason}` (≠ 0 ต้องมีเหตุผล) · `POST .../lock` (ต้องคำนวณแล้ว + พ้นวันสิ้นสุดนับ) · `POST .../reopen {reason}` · `GET .../export.csv` (BOM, ลง audit EXPORT) — สิทธิ์ `hr.bonus` ทั้งหมด, ลง audit `BONUS_ROUND`/`BONUS_LINE`
- `GET /me/bonus` (ทุกคน `hr.leave`): รอบที่ล็อก = ยอดจริงของตัวเอง (5 รอบล่าสุด) · รอบ draft = ประมาณการคิดสด (ไม่รวมยอดปรับ ไม่บันทึก)
- DB: trigger `bonus_line_guard` (รอบล็อกแล้ว แถวเพิ่ม/แก้/ลบไม่ได้), `bonus_round_guard` (รอบล็อกแก้ข้อมูล/ลบไม่ได้ — เปิดเป็น draft ได้), CHECK ยอด ≥ 0 และปรับต้องมีเหตุผล
- ใช้ร่วม: `attendanceRows` (attendance.controller — สรุปรายวันหลายคน ไม่จำกัด 93 วัน), `leaveBalances` (leave.controller)
- ยอดโบนัส + คืนวันลาที่เหลือ (`pool.left` × `daily_rate` — VAL-0024 R22-H1: 360/วัน, ลาออกก่อนวันจ่ายไม่ได้) เข้ารอบเงินเดือนที่ `pay_date` ของรอบโบนัส (ล็อกแล้ว) ตกในช่วง — ดูช่วงที่ 5

## ช่วงที่ 4: ปฏิทินวันหยุดบริษัท (`src/holiday.controller.ts` — H-14)

- `holiday` วันละแถว (unique date) ใช้กับทุกคน · `pay_multiplier` มาทำงานวันนี้ได้กี่แรง (1–3 ทีละ 0.5 — VAL-0023: มี 2 แรงแค่วันแรงงาน, ไม่ส่งตอนเพิ่ม = 1 พ.ค. 2 แรง วันอื่น 1, คัดลอกปีไปด้วย; ใช้ช่วงเงินเดือน) · วันหยุดประจำสัปดาห์อยู่ใน `work_schedule` (อาทิตย์ R15-H4)
- `GET /holidays?year=` (ทุกคน `hr.leave`) → `{count, legalMin: 13, items}` · `POST /holidays {from, to?, name, note?, reason?, payMultiplier?}` ครั้งละ ≤ 31 วัน วันที่มีแล้ว = ไม่รับทั้งชุด · `POST /holidays/copy {fromYear, toYear}` วัน/เดือนเดิม ข้ามที่มีแล้ว · `PATCH /holidays/:id {name, note, payMultiplier?}` · `DELETE /holidays/:id {reason?}` — สิทธิ์ `hr.holiday` ลง audit `HOLIDAY` ทุกครั้ง · **วันที่ผ่านไปแล้วต้องมีเหตุผล** (สรุปขาด/สายย้อนหลังเปลี่ยน)
- ผล: สรุปวัน/สรุปต่อคน/CSV, ลาเต็มวันไม่หักวันหยุด (`leaveSpan`, `leaveDaysWithin`), ลาครึ่งวัน/รายชั่วโมงในวันหยุดไม่ได้
- ใบลาที่ยื่นไว้ก่อนเพิ่ม/ลบวันหยุด: จำนวนวันในใบ**ไม่เปลี่ยน** (ใบลาแก้ไม่ได้) — API ส่ง `leaves` (ใบรอ/อนุมัติที่ทับ) กลับให้ HR ยกเลิกแล้วยื่นใหม่
- `legalMin` = 13 วัน/ปี (กฎหมายแรงงาน วันหยุดตามประเพณี รวมวันแรงงาน) แสดงเตือนเท่านั้น ไม่บังคับ — VAL-0013 หมายเหตุ: ให้บัญชี/ผู้รู้กฎหมายตรวจ

## ช่วงที่ 5: เงินเดือน (`src/payroll.controller.ts` + `src/payroll-rules.ts` — VAL-0013 H-08/H-12, VAL-0023, VAL-0024)

migration `20261231000000_hr_payroll` · ตาราง `pay_profile` (ต่อพนักงาน: `salary` รายเดือน / `daily_wage` รายวัน, `pay_method` transfer|cash, บัญชี, `sso_enrolled`, `diligence_approved_on/by`, `diligence_snooze`), `pay_bank_change`, `pay_advance`, `pay_round`, `pay_line`, `pay_manual_item`

- **รอบ** (`payPeriod`): รอบ 1 = 1–15 จ่ายวันที่ 15 · รอบ 2 = 16–สิ้นเดือน จ่ายสิ้นเดือน · วันจ่ายตรงอาทิตย์/วันหยุดบริษัท → วันทำงานก่อนหน้า (แก้ได้ตอน draft) · ชื่อ `เงินเดือน ก.พ. 2570 รอบ 1` · สถานะ `draft → approved → paid` (เปิดกลับ approved → draft ต้องมีเหตุผล · paid แก้/ลบไม่ได้)
- **คำนวณ** (`computePay`, คิดใหม่ทั้งรอบ — รายการที่ใส่เองคงไว้):
  - รายเดือน: เงินเดือน ÷ 2 ต่อรอบ · อัตราวัน = เงินเดือน ÷ `daysPerMonth` (30) · หักขาด + ลาไม่ได้ค่าจ้าง (ลาเกิน `paidDaysPerYear` ของประเภท หรือประเภท `paid=false` — `splitPaidLeave`) · เข้า/ออกกลางรอบ = อัตราวัน × วันที่เป็นพนักงาน
  - รายวัน: ค่าแรง × (วันที่มา + วันหยุดบริษัท + ลาที่ได้ค่าจ้าง) · วันก่อน `attendanceStart` = นับว่ามา + เตือน (go-live HR 8 ก.พ. 2570 — VAL-0024 R22-T1)
  - มาทำวันหยุด = รายการที่ใส่เอง (`holiday_work`, ระบบแนะนำ อัตรา × `pay_multiplier`) — VAL-0023 ต้องอนุมัติก่อน
  - **เบี้ยขยัน** 500: ต้องอนุมัติครั้งแรก (`hr.pay.approve`) — ได้เฉพาะรอบที่สิ้นสุด ≥ วันอนุมัติ **ไม่ย้อนหลัง** (R22-H2) · แจ้งเตือนเมื่อทำงานครบ `diligenceAlertMonths` (3) เดือน (เลื่อนเตือนได้) · ต้องเป็นพนักงานเต็มรอบ · เสียทั้งรอบเมื่อ: ขาด, สายเกิน `lateBucketMinutes`, สายในช่วงผ่อน ≥ 3 ครั้ง, ลาวันที่เกินสิทธิ์ลารวม (จากรอบโบนัสที่ทับช่วง — ไม่มีรอบโบนัส = เตือนว่ายังไม่ตรวจ) · ไม่งั้นหักนาทีละ 10
  - เบี้ยเลี้ยงคนขับ (R22-D1): 160 ต่อสาย ÷ จำนวนคนในเที่ยว · วันเดียวหลายเที่ยวได้ครั้งเดียว (ค่าที่มากกว่า) · ดึงเที่ยวจาก core `GET /api/report/fleet-feed?part=trips` (คน = `employee.core_user_id`) — ดึงไม่ได้ = เตือน ไม่จ่าย
  - **เบี้ยกลับเร็ว** (R22-D1 หมายเหตุ + R23-D1, ช่วงที่ 6): `earlyReturnPerMinute` (0.5) × นาทีจากเช็กอินกลับถึงร้านล่าสุดของวัน ถึง `earlyReturnUntil` (18:00) **หรือเวลาลงออกงานล่าสุดของวันถ้าออกก่อน** (R24-D1 — อะไรถึงก่อน, ไม่มีเพดานต่อวัน) · เฉพาะวันที่เที่ยวของคนนั้นมียอดส่งต่อคัน/รอบ (`totalPrice` จาก fleet-feed) **เกิน** `earlyReturnMinTotal` (200,000) · หลายเที่ยว = ใช้ยอดเที่ยวสูงสุด · ไปสองคน = ได้คนละเต็ม · รายการ `early_return` (ไม่เข้าฐานประกันสังคม) — `earlyReturnDaily` ใน `src/transport-rules.ts`
  - โบนัส + คืนวันลา: รอบโบนัสที่ล็อกแล้วและ `pay_date` อยู่ในช่วง
  - ประกันสังคม: เฉพาะรอบ 2 · `ssoRate` 5% × ค่าจ้างทั้งเดือน (รอบ 1 + รอบนี้) ไม่ต่ำ/ไม่เกิน `ssoBaseMin`/`ssoBaseMax` (1,650/17,500 ตั้งได้) · ไม่มีรอบ 1 = ถือว่าเท่ากัน + เตือน
  - เบิกล่วงหน้า = หักเต็มรอบถัดไป · เงินกู้ = หักงวด · ไม่พอหัก = หักเท่าที่ได้ ค้างรอบถัดไป · ภาษีหัก ณ ที่จ่าย = รายการที่ใส่เอง (`wht`, ยอดจากบัญชี)
- ค่าตั้ง `app_setting.hr_pay` (`GET/PUT /pay/settings`): `diligenceAmount`, `latePerMinute`, `lateMinorMaxCount`, `daysPerMonth`, `ssoRate`, `ssoBaseMin`, `ssoBaseMax`, `driverPerRoute`, `diligenceAlertMonths`, `earlyReturnPerMinute`, `earlyReturnUntil` (HH:mm), `earlyReturnMinTotal`
- Endpoint:
  - `GET /pay/profiles` (ลง audit `PAY_VIEW`) · `PUT /pay/profiles/:employeeId {salary?, dailyWage?, ssoEnrolled?, reason}` · `POST /pay/profiles/:employeeId/diligence {action: approve|snooze|revoke, until?, reason?}`
  - เปลี่ยนบัญชี: `POST /pay/bank-changes {employeeId, payMethod, bankCode?, bankAccountNo?, bankAccountName?, reason}` → `/:id/approve` (อีกคน — DB CHECK) · `/:id/reject {note}` · `/:id/cancel`
  - เบิก/กู้: `GET/POST /me/advances`, `POST /me/advances/:id/cancel` · `GET /pay/advances?status` · `POST /pay/advances` (HR ขอแทน) · `POST /pay/advances/:id/approve|reject` (คนขอเองไม่ได้)
  - รอบ: `GET /pay/rounds` (+ `next`) · `POST /pay/rounds {month, half, payDate?, note?}` · `PATCH` / `DELETE` (draft) · `GET /pay/rounds/:id` (lines + totals + history) · `POST .../calculate` · `POST /pay/lines/:id/items {code: wht|holiday_work|other, kind?, label?, amount, reason}` · `DELETE /pay/items/:id` · `POST .../approve` (net < 0 หรือโอนแต่ไม่มีบัญชี = ไม่ได้) · `.../reopen {reason}` · `.../paid`
  - ไฟล์ `GET /pay/rounds/:id/export/summary|bank|cash|sso` (CSV BOM, ลง audit EXPORT) — bank/cash หลังอนุมัติเท่านั้น, sso เฉพาะรอบ 2 · รูปแบบตามไฟล์จริงของบัญชี (VAL-0025, 2026-12-23): **bank** = คอลัมน์ตรงกับชีต `Transaction` ของไฟล์ ttb Excel Convert ช่อง B–Y (B Payee Name = ชื่อบัญชี, C Amount, O Payee A/C เป็นข้อความ `="…"`, P Payee Bank `011: ttb Bank` ตาม `BANKS[].ttb`, Y Charge on `OUR`) — เปิด CSV เลือกตั้งแต่แถว 2 วางที่ B5 · **sso** = 6 ช่องแบบไฟล์ .xls ที่บัญชีใช้ (เลขบัตรประชาชน 13 หลัก จาก `social_security_no`, คำนำหน้า/ชื่อ/สกุล แยกจาก `display_name` ด้วย `splitThaiName`, ค่าจ้างทั้งเดือน (ไม่ตัดเพดาน — เก็บใน `note` ของรายการ sso), เงินสมทบ) — CSV เปิดแล้ว Save As .xls ได้
  - `GET /me/payslips` — สลิปของตัวเอง (รอบ approved/paid, เลขบัญชีแค่ 4 ตัวท้าย)
- สิทธิ์: `hr.pay.view` / `hr.pay.manage` = `approver`, `payroll` (บัญชี) · `hr.pay.approve` (อนุมัติรอบ/บัญชี/เบิก-กู้/เบี้ยขยันครั้งแรก) = `approver`
- DB: CHECK (บัญชีโอนต้องครบ + เลข 6–20 หลัก, ผู้ตัดสิน ≠ ผู้ขอ), trigger `pay_round_guard` (paid แก้ไม่ได้, approved แก้ได้แค่สถานะ, ข้าม draft → paid ไม่ได้, ลบได้แค่ draft), `pay_line_guard` / `pay_manual_item_guard` (แก้ได้เฉพาะรอบ draft), `pay_request_guard` (คำขอปิดแล้วแก้ไม่ได้, ลบไม่ได้)
- แจ้งเตือน `hr_pay` (สิทธิ์ `hr.pay.approve`): บัญชีรออนุมัติ, เบิก/กู้รออนุมัติ, ครบเวลาอนุมัติเบี้ยขยันครั้งแรก, รอบคำนวณแล้วรออนุมัติ

## ช่วงที่ 6: ตารางขนส่ง + เช็กอินกลับถึงร้าน (`src/transport.controller.ts` + `src/transport-rules.ts` — VAL-0025 R23-R1–R4, R23-D1, SRC-0111 Q-0386, 2026-12-23)

migration `20270101000000_hr_transport` · ตาราง `transport_member` (คนในทีม: `driver`/`helper`, พักได้), `transport_line` (สายของ core อ้างด้วย `tptl_id` — ระดับ `near`/`mid`/`far`, **`schedule` รอบวิ่ง** + `fixed_ids` คนประจำสาย (migration `20270102000000_hr_transport_runs`, SRC-0114) · `weekdays`/`solo` เก็บคู่ คำนวณจาก schedule), `transport_knows` (จำทางได้ ต่อคนต่อสาย — คนจัดติ๊ก), `transport_roster` (1 แถว/เดือน, `pairs` คู่ของเดือน, `draft`/`published`), `transport_assignment` (วัน × สาย → 1–3 คน), `return_checkin` (append-only — trigger)

- **คนจัด** = สิทธิ์ `hr.transport.manage` (ค่าเริ่ม `hr_admin`, `approver`, `transport_planner` — ตั้งพี่เจี๊ยบเป็น `transport_planner`) · ดู = `hr.transport.view` (+ `supervisor`) · จัดล่วงหน้าทีละเดือน (R23-R1)
- **เสนอ** `POST /transport/rosters/:month/propose {pairs?, keepFrom?}` (ไม่บันทึก): ไม่ส่ง `pairs` = เสนอคู่ใหม่ (`proposePairs`: คนขับเรียงจำทางมาก→น้อย จับเด็กรถเรียงน้อย→มาก, คนขับที่เหลือจับกันเอง มาก↔น้อย, เหลือคนเดียว = ไปคนเดียว, **ไม่ซ้ำคู่เดือนก่อน** ทั้งคู่ใน `pairs` และคู่ที่ไปในตาราง — เลี่ยงไม่ได้ = เตือน) → ตาราง (`proposeRoster`: ข้ามวันหยุดบริษัท/วันที่สายไม่วิ่ง, สายไกลก่อน, ให้คู่ที่มีคนจำทาง → ได้สายระดับนั้นน้อยสุดในเดือน → งานรวมน้อยสุด; คนลาเต็มวัน (รอ/อนุมัติ) ตัดออก — คู่เหลือคนเดียว = ไปคนเดียว + เตือน) · วันก่อน `keepFrom` (ค่าเริ่มวันนี้) คงของเดิมและนับเข้าเสมอภาค
- **บันทึก** `PUT /transport/rosters/:month {pairs, assignments, note?, expectUpdatedAt?}` แทนทั้งเดือน (สายต้องตั้งระดับแล้ว, คนต้องอยู่ในทีม, สายซ้ำวันเดียวกันไม่ได้, `expectUpdatedAt` ไม่ตรง = 403 กันแก้ทับ) · ประกาศแล้วแก้ต่อได้ (ลง log) · `POST .../publish` · `POST .../unpublish {reason}`
- `GET /transport/rosters` (24 เดือนล่าสุด) · `GET /transport/rosters/:month` ตาราง + คำเตือน (`checkRoster`: คนลาเต็มวัน/บางช่วง, คนเดียว 2 สายวันเดียว, ไม่มีคนขับ, ไม่มีใครจำทาง, คู่ซ้ำเดือนก่อน — เตือนอย่างเดียว ไม่บล็อก) + `fairness` ต่อคน `{near, mid, far, total}` + วันหยุด + คนลา
- **ของจริง** `GET /transport/rosters/:month/actual` = งานคนขับในระบบเดิม (core fleet-feed `trips` — `lines` จาก `transportation_route_detail`, `totalPrice`) → เสมอภาคจากของจริง (ระดับเที่ยว = สายที่ไกลสุดในเที่ยว) + `diffs` ช่องที่คนไปจริงไม่ตรงตาราง + เช็กอิน (R23-R4: นับเสมอภาค/เบี้ยเลี้ยงจากโครงรถ ไม่ใช่ตาราง)
- **รอบวิ่ง** (SRC-0114 ตารางกระดาษจริง, 2026-12-23) `schedule` = `[{wd 1–7, every 1–8, start?, crew, joinWith?}]` วันละไม่เกิน 1 รอบ (`cleanSchedule`): `every` > 1 = ทุก N สัปดาห์นับจาก `start` (ต้องตรงวัน `wd`; สัปดาห์เริ่มจันทร์ — `runOn`) · `crew` `auto` (ระบบเลือก: หาจำนวนสายที่ไปคู่ได้มากสุดโดยคนขับที่เหลือยังพอให้สายที่เหลือไปคนเดียว — สายไกลได้คู่ก่อน, คู่ที่ไม่ได้สายแยกไปคนเดียว) / `pair` / `solo` (คนขับ 1 คน ไม่ใช้เด็กรถ) · `joinWith` = รวมเที่ยวกับสายนั้น (คนชุดเดียวกับสายหลัก, ไม่เตือน "2 สาย", เสมอภาคนับครั้งเดียว — `linesOn`, `rosterFairness`; วนกัน = รหัสน้อยเป็นหลัก) · `fixedIds` คนประจำสาย ≤ 3 = ไปทุกครั้งที่สายวิ่ง **เพิ่มจาก**คนตามรอบ (จองก่อน, ลา = เตือน) · สายเก่าไม่มี schedule = แปลงจาก weekdays/solo (`legacySchedule`)
- **ตั้งค่าอัตโนมัติ** `POST /transport/lines/learn {month, tptlIds?, apply?}` (`hr.transport.manage`): อ่านตารางที่บันทึกของเดือนนั้น (`learnSchedule`) → ต่อสาย: วันที่วิ่ง, ทุกกี่สัปดาห์ (ห.ร.ม. ของระยะห่างสัปดาห์), crew (ทุกครั้ง ≤ 1 คน = solo · ≥ 2 = pair · ปน = auto), รวมเที่ยว (คนชุดเดียวกับสายอื่นวันเดียวกัน ≥ 80% — รหัสมากรวมเข้ารหัสน้อย), คนประจำ (ไม่อยู่ในคู่ของเดือน + ไป ≥ 80%) · ไม่ส่ง apply = ดูก่อน (`current` ของเดิม, `notes` เช่น มีครั้งเดียวในเดือน) · apply = เขียนเฉพาะสายที่ตั้งระดับแล้ว + audit
- ตั้งค่า: `GET /transport/setup` (ทีม สาย จำทาง + `coreLines` จาก core `GET /api/transportation-line/options`), `PUT /transport/members/:employeeId {role, active?}`, `PUT /transport/lines/:tptlId {name, tier, schedule?, fixedIds?, active?}` (ไม่ส่ง schedule = ใช้ `weekdays`+`solo` แบบเดิม · สายที่รวมเที่ยวต้องตั้งค่าแล้ว · คนประจำต้องอยู่ในทีม), `POST /transport/knows {employeeId, tptlId, knows}` — ลง audit `TRANSPORT`
- `GET /transport/me?month=` (ทุกคน `hr.leave`): ตารางของฉันเมื่อประกาศแล้ว (สาย ระดับ คนที่ไปด้วย) + เช็กอินวันนี้
- **เช็กอินกลับถึงร้าน** `POST /transport/checkin {lat, lng, accuracy, deviceKey}` (`hr.punch`): ต้องอยู่ในทีม (`MEMBER`) + มือถือที่อนุมัติ (`DEVICE`) + GPS ในรัศมีจุดลงเวลา (`GEO`, ตามค่า `geo_check` รายคน) · ไม่ถ่ายรูป · วันละครั้ง · ไม่ผ่าน = 403 + audit `CHECKIN_REJECTED` · คนจัดคีย์/แก้ `POST /transport/checkins {employeeId, date, time: HH:mm | null (= ยกเลิก), note}` (`hr.transport.manage`, ย้อน ≤ 62 วัน, ต้องมีเหตุผล — DB CHECK) = เพิ่มรายการ `manual`/`cancel` · **รายการล่าสุดของวันใช้คิด** (`latestCheckins`) · `GET /transport/checkins?from&to&employeeId` (≤ 62 วัน, `current` = รายการที่ใช้)

## ใบเตือน (H-18)

`warning_notice` ระดับ verbal/written/final · `POST /warnings` · `POST /warnings/:id/void {reason}` (สิทธิ์ `hr.warning`) · `GET /warnings?employeeId&year` · `GET /me/warnings` · แก้ไม่ได้ ยกเลิกได้ครั้งเดียวพร้อมเหตุผล ลบไม่ได้ (trigger `warning_guard`) — ใช้หักโบนัสช่วงที่ 3

## สิทธิ์ (`src/permissions.catalog.ts`)

`hr.punch` ทุกคน · `hr.punch.proxy` / `hr.device.approve` / `hr.correction.approve` / `hr.admin` = `hr_admin`, `approver` · `hr.attendance.view` = + `supervisor` · ช่วงที่ 2: `hr.leave` ทุกคน · `hr.leave.approve` (แค่รับแจ้งเตือน — อนุมัติจริงตามผู้อนุมัติของใบ) = `hr_admin`, `approver`, `supervisor` · `hr.leave.manage` / `hr.warning` = `hr_admin`, `approver` · ช่วงที่ 4: `hr.holiday` = `hr_admin`, `approver` · ช่วงที่ 3: `hr.bonus` = `hr_admin`, `approver` · ช่วงที่ 5: `hr.pay.view`/`hr.pay.manage` = `approver`, `payroll` · `hr.pay.approve` = `approver` · ช่วงที่ 6: `hr.transport.manage` = `hr_admin`, `approver`, `transport_planner` · `hr.transport.view` = + `supervisor` — ตั้งคนผ่าน `HR_ROLES` แล้วแก้ได้ที่หน้าตั้งค่าสิทธิ์ (ผู้ดูแล HR assign ได้ เริ่มต้นพี่แจ็ค)

แจ้งเตือน (`src/alerts.internal.ts` → notify): มือถือรออนุมัติ (`hr_device`), คำขอแก้เวลารออนุมัติ (`hr_correction`), ใบลารออนุมัติ (`hr_leave` — นับทุกใบที่รอ ให้ทุกคนที่มี `hr.leave.approve`), เงินเดือน (`hr_pay`) — notify ต้องมี `hr=` ใน PEER_URLS (UAT ใส่แล้ว)

## Dev commands (จากโฟลเดอร์นี้)

```bash
ln -s ../finance/node_modules node_modules   # dependency ชุดเดียวกับ finance
npm run generate
npm test               # src/rules.spec.ts + src/bonus-rules.spec.ts + src/payroll-rules.spec.ts + src/transport-rules.spec.ts
npm run start          # หรือ preview "hr" ใน .claude/launch.json
CORE_JWT_SECRET=... node test/e2e-hr.mjs     # e2e ลงเวลา 44 ข้อ (ต้องมี hr_admin = dev_tester, approver = jack)
CORE_JWT_SECRET=... node test/e2e-leave.mjs  # e2e ลา/ใบเตือน/สรุป/ปฏิทินการลา 52 ข้อ (เปลี่ยนขั้นอนุมัติชั่วคราวแล้วคืนค่า)
CORE_JWT_SECRET=... node test/e2e-bonus.mjs   # e2e โบนัส 44 ข้อ (รอบ 20 วันที่ผ่านมา — ต้องไม่มีรอบโบนัสอื่นทับ, ลบรอบตอนจบ)
CORE_JWT_SECRET=... node test/e2e-holiday.mjs # e2e วันหยุดบริษัท 29 ข้อ (สัปดาห์ราว 5 เดือนข้างหน้าที่ไม่มีวันหยุด + ปี 2098/2099/2001 — ลบวันหยุด e2e ตอนจบ)
CORE_JWT_SECRET=... node test/e2e-pay.mjs     # e2e เงินเดือน 70 ข้อ (ตรวจรูปแบบไฟล์ ttb/สปส. ด้วย) (ต้องมี hr.pay.manage + hr.admin = dev_tester, hr.pay.approve = jack · ใช้เดือนในอดีตที่ยังไม่มีรอบ · รอบที่จ่ายแล้วคงอยู่ — ลบไม่ได้ตามกฎ)
CORE_JWT_SECRET=... node test/e2e-transport.mjs # e2e ตารางขนส่ง/เช็กอิน/รอบวิ่ง 59 ข้อ (ทีม 4 คน + สาย 2 สายสุ่ม, เดือนที่ 11 นับจากนี้ — ตารางเดือนนั้นถูกเขียนทับ, ปิดทีม/สายทดสอบตอนจบ; ไม่ต้องมี core)
npm run migrate:deploy # ใช้ migrate deploy เท่านั้น
```

DB dev ในเครื่อง: `tools/dev-db/setup-services.sh` (ส่วน `== hr`)

## ฐานข้อมูล / Docker

- schema `hr`, user `hr_app` ([scripts/db/create-hr-user.sql](scripts/db/create-hr-user.sql)) · ตาราง `department`, `position`, `work_schedule`, `work_site`, `employee`, `device`, `time_punch`, `time_correction`, `app_setting`, `audit_log` · ช่วงที่ 2 (migration `20261219090000_hr_leave`): `leave_type`, `leave_entitlement`, `leave_request`, `leave_action`, `warning_notice` · ช่วงที่ 4 (`20261219150000_hr_holiday`): `holiday` · ช่วงที่ 3 (`20261229000000_hr_bonus`): `bonus_round`, `bonus_line` · ช่วงที่ 5 (`20261231000000_hr_payroll`): `pay_profile`, `pay_bank_change`, `pay_advance`, `pay_round`, `pay_line`, `pay_manual_item` · ช่วงที่ 6 (`20270101000000_hr_transport`): `transport_member`, `transport_line`, `transport_knows`, `transport_roster`, `transport_assignment`, `return_checkin` (+ `20270102000000_hr_transport_runs`: `schedule`, `fixed_ids`)
- กฎใน DB: `time_punch`/`audit_log` append-only, CHECK kind/source/สถานะ/พิกัด, correction ต้องมี `correction_id`, ผู้ตัดสิน ≠ ผู้ขอ
- `docker build -f services/hr/Dockerfile -t sangthong-hr .` (จาก root) · image ไม่ migrate เอง · รูปอยู่ `/data/photos` ต้อง mount volume
- CI ตรวจอย่างเดียว (unit + e2e-hr + e2e-leave + e2e-holiday + e2e-bonus + e2e-pay + e2e-transport + trigger + docker build) — ไม่ deploy

## ยังไม่ทำ (ช่วงถัดไปตาม HR-DESIGN-v1)

ไฟล์ .xls/.xlsx โดยตรง (ตอนนี้ CSV — ไม่มี library Excel), แยกช่องคำนำหน้า/ชื่อ/สกุลในทะเบียนพนักงาน (ตอนนี้แยกจากชื่อที่แสดง), แจ้งเตือนตารางขนส่งให้คนขับ (ตอนนี้ดูที่หน้าของฉัน), คำนวณภาษีเอง (ตอนนี้บัญชีใส่ยอด), OT รายวัน (`day_multiplier`), แนบไฟล์ใบลา/ใบเตือน, ขอยกเลิกใบอนุมัติแล้วโดยพนักงาน (ตอนนี้ให้ HR ยกเลิก)
