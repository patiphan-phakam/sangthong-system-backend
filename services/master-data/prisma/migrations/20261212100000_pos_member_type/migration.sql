-- ประเภทลูกค้า "สมาชิกหน้าร้าน" (สมัครที่หน้าขาย POS: ชื่อ + เบอร์)
INSERT INTO "customer_type" ("id", "code", "name") VALUES (gen_random_uuid(), 'POS_MEMBER', 'สมาชิกหน้าร้าน')
ON CONFLICT ("code") DO NOTHING;
