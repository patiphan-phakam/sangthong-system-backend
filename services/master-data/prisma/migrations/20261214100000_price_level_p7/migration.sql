-- ระดับราคา 7 (MemberSoft/ecommerce มี order_price 7 = CUSPRICE7 "ราคา 7" — พี่แจ็คยืนยันให้เพิ่ม 2026-12-10)
INSERT INTO "price_level" ("id", "code", "name", "sort", "price_includes_vat") VALUES (gen_random_uuid(), 'P7', 'ราคา 7', 7, true)
ON CONFLICT ("code") DO NOTHING;
