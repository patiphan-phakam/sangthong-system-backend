-- ขายเชื่อหน้าร้าน (VAL-0021 R20-P3): ช่องทางชำระชนิด credit = ลงบัญชีลูกหนี้ (ไม่รับเงิน ไม่เข้าลิ้นชัก)
-- แยก migration: ค่า enum ใหม่ใช้ใน transaction เดียวกับที่เพิ่มไม่ได้
ALTER TYPE "PaymentKind" ADD VALUE IF NOT EXISTS 'credit';
