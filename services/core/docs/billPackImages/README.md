# Feature: billPackImages

> ภาพรวมระบบดูที่ [`../../CLAUDE.md`](../../CLAUDE.md) — โครงสร้างและพฤติกรรมเหมือน [billCheckImages](../billCheckImages/README.md) เกือบทุกประการ ต่างกันแค่ผูกกับ "แพ็ค" (BillPack) แทน "เช็ค" (BillCheck)

Path: `services/core/src/billPackImages`

## คืออะไร

เก็บรูปถ่ายที่แนบกับขั้นตอน "แพ็คบิล" (BillPack) — เช่นรูปหลักฐานตอนแพ็คของ 1 บิลแพ็คมีได้หลายรูป

## Model (`libs/prisma/schema.prisma`, ตาราง `bill_pack_images`)

| field | ชนิด | หมายเหตุ |
|---|---|---|
| `bpiId` | String (uuid) | unique key |
| `billPackId` | String | FK → `BillPack.billPackId` (`onDelete: NoAction`) |
| `image` | String? | ชื่อไฟล์เท่านั้น — ไฟล์จริงอยู่ที่ `<pathMountDirUploadBill>/pack/<image>` |

## Endpoints (`BillPackImage.controller.ts`, path `/api/bill-pack-images`)

โครงสร้าง endpoint เหมือน [billCheckImages](../billCheckImages/README.md) (หัวข้อ "Endpoints") ทุกประการ (POST `/upload/:billCheckId`, GET `/`, GET `/:bpiId`, GET `/bill/:billPackId`, GET `/driver-detail/:frameid/:cusidmembersoft`, PATCH `/:bpiId`, DELETE `/:bpiId`) — ต่างกันแค่ path prefix (`/api/bill-pack-images`) และ FK เป็น `billPackId`

⚠️ พารามิเตอร์ของ route อัปโหลดชื่อ `:billCheckId` เหมือนกันทั้งที่เป็นโมดูล pack (โค้ดคัดลอกมาจาก billCheckImages แล้วไม่ได้เปลี่ยนชื่อ param) — เป็นแค่ชื่อตัวแปรใน route ไม่กระทบ logic เพราะรับเป็น path param ตัวแรกเสมอ แต่ทำให้อ่านโค้ดสับสนได้

## พฤติกรรมการลบ

เหมือน [billCheckImages](../billCheckImages/README.md#พฤติกรรมการลบ) — ลบแค่ DB row ไม่ลบไฟล์จริงบน disk

> เอกสารฝั่ง frontend (คนละ git repo — `sangthong-system-frontend`) แยกเก็บไว้ในเอกสารของ repo นั้นเอง ไม่รวมไว้ที่นี่
