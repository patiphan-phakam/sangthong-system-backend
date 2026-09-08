# Feature: billCheckImages

> ภาพรวมระบบดูที่ [`../../CLAUDE.md`](../../CLAUDE.md)

Path: `services/core/src/billCheckImages`

## คืออะไร

เก็บรูปถ่ายที่แนบกับขั้นตอน "เช็คบิล" (BillCheck) — เช่นรูปหลักฐานตอนตรวจนับของก่อนส่ง 1 บิลเช็คมีได้หลายรูป

## Model (`libs/prisma/schema.prisma`, ตาราง `bill_check_images`)

| field | ชนิด | หมายเหตุ |
|---|---|---|
| `bciId` | String (uuid) | unique key |
| `billCheckId` | String | FK → `BillCheck.billCheckId` (`onDelete: NoAction`) |
| `image` | String? | ชื่อไฟล์เท่านั้น — ไฟล์จริงอยู่ที่ `<pathMountDirUploadBill>/check/<image>` |

## Endpoints (`BillCheckImage.controller.ts`, path `/api/bill-check-images`)

| Method | Path | Auth | หมายเหตุ |
|---|---|---|---|
| POST | `/upload/:billCheckId` | `AuthGuard` | อัปโหลดไฟล์จริง (multipart, field `file`, 1 ไฟล์) — เขียนไฟล์ลง disk แล้วสร้าง record, log เข้า `BillLog` ด้วย |
| GET | `/` | - | list + pagination |
| GET | `/:bpiId` | - | หา 1 record (ใช้ชื่อ param `bpiId` ในโค้ดแต่จริงๆ คือ `bciId` — ตั้งชื่อไม่ตรงกัน ระวังสับสนกับ `billPackImages`) |
| GET | `/bill/:billCheckId` | - | รูปทั้งหมดของ bill check นี้ |
| GET | `/driver-detail/:frameid/:cusidmembersoft` | - | หารูปผ่านการ join `frameDetail` (`frameId` + `cusIdMembersoft`) → หา `billId` → หารูปของบิลนั้น |
| PATCH | `/:bpiId` | - | แก้ไข |
| DELETE | `/:bpiId` | `AuthGuard` | ลบ record + log เข้า `BillLog` |

## พฤติกรรมการลบ

`remove()` ลบแค่ DB row เท่านั้น **ไม่ลบไฟล์จริงบน disk** (ต่างจาก [frameCarImages](../frameCarImages/README.md)/[frameBillImages](../frameBillImages/README.md) ที่ unlink ไฟล์ด้วย) — ไฟล์จะค้างเป็น orphan ถ้าลบ record บ่อยๆ

> เอกสารฝั่ง frontend (คนละ git repo — `sangthong-system-frontend`) แยกเก็บไว้ในเอกสารของ repo นั้นเอง ไม่รวมไว้ที่นี่
