# Feature: frameCarImages

> ภาพรวมระบบดูที่ [`../../CLAUDE.md`](../../CLAUDE.md) — ไฟล์นี้คือรายละเอียดเฉพาะโมดูล `frameCarImages` (ตรงกับโฟลเดอร์ `src/frameCarImages`, เป็นลูกของ [frame](../frame/README.md))

Path: `services/core/src/frameCarImages`

## คืออะไร

เก็บรูปถ่ายรถ (เช่น รูปก่อนออกเดินทาง) ที่แนบไว้กับโครง (Frame) หนึ่งอัน — 1 โครงมีได้หลายรูป

## Model (`libs/prisma/schema.prisma`, ตาราง `frame_car_images`)

| field | ชนิด | หมายเหตุ |
|---|---|---|
| `fciId` | String (uuid) | unique key |
| `frameId` | String | FK → `frame.frameId` (`onDelete: NoAction`) |
| `carId` | String | รหัสรถ |
| `image` | String | **ชื่อไฟล์เท่านั้น** (ไม่ใช่ path เต็ม) — ไฟล์จริงอยู่ที่ `<pathMountDirUpload>/frame-car-images/<image>` |

## Endpoints (`frameCarImages.controller.ts`)

| Method | Path | หมายเหตุ |
|---|---|---|
| POST | `/api/frame-car-images` | สร้าง record ตรงๆ (ไม่ผ่าน upload) |
| POST | `/api/frame-car-images/upload/:frameId` | อัปโหลดไฟล์จริง (multipart, field name `file`, สูงสุด 1 ไฟล์) — เขียนไฟล์ลง disk ด้วย `multer.diskStorage` แล้วค่อยสร้าง record เก็บชื่อไฟล์ |
| GET | `/api/frame-car-images` | list + pagination |
| GET | `/api/frame-car-images/frame/:frameId` | รูปทั้งหมดของโครงนี้ |
| GET | `/api/frame-car-images/:fciId` | หา 1 record |
| PATCH | `/api/frame-car-images/:fciId` | แก้ไข (ไม่ใช่ replace ไฟล์) |
| DELETE | `/api/frame-car-images/:fciId` | ลบ record **และลบไฟล์จริงบน disk ด้วย** |

## พฤติกรรมการลบ (ต่างจาก Frame)

`frameCarImages.service.ts` → `remove()` **ลบไฟล์จริงบน disk พร้อม DB row เสมอ** (ไม่ใช่ block+warn แบบ Frame เพราะที่นี่ไม่มีตารางลูกอ้างอิงต่อ):

1. หา record จาก `fciId`, ถ้าไม่เจอ throw `NotFoundException`
2. `fsPromis.unlink(<pathMountDirUpload>/frame-car-images/<image>)` — ถ้าไฟล์หาไม่เจอบน disk (เช่นถูกลบไปแล้ว) จะ throw `NotFoundException` เช่นกัน (แปลว่า **ถ้าไฟล์หายจาก disk ไปก่อน จะลบ DB row ไม่ได้เลย** จนกว่าจะจัดการไฟล์ปัญหานี้ก่อน — เป็น edge case ที่ควรรู้ไว้)
3. ถ้าลบไฟล์สำเร็จ ค่อยลบ DB row

> เอกสารฝั่ง frontend (คนละ git repo — `sangthong-system-frontend`) แยกเก็บไว้ในเอกสารของ repo นั้นเอง ไม่รวมไว้ที่นี่
