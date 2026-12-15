# services/core — feature docs

เอกสารในโฟลเดอร์นี้จัดโครงสร้าง**ตรงกับ `src/` เป๊ะๆ** — 1 โมดูลใน `src/<ชื่อ>` คู่กับ 1 โฟลเดอร์ `docs/<ชื่อ>/README.md` เดียวกัน เพื่อให้หาเจอง่าย ไม่ต้องเดาว่าเอกสารของโมดูลไหนอยู่ไฟล์ไหน

ภาพรวมทั้งระบบ (สถาปัตยกรรม, กฎ prod DB, dev commands) ดูที่ [`../CLAUDE.md`](../CLAUDE.md) ก่อน แล้วค่อยไล่อ่านโมดูลที่เกี่ยวข้องด้านล่าง

## โมดูลที่มีเอกสารแล้ว

กลุ่ม Frame (ระบบขึ้นโครง):

- [frame](frame/README.md) — ตัวโครงหลัก, กฎการลบ (cascade + บล็อกถ้ายืนยันเข้าสายขนส่งแล้ว)
- [frameDetail](frameDetail/README.md) — บิลที่ผูกกับโครง + ⚠️ known issue SQL injection (รับทราบแล้ว ยังไม่แก้)
- [frameCarImages](frameCarImages/README.md) — รูปรถที่แนบกับโครง
- [frameBillImages](frameBillImages/README.md) — รูปบิลที่แนบกับโครง

กลุ่มสายขนส่ง:

- [TransportationLineCustomer](TransportationLineCustomer/README.md) — ลูกค้าในสายขนส่ง + ค้นหาบิลสำหรับสร้างโครง (กรองวันที่ด้วย `coalesce(bill_date, create_at)`)

กลุ่มรูปภาพประกอบบิล:

- [billCheckImages](billCheckImages/README.md) — รูปที่แนบกับขั้นตอนเช็คบิล, มีปุ่มถ่ายรูปแบบ `getUserMedia` จริง (ใช้ได้ทั้งคอม/มือถือ)
- [billPackImages](billPackImages/README.md) — รูปที่แนบกับขั้นตอนแพ็คบิล (ไฟล์คู่แฝด billCheckImages)

## โมดูลที่ยังไม่มีเอกสาร

ที่เหลือใน `src/` (bill, billCheck, billPack, billLog, billLogAction, billSummary, billSummaryPriceDaily, billUnitDetail, billWithdraw, car, carActivity, driver, customer, auth, access, cronjob, TransportLog, ...) — ยังไม่ได้เขียน อ่านจากโค้ดตรงๆ ไปก่อน

## กติกาเพิ่มเอกสารใหม่

1. สร้างโฟลเดอร์ `docs/<ชื่อโมดูล>/` ให้ชื่อตรงกับ `src/<ชื่อโมดูล>/` เป๊ะ
2. ใส่ไฟล์ `README.md` ในนั้น
3. เพิ่มลิงก์ในหัวข้อ "โมดูลที่มีเอกสารแล้ว" ของไฟล์นี้ และย้ายชื่อออกจาก "โมดูลที่ยังไม่มีเอกสาร"
4. ถ้าเปลี่ยนโค้ดของโมดูลนั้นในอนาคต ต้องกลับมาอัปเดตไฟล์นี้ด้วย (ดู "กฎการดูแลเอกสาร" ใน root [`CLAUDE.md`](../../CLAUDE.md))
