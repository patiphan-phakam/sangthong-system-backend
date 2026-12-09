-- โปรแกรมแต้มเริ่มต้น (แก้ได้ที่ตั้งค่าหน้าร้าน > แต้มสะสม): 25 บาท = 1 แต้ม (ปัดลง), 1 แต้ม = 0.25 บาท, ใช้ขั้นต่ำ 100 แต้ม, ไม่หมดอายุ
INSERT INTO "loyalty_program" ("id", "name", "active", "earn_per_baht", "rounding", "redeem_value", "redeem_min", "redeem_max_pct", "expiry_mode", "updated_at", "updated_by")
VALUES (gen_random_uuid(), 'แต้มสมาชิกหน้าร้าน', true, 25, 'floor', 0.25, 100, 100, 'never', now(), 'system');
