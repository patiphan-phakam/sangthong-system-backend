# Feature: frameBillImages

> ภาพรวมระบบดูที่ [`../../CLAUDE.md`](../../CLAUDE.md) — ไฟล์นี้คือรายละเอียดเฉพาะโมดูล `frameBillImages` (ตรงกับโฟลเดอร์ `src/frameBillImages`, เป็นลูกของ [frame](../frame/README.md))

Path: `services/core/src/frameBillImages`

## คืออะไร

เก็บรูปถ่ายบิล (เช่น หลักฐานการส่งของ) ที่แนบไว้กับ **บิลใบใดใบหนึ่งภายในโครง** — ต่างจาก [frameCarImages](../frameCarImages/README.md) ตรงที่ผูกกับทั้ง `frameId` และ `billId` (ไม่ใช่แค่โครงเฉยๆ)

## Model (`libs/prisma/schema.prisma`, ตาราง `frame_bill_images`)

| field | ชนิด | หมายเหตุ |
|---|---|---|
| `fbiId` | String (uuid) | unique key |
| `frameId` | String | FK → `frame.frameId` (`onDelete: NoAction`) |
| `billId` | String | รหัสบิล (ไม่ใช่ FK ระดับ DB) |
| `fdId` | String | อ้างอิง [FrameDetail](../frameDetail/README.md).fdId แบบ **plain string เท่านั้น ไม่ใช่ FK จริง** (ไม่มี `@relation`) — อย่าคาดหวังว่า DB จะบังคับความถูกต้องของค่านี้ให้ |
| `image` | String | ชื่อไฟล์เท่านั้น — ไฟล์จริงอยู่ที่ `<pathMountDirUpload>/frame-bill-images/<image>` |

## Endpoints (`frameBillImages.controller.ts`)

| Method | Path | หมายเหตุ |
|---|---|---|
| POST | `/api/frame-bill-images` | สร้าง record ตรงๆ |
| POST | `/api/frame-bill-images/upload/:frameId/:billId` | อัปโหลดไฟล์จริง (multipart, field `file`, 1 ไฟล์) — รับ `fdId` จาก body เพิ่มเติม (optional, default `''`) |
| GET | `/api/frame-bill-images` | list + pagination |
| GET | `/api/frame-bill-images/:frameId/:billId` | หารูปของบิลนี้ในโครงนี้ |
| GET | `/api/frame-bill-images/frame/:frameId` | รูปทั้งหมดของโครง (ทุกบิล) |
| GET | `/api/frame-bill-images/:fbiId` | หา 1 record |
| PATCH | `/api/frame-bill-images/:fbiId` | แก้ไข |
| DELETE | `/api/frame-bill-images/:fbiId` | ลบ record **และลบไฟล์จริงบน disk ด้วย** (logic เดียวกับ frameCarImages) |

## พฤติกรรมการลบ

เหมือนกับ [frameCarImages](../frameCarImages/README.md#พฤติกรรมการลบ-ต่างจาก-frame) ทุกประการ: ลบไฟล์ก่อน (`fsPromis.unlink`) แล้วค่อยลบ DB row, ถ้าหาไฟล์ไม่เจอจะ throw `NotFoundException` และไม่ลบ DB row

> เอกสารฝั่ง frontend (คนละ git repo — `sangthong-system-frontend`) แยกเก็บไว้ในเอกสารของ repo นั้นเอง ไม่รวมไว้ที่นี่
