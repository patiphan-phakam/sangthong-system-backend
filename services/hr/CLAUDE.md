# service: hr (HR ช่วงที่ 1 ลงเวลา — เพิ่ม 2026-12-18, ยังไม่ deploy)

พนักงาน + ลงเวลา — path `/api/hr/*`, port **5100** (5000 ชนกับ AirPlay ของ macOS), schema `hr` · แบบอยู่ที่ workspace `../docs/design/HR-DESIGN-v1.md` · ที่มา VAL-0013 (H-01–H-04, H-17, H-18), VAL-0015 (R15-H1–H5, H12)

## ข้อมูล

- **พนักงาน = ผู้ใช้เดิมใน core** ผูกด้วย `core_user_id` + `username` (ไม่มี FK ข้าม schema) — ดึงเข้าด้วย `POST /employees/import-core {apply?}` (ไม่ส่ง apply = ดูก่อน · มีแล้วข้าม ไม่ทับ) ซึ่งเรียก core `GET /api/user/options` ด้วย token `svc-hr` · เพิ่มทีละคน `POST /employees`
- ข้อมูลเพิ่ม (H-17): แผนก/ตำแหน่ง/หัวหน้า, ประเภทจ้าง (monthly/daily), วันเริ่มงาน, เลขประกันสังคม, ผู้ติดต่อฉุกเฉิน, ขนาดเสื้อ, ลาออก (วันสุดท้าย + เหตุผล → ปิดเครื่องอัตโนมัติ) — **ยังไม่ทำ** อัตราเงินเดือน/รูปเอกสาร (ช่วงเงินเดือน) และใบเตือน (ช่วงถัดไป)
- `GET /employees` คนทั่วไปเห็นแค่ชื่อ/แผนก/ตำแหน่ง · ข้อมูลส่วนตัวเห็นเฉพาะ `hr.admin`
- เวลางาน `work_schedule` (ค่าเริ่ม "เวลางานร้าน" 07:40–17:00 จ.–ส. ผ่อนผัน 0) → ตั้งต่อตำแหน่ง ทับรายคนได้ (H-04) · จุดลงเวลา `work_site` (รัศมีค่าเริ่ม 50 ม.) จุดแรกที่สร้าง = ค่าเริ่มของทุกคน ทับรายคนได้ (H-02)
- ค่าตั้ง `app_setting.hr`: `photoRetentionDays` (30), `maxAccuracyM` (100), `defaultSiteId`, `defaultScheduleId`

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

สาย = เข้าแรก > เวลาเข้า + ผ่อนผัน (นาที) · ขาด = วันทำงานที่ไม่มีลงเข้าเมื่อพ้นวัน · ไม่ลงออกเมื่อพ้นวัน = `incomplete` · วันหยุดประจำสัปดาห์ (ไม่อยู่ใน `work_days`, ค่าเริ่มอาทิตย์ R15-H4) = `off` · รวมนาทีพัก/กลับก่อน · นับเฉพาะวันเริ่มงาน (ไม่ตั้ง = วันที่เพิ่มเข้าระบบ) ถึงวันสุดท้ายที่ทำงาน
**ยังไม่รวม**: ใบลา, ปฏิทินวันหยุดบริษัท (H-14), กฎหักเบี้ยขยัน/โบนัส (H-08, H-16 — รอพี่แจ็คตอบ Q-0290–0294) — คำนวณเงินอยู่ช่วงเงินเดือน

- `GET /me/today?deviceKey=` · `GET /me/history?days=` · `GET /attendance/day?date=&departmentId=` · `GET /attendance?from&to&employeeId&departmentId` (≤ 93 วัน) · `GET /attendance/export.csv` (UTF-8 BOM, ลง audit EXPORT)

## สิทธิ์ (`src/permissions.catalog.ts`)

`hr.punch` ทุกคน · `hr.punch.proxy` / `hr.device.approve` / `hr.correction.approve` / `hr.admin` = `hr_admin`, `approver` · `hr.attendance.view` = + `supervisor` — ตั้งคนผ่าน `HR_ROLES` แล้วแก้ได้ที่หน้าตั้งค่าสิทธิ์ (ผู้ดูแล HR assign ได้ เริ่มต้นพี่แจ็ค)

แจ้งเตือน (`src/alerts.internal.ts` → notify): มือถือรออนุมัติ (`hr_device`), คำขอแก้เวลารออนุมัติ (`hr_correction`) — **ยังไม่ได้ใส่ `hr=` ใน PEER_URLS ของ notify** (ทำตอน deploy)

## Dev commands (จากโฟลเดอร์นี้)

```bash
ln -s ../finance/node_modules node_modules   # dependency ชุดเดียวกับ finance
npm run generate
npm test               # src/rules.spec.ts
npm run start          # หรือ preview "hr" ใน .claude/launch.json
CORE_JWT_SECRET=... node test/e2e-hr.mjs     # e2e 44 ข้อ (ต้องมี hr_admin = dev_tester, approver = jack)
npm run migrate:deploy # ใช้ migrate deploy เท่านั้น
```

DB dev ในเครื่อง: `tools/dev-db/setup-services.sh` (ส่วน `== hr`)

## ฐานข้อมูล / Docker

- schema `hr`, user `hr_app` ([scripts/db/create-hr-user.sql](scripts/db/create-hr-user.sql)) · ตาราง `department`, `position`, `work_schedule`, `work_site`, `employee`, `device`, `time_punch`, `time_correction`, `app_setting`, `audit_log`
- กฎใน DB: `time_punch`/`audit_log` append-only, CHECK kind/source/สถานะ/พิกัด, correction ต้องมี `correction_id`, ผู้ตัดสิน ≠ ผู้ขอ
- `docker build -f services/hr/Dockerfile -t sangthong-hr .` (จาก root) · image ไม่ migrate เอง · รูปอยู่ `/data/photos` ต้อง mount volume
- CI ตรวจอย่างเดียว (unit + e2e-hr + trigger + docker build) — ไม่ deploy

## ยังไม่ทำ (ช่วงถัดไปตาม HR-DESIGN-v1)

ลา/ขาด/สาย + อนุมัติหลายชั้น (ช่วง 2), โบนัส (3), ปฏิทินวันหยุด (4), เงินเดือน/ประกันสังคม/ภาษี/ไฟล์ TTB (5), OT รายวัน (`day_multiplier`), ใบเตือน
