-- การจัดส่งของบิล (SRC-0115, 2026-12-25) — ค่าในรายการค่าตั้ง delivery_methods (เพิ่ม/ลดได้ที่ตั้งค่า POS)
ALTER TABLE "sale" ADD COLUMN "delivery_method" VARCHAR(40);
