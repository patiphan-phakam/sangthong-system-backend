-- ช่องทาง "ลงบัญชี (ขายเชื่อ)" — เฉพาะลูกค้าที่มีเครดิต ตรวจวงเงินกับลูกหนี้ (finance) ตอนชำระ
INSERT INTO "payment_method" ("id", "code", "name", "kind", "needs_ref", "sort_order")
SELECT gen_random_uuid(), 'CREDIT', 'ลงบัญชี (ขายเชื่อ)', 'credit', false, 90
WHERE NOT EXISTS (SELECT 1 FROM "payment_method" WHERE "code" = 'CREDIT');
