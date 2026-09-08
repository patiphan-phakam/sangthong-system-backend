# Feature: frameDetail

> ภาพรวมระบบดูที่ [`../../CLAUDE.md`](../../CLAUDE.md) — ไฟล์นี้คือรายละเอียดเฉพาะโมดูล `frameDetail` (ตรงกับโฟลเดอร์ `src/frameDetail`, เป็นลูกของ [frame](../frame/README.md))

Path: `services/core/src/frameDetail`

## คืออะไร

`FrameDetail` คือ join table ที่ผูก **บิล 1 ใบ (billId)** เข้ากับ **โครง 1 อัน (frameId)** พร้อมลำดับการจัดส่ง (`level`) และสถานะการเช็คหลายชั้น (ใช้แสดงในหน้า checklist ของโครง)

## Model (`libs/prisma/schema.prisma`, ตาราง `frame_detail`)

| field | ชนิด | หมายเหตุ |
|---|---|---|
| `fdId` | String (uuid) | unique key |
| `frameId` | String | FK → `frame.frameId` (`onDelete: NoAction`) |
| `billId` | String | อ้างอิงบิล (ไม่ใช่ FK ระดับ DB แค่เก็บ id) |
| `level` | Int? | ลำดับการจัดส่งในโครงนี้ |
| `status`, `checkStatus`, `readStatus` | String? | สถานะแยกกัน 3 ชั้น |
| `rowpri`, `rowsec`, `rowThree`, `rowFour`, `rowFive` | String? | ช่องเช็คลิสต์ย่อยหลายคอลัมน์ (ใช้ในหน้า read-check) |
| `remark` | String? | หมายเหตุ |
| `cusIdMembersoft` | String? | รหัสลูกค้าจากระบบ Membersoft ของบิลนั้น (denormalized ไว้เพื่อ query เร็วขึ้น) |

## Endpoints (`frameDetail.controller.ts`)

ทุก route มี `@UseGuards(AuthGuard)` (ต้อง login)

| Method | Path | หมายเหตุ |
|---|---|---|
| POST | `/api/frame-detail/createMany/:frameId` | ผูกบิลหลายใบเข้ากับโครงพร้อมกัน ตั้ง `level` ตามลำดับ array ที่ส่งมา, สถานะเริ่มต้นทุกอย่างเป็น `'NEW'` |
| POST | `/api/frame-detail` | สร้างทีละ record |
| GET | `/api/frame-detail` | list + pagination |
| GET | `/api/frame-detail/frame/:frameId` | **raw SQL** join กับตาราง `bill` คืนข้อมูลสำหรับหน้ารายการบิลในโครง (ดูหมายเหตุด้านล่าง) |
| GET | `/api/frame-detail/:fdId` | หา 1 record |
| PATCH | `/api/frame-detail/level` | อัปเดต `level` หลาย record พร้อมกัน (drag-and-drop reorder ที่หน้า frontend) |
| PATCH | `/api/frame-detail/:fdId` | แก้ไขทั่วไป |
| PATCH | `/api/frame-detail/:frameId/:cusIdMembersoft` | **raw SQL** อัปเดตช่องเช็คลิสต์ (`updateListCheck`) |
| PATCH | `/api/frame-detail/read-check/:frameId/:cusIdMembersoft` | **raw SQL** อัปเดต `readStatus` (`updateReadCheck`) |
| DELETE | `/api/frame-detail/:fdId` | ลบ (plain delete, ไม่มีตารางลูกอ้างอิงต่อ) |

## ⚠️ พบระหว่างทำงาน: SQL Injection ใน `updateListCheck` / `updateReadCheck` (ยังไม่ได้แก้)

`frameDetail.service.ts` สร้าง SQL string ด้วยการต่อ string ตรงๆ จาก input ที่ผู้ใช้ส่งมา (`frameId`, `cusIdMembersoft`, และค่าจาก `updateRoleDto` เช่น `rowpri`, `remark`, `readStatus`) แล้วรันผ่าน `this.prisma.$queryRaw(Prisma.raw(sql))` โดย**ไม่ escape หรือ parameterize ค่าเหล่านี้เลย**

```ts
const sql = `
  UPDATE frame_detail
  SET rowpri = ${rowpri !== undefined ? `'${rowpri}'` : 'NULL'}, ...
  WHERE frame_detail.frame_id = '${frameId}';
`;
return await this.FrameDetailRepo.sql(sql);
```

ถ้าค่าที่ส่งมามีเครื่องหมาย `'` หรือ SQL syntax แทรกอยู่ จะเปลี่ยนความหมายของ query ได้ (SQL Injection) — เป็น**โค้ดเดิมที่มีอยู่ก่อนแล้ว** บันทึกไว้เป็น known issue เพราะเชื่อมกับ production DB จริง **ผู้ใช้รับทราบแล้วและตัดสินใจว่ายังไม่ต้องแก้ตอนนี้** (2026-09-05) — ถ้าจะแก้ในอนาคตควรเปลี่ยนเป็น parameterized query (`Prisma.sql` tagged template) แต่ต้องขอความเห็นชอบก่อนทุกครั้งเพราะเป็นการเปลี่ยน behavior ของ endpoint ที่ใช้งานจริงอยู่

> เอกสารฝั่ง frontend (คนละ git repo — `sangthong-system-frontend`) แยกเก็บไว้ในเอกสารของ repo นั้นเอง ไม่รวมไว้ที่นี่
