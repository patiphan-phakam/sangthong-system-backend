-- เลขที่ใบกำกับภาษีเต็มรูป: รันต่อสาขา รีเซ็ตรายเดือน เช่น INV6912-00001 (แก้รูปแบบได้ที่หน้าตั้งค่า)
-- แยก migration จากตอนเพิ่มค่า enum (PostgreSQL ห้ามใช้ค่า enum ใหม่ใน transaction เดียวกับที่เพิ่ม)
INSERT INTO "doc_series" ("id", "branch_id", "doc_type", "pattern", "scope", "reset", "created_by")
SELECT gen_random_uuid(), b."id", 'TAX_INVOICE_FULL', 'INV{BB}{MM}-{SEQ:5}', 'branch', 'month', 'system'
FROM "branch" b
WHERE NOT EXISTS (SELECT 1 FROM "doc_series" d WHERE d."branch_id" = b."id" AND d."doc_type" = 'TAX_INVOICE_FULL' AND d."active");
