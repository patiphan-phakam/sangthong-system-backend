# service: fleet (ระบบรถ — เพิ่ม 2026-12-15, ยังไม่ deploy production)

ทะเบียนรถ เอกสาร/วันหมด รอบบำรุง แจ้งซ่อม-อนุมัติ-ใบซ่อม เลขไมล์ น้ำมัน ตรวจก่อนออก อุบัติเหตุ/ใบสั่ง ใบขับขี่ แจ้งเตือน รายงาน — path `/api/fleet/*`, port 4800, schema `fleet`
requirement: VAL-0009 (คำตอบ VPACK-009) ใน repo เอกสาร all_feature `requirement-knowledge/10-validation/`

## ความสัมพันธ์กับ core (ข้อมูลรถชุดเดียว)

- **fleet เป็นเจ้าของข้อมูลรถ** — แถว `vehicle` ผูก core `car.car_id` (`core_car_id`); เพิ่ม/แก้รถใน fleet → เขียนกลับ core (`POST /api/car`, `PATCH /api/car/:carId`: ชื่อ ทะเบียน ยี่ห้อ รุ่น ไมล์ `status`) ให้หน้าเดิม (ขึ้นรถ/คนขับ) ใช้ต่อได้ · สถานะ fleet `active` = core `status=true`; `repair`/`inactive`/`sold` = `false` (หน้าขึ้นรถเลือกไม่ได้)
- เขียนกลับไม่สำเร็จ → เก็บ `sync_error` และขึ้นแจ้งเตือน (ข้อมูลใน fleet ยังบันทึก)
- **ดึงจาก core ทุก 5 นาที** (`FleetService.syncFromCore`, ปิดด้วย `FLEET_SYNC_DISABLED=true`, กดเองที่ `POST /sync`) ผ่าน `GET /api/report/fleet-feed` (อ่านอย่างเดียว, เพิ่มใน core พร้อมกัน): รถใหม่จากหน้าเดิม, ไมล์จากขึ้นรถ/คนขับ (`mileage_reading` source `core`), เติมน้ำมันจากหน้าคนขับ (`fuel_log` source `core` ไม่มีลิตร — แก้เพิ่มได้), รายการบำรุง/บันทึกเดิม (`car_activity` / `car_activity_log` → `maintenance_item` / `maintenance_record`, จับคู่ด้วย `core_ac_id` / `core_acl_id` ไม่นำเข้าซ้ำ)
- เรียก core ด้วย token ของ service เอง (HS256 ลงชื่อ `CORE_JWT_SECRET`, ผู้ใช้ `svc-fleet`, อายุ 5 นาที) · คนขับ: `GET /drivers` อ่าน core `/api/user/options` แล้วส่งต่อแค่ id/ชื่อ (ไม่ส่งข้อมูลอื่นของผู้ใช้)
- ตารางเวรคนขับใช้ core `driver_calendar` เดิม (คนขับสลับคัน — VAL-0009 C-08) · ระยะทางต่อคนขับคิดจากงานคนขับ (`driver.last_miles_start/end`, หลายคนแบ่งเท่ากัน)

## กฎ (src/rules.ts + rules.spec.ts)

- รอบบำรุง: นับจากครั้งล่าสุด (ไม่เคยทำ = ไมล์ 0 / วันได้รถ) — กม. **หรือ** เดือน ถึงอันไหนก่อน; ใกล้ถึง = เหลือ ≤ `reminders.maintenanceKm` กม. หรือ ≤ `maintenanceDays` วัน · แผน: รายคัน > แม่แบบประเภทรถ > ค่าในรายการ (`maintenance_plan`, `active=false` = ไม่ใช้)
- เอกสาร: ชนิด (`document_type`) ตั้งจุดเตือน `remind_days` (เช่น 30/15/7) + `repeat_days` · ฉบับใหม่ของชนิดเดียวกัน → ฉบับเก่า `replaced_by` (เก็บประวัติ) · รถใช้งานที่ยังไม่มีภาษี/พ.ร.บ. ขึ้นเตือน
- เลขไมล์: ลดลงหรือเพิ่มเกิน `mileageJumpPerDay` กม./วัน → ต้องส่ง `confirm: true` (ค่าจาก core บันทึกพร้อมหมายเหตุ ไม่บล็อก)
- น้ำมัน: กม./ลิตร จากเต็มถังถึงเต็มถัง (รวมครั้งไม่เต็มระหว่างทาง) · ช่วงล่าสุดต่างจากค่าเฉลี่ยของคันเกิน `fuelDeviationPct`% → เตือน
- ซ่อม: `pending → approved|rejected|cancelled`, `approved → in_repair|done|cancelled`, `in_repair → done` · `in_repair` = รถสถานะ `repair` · `done` = รถกลับ `active` (ถ้าไม่มีงานซ่อมค้างอื่น) + บันทึกบำรุงตามรายการที่เลือก (นับรอบใหม่) · ไม่อนุมัติต้องมีเหตุผล · ตรวจก่อนออกข้อไม่ผ่าน → สร้างใบแจ้งซ่อมเอง
- ค่าใช้จ่ายรถยังไม่ลงบัญชี (VAL-0009 C-07: ทำต่อในระบบบัญชี) — มีแค่รายงานต้นทุนต่อคัน
- แจ้งเตือนคำนวณสด (`GET /alerts`) ไม่เก็บตาราง — หน้าเว็บแสดงในหน้ารถ + กระดิ่ง (C-12)

## Endpoint หลัก

| Endpoint | สิทธิ์ | ทำอะไร |
|---|---|---|
| `GET /vehicles`, `GET /vehicles/:id` | fleet.view | รายการรถ + ระดับเตือน · รายละเอียดครบ (เอกสาร รอบบำรุง ไมล์ ซ่อม น้ำมัน+กม./ลิตร ตรวจก่อนออก อุบัติเหตุ) |
| `POST /vehicles`, `PATCH /vehicles/:id` | vehicle.manage | เพิ่ม/แก้รถ → เขียนกลับ core |
| `POST /vehicles/:id/mileage` | mileage.record | บันทึกไมล์ (`confirm` เมื่อผิดปกติ) |
| `POST /vehicles/:id/documents`, `PATCH /documents/:id` | document.manage | เอกสาร + ไฟล์แนบ |
| `POST /vehicles/:id/maintenance` | maintenance.record | บันทึกบำรุง (`itemIds` หลายรายการ) |
| `POST /vehicles/:id/fuel`, `PATCH /fuel/:id` | fuel.record | เติมน้ำมัน |
| `POST /vehicles/:id/inspections` | inspection.record | ตรวจก่อนออก (ไม่บังคับ) |
| `POST /vehicles/:id/incidents`, `PATCH /incidents/:id` | incident.manage | อุบัติเหตุ/ใบสั่ง/ความเสียหาย |
| `GET /repairs`, `POST /vehicles/:id/repairs` | fleet.view / repair.request | รายการ / แจ้งซ่อม (เลข RP-ปี-#####) |
| `POST /repairs/:id/decide` | repair.approve | อนุมัติ/ไม่อนุมัติ |
| `PATCH /repairs/:id` | repair.manage | ใบซ่อม (อู่ รายการ ยอด ใบเสร็จ) + สถานะ in_repair/done/cancelled |
| `GET /drivers`, `GET /licenses`, `PUT /licenses/:userId` | fleet.view / license.manage | คนขับจาก core + ใบขับขี่ |
| `GET /settings`, `PUT /settings/{types,document-types,maintenance-items,maintenance-plans,checklist,reminders}` | fleet.view / settings.manage | ค่าตั้ง |
| `GET /alerts`, `POST /sync` | fleet.view / vehicle.manage | แจ้งเตือน + สถานะการดึงล่าสุด / ดึงจาก core ทันที |
| `GET /reports/{cost,distance,due,repairs,fuel}?from&to` | report.view | ต้นทุนต่อคัน, ระยะทางต่อคัน/คนขับ, ถึงรอบ/เลยรอบ, ประวัติซ่อม, อัตราสิ้นเปลือง |
| `POST /files`, `GET /files/:id` | login | แนบรูป/PDF ≤ 8 MB |

## Dev commands (จากโฟลเดอร์นี้)

```bash
npm install            # หรือ ln -s ../finance/node_modules node_modules (dependency ชุดเดียวกัน)
npm run generate       # prisma generate → generated/prisma
npm test               # jest — src/rules.spec.ts
npm run dev
npm run migrate:deploy # ใช้ migrate deploy เท่านั้น
```

## ฐานข้อมูล / Docker

- schema `fleet`, user `fleet_app` ([scripts/db/create-fleet-user.sql](scripts/db/create-fleet-user.sql)) — ไม่แตะ `public` ของ core (เขียนรถกลับผ่าน API ของ core เท่านั้น)
- migration แรกใส่ค่าตั้งต้น (ประเภทรถ 4 แบบ, ชนิดเอกสาร 7 แบบ + จุดเตือน, เช็คลิสต์ 6 ข้อ, `app_setting.reminders`) ใช้ `gen_random_uuid()` (PostgreSQL ≥ 13)
- `audit_log` แก้/ลบไม่ได้ (trigger)
- `docker build -f services/fleet/Dockerfile -t sangthong-fleet .` จาก root · image ไม่ migrate เอง · ⚠️ production: สร้าง user / migrate / deploy ผู้ใช้ทำเองเท่านั้น

## แจ้งเตือนกลาง (เพิ่ม 2026-12-15)

`GET /internal/alerts` (`src/alerts.internal.ts`, header `x-internal-key`) คืนเรื่องที่ยังค้างให้ service notify ดึงไปทำกระดิ่งบนแถบด้านบน — รายการเรื่อง/สิทธิ์/ลิงก์ของ service นี้ดูตารางใน [`../notify/CLAUDE.md`](../notify/CLAUDE.md)
