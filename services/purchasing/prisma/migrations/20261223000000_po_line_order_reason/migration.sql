-- เหตุผลที่สั่งต่างจากจำนวนแนะนำ (โดยเฉพาะสั่งเกิน) เก็บแยกจากหมายเหตุ เพื่อย้อนดูรอบก่อนได้ และไม่หลุดไปเอกสารผู้ขาย
ALTER TABLE "po_line" ADD COLUMN "suggested_base" DECIMAL(14,3);
ALTER TABLE "po_line" ADD COLUMN "cover_after" DECIMAL(8,1);
ALTER TABLE "po_line" ADD COLUMN "order_reason" TEXT;

-- ข้อมูลเดิมเก็บรวมใน note รูปแบบ "ต่างจากแนะนำ (3 → 4): เหตุผล" → แยกออกมา
UPDATE "po_line" l
SET "suggested_base" = replace(m.g[2], ',', '')::numeric * l."unit_num", "order_reason" = m.g[4], "note" = NULL
FROM (SELECT "id", regexp_match("note", '^(ต่างจากแนะนำ|Differs from suggestion) \(([0-9][0-9,.]*) → ([0-9][0-9,.]*)\): (.*)$') AS g FROM "po_line" WHERE "note" IS NOT NULL) m
WHERE m."id" = l."id" AND m.g IS NOT NULL;
