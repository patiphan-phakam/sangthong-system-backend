-- เลขที่ใบส่งสินค้า: รันต่อสาขา รีเซ็ตรายเดือน เช่น DO6912-00001 (แก้รูปแบบได้ที่หน้าตั้งค่า)
INSERT INTO "doc_series" ("id", "branch_id", "doc_type", "pattern", "scope", "reset", "created_by")
SELECT gen_random_uuid(), b."id", 'DELIVERY_NOTE', 'DO{BB}{MM}-{SEQ:5}', 'branch', 'month', 'system'
FROM "branch" b
WHERE NOT EXISTS (SELECT 1 FROM "doc_series" d WHERE d."branch_id" = b."id" AND d."doc_type" = 'DELIVERY_NOTE' AND d."active");
