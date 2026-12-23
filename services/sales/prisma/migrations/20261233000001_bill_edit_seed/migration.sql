-- ใบเพิ่มหนี้ (แก้ไขบิล VAT ยอดเพิ่ม) — ทุกสาขา รันต่อสาขา รีเซ็ตรายเดือน เช่น DN6912-0001 · ยอดลด ใช้ชุดใบลดหนี้เดิม (VOID_NOTE)
INSERT INTO "doc_series" ("id", "branch_id", "doc_type", "pattern", "scope", "reset", "created_by")
SELECT gen_random_uuid(), b."id", 'DEBIT_NOTE', 'DN{BB}{MM}-{SEQ:4}', 'branch', 'month', 'system'
FROM "branch" b
WHERE NOT EXISTS (SELECT 1 FROM "doc_series" s WHERE s."branch_id" = b."id" AND s."doc_type" = 'DEBIT_NOTE' AND s."active");
