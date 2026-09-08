# Feature: frame (โครง)

> ภาพรวมระบบดูที่ [`../../CLAUDE.md`](../../CLAUDE.md) — ไฟล์นี้คือรายละเอียดเฉพาะโมดูล `frame` (ตรงกับโฟลเดอร์ `src/frame`)

Path: `services/core/src/frame`

## คืออะไร

"โครง" (Frame) คือหน่วยที่ใช้รวมกลุ่มบิลเข้าด้วยกันเพื่อจัดเป็นสายขนส่ง (transport route) หนึ่งเที่ยว แต่ละโครงจะถูกผูกกับรถ 1 คัน (`carId`/`carName`) และสายขนส่ง (`tptlId`/`tptlName`) จากนั้นค่อยเพิ่มบิลเข้าไปใน [FrameDetail](../frameDetail/README.md) ทีหลัง

โมดูลที่เกี่ยวข้องโดยตรง (แต่ละอันแยกโฟลเดอร์ของตัวเอง):

- [frameDetail](../frameDetail/README.md) — บิลที่ถูกผูกเข้ากับโครงนี้ (join table + ลำดับ + สถานะเช็ค)
- [frameCarImages](../frameCarImages/README.md) — รูปรถที่แนบกับโครง
- [frameBillImages](../frameBillImages/README.md) — รูปบิลที่แนบกับโครง

## Model (`libs/prisma/schema.prisma`)

ตาราง `frame` — key คือ `frameId` (uuid, unique) ไม่ใช่ `id` (autoincrement)

| field | ชนิด | หมายเหตุ |
|---|---|---|
| `frameId` | String (uuid) | unique key ที่ทุก endpoint ใช้อ้างอิง |
| `carId`, `carName`, `carMileage`, `carRegistration` | | ข้อมูลรถ ณ ตอนสร้างโครง (snapshot ไม่ได้ join สด) |
| `tptlId`, `tptlName` | | สายขนส่งที่ผูกไว้ |
| `frameStatus` | String | สถานะโครง |
| `userId` | String | ผู้สร้าง |

ความสัมพันธ์: `frame` ถูกอ้างอิงโดย `frame_detail`, `frame_car_images`, `frame_bill_images` ทั้งหมดด้วย `onDelete: NoAction` (ตั้งใจ ไม่ cascade)

## Endpoints (`frame.controller.ts`)

| Method | Path | หมายเหตุ |
|---|---|---|
| POST | `/api/frame` | สร้างโครงใหม่ (plain create ไม่มี nested create ของตารางลูก) |
| GET | `/api/frame` | list พร้อม pagination (`take`, `skip`, `query`), include `frameDetail` |
| GET | `/api/frame/:frameId` | หา 1 โครง |
| PATCH | `/api/frame/:frameId` | แก้ไข |
| DELETE | `/api/frame/:frameId` | ลบ — ดูหัวข้อถัดไป |

## พฤติกรรมการลบ (สำคัญ)

ลบแบบ **Cascade** — ลบข้อมูลลูกให้อัตโนมัติก่อน แล้วค่อยลบ Frame (ตัดสินใจไว้แล้ว 2026-09-05 — ห้ามเปลี่ยนโดยไม่ถามผู้ใช้ก่อน ดู [`../../CLAUDE.md`](../../CLAUDE.md) กฎ prod DB)

**เหตุผลที่ไม่ใช้ "บล็อก + แจ้งเตือน":** เคยลองแบบบล็อกไปก่อน แต่พังจริงในทางปฏิบัติ เพราะ flow การสร้างโครงฝั่งที่เรียกใช้ API นี้ (frontend repo) จะสร้าง `Frame` แล้วเรียก `POST /api/frame-detail/createMany/:frameId` ผูกบิลเข้าไปทันทีในขั้นตอนเดียวกันเสมอ — แปลว่าโครงทุกอันที่สร้างผ่านการใช้งานปกติ**มี FrameDetail ผูกอยู่ตั้งแต่วินาทีที่สร้างเสร็จ ไม่มีข้อยกเว้น** ถ้าบล็อกการลบเมื่อมีลูกอยู่ จะบล็อกการลบทุกกรณีเสมอ ปุ่มลบจะใช้งานไม่ได้เลยในทางปฏิบัติ (รายละเอียด flow ฝั่ง frontend อยู่ในเอกสารของ repo นั้นแยกต่างหาก)

`frame.service.ts` → `remove(frameId)`:

1. **เช็คก่อน:** นับ `TransportationRouteDetail` ที่มี `frameId` นี้ (`FrameRepo.countTransportationRouteDetail`) — ถ้า > 0 แปลว่าโครงนี้ถูก **"ยืนยัน"** เข้าสายขนส่งไปแล้ว (สร้างผ่านการเรียก `POST /api/transportation-route` + `POST /api/transportation-route-detail/many` คู่กัน) → **บล็อกการลบทันที** ด้วย `BadRequestException`
2. ถ้ายังไม่ถูกยืนยัน ค่อยเรียก `FrameRepo.deleteWithRelations(frameId)` (cascade, อยู่ใน `$transaction` เดียว): `frameDetail.deleteMany` → `frameCarImages.deleteMany` → `frameBillImages.deleteMany` → `frame.delete`

**ทำไมต้องเช็คขั้นตอนนี้เพิ่ม:** `TransportationRouteDetail.frameId` เป็นแค่ plain field **ไม่มี FK ผูกกับ `Frame` เลย** (DB จะไม่บล็อกให้อัตโนมัติ) แต่ query `transportationRouteDetailListCheckDetailById` (`src/transportationRouteDetail/transportationRouteDetail.service.ts`, ใช้แสดงหน้ารายละเอียดสายขนส่งที่ยืนยันแล้วฝั่ง frontend) รัน SQL **JOIN `frame_detail` กับ `transportation_route_detail` ผ่าน `fd.frame_id = trd.frame_id`** — ถ้า cascade ลบ `frame_detail` ทิ้งไปทั้งที่โครงถูกยืนยันแล้ว หน้านั้นจะว่างเปล่าทันทีแบบไม่มี error เตือน (ข้อมูลสายขนส่งที่ยืนยันจริงพังเงียบๆ) ดู [frameDetail](../frameDetail/README.md)

⚠️ **ไม่ได้ลบไฟล์รูปจริงบน disk ให้** — `FrameCarImages.image`/`FrameBillImages.image` เป็นแค่ DB row ที่ถูกลบ ไฟล์ที่เคยอัปโหลดไว้ที่ `pathMountDirUpload` จะยังค้างอยู่ (orphan) เป็นคนละงานที่ต้องทำเพิ่มถ้าต้องการ

> เอกสารฝั่ง frontend (คนละ git repo — `sangthong-system-frontend`) แยกเก็บไว้ในเอกสารของ repo นั้นเอง ไม่รวมไว้ที่นี่

## Known issue ที่แก้ไปแล้ว

`services/core/src` เคยมี Prisma Client ไม่ sync ทำให้ compile error — ดู [`../../CLAUDE.md`](../../CLAUDE.md#ปัญหาที่เจอบ่อย) ถ้าเจอซ้ำ
