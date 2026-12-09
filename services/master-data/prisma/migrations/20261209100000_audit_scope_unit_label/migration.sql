-- 1) ประวัติการทำงาน: ผูกกับ "เจ้าของเรื่อง" เพื่อดูประวัติรวมของสินค้า/ลูกค้า/ผู้ขายได้ในที่เดียว
--    (เช่น แก้หน่วย/บาร์โค้ด/ราคา → scope = PRODUCT ของสินค้านั้น) — แถวเก่าใช้ entity/entity_ref เป็น scope
ALTER TABLE "audit_log" ADD COLUMN "scope" VARCHAR(40);
ALTER TABLE "audit_log" ADD COLUMN "scope_ref" VARCHAR(60);
-- trigger append-only กัน UPDATE → ปิดชั่วคราวเฉพาะตอนเติมค่าเริ่มต้นของแถวเก่าใน migration นี้
ALTER TABLE "audit_log" DISABLE TRIGGER audit_log_append_only;
UPDATE "audit_log" SET "scope" = "entity", "scope_ref" = "entity_ref" WHERE "scope" IS NULL;
ALTER TABLE "audit_log" ENABLE TRIGGER audit_log_append_only;
CREATE INDEX "audit_log_scope_idx" ON "audit_log" ("scope", "scope_ref", "at" DESC);
CREATE INDEX "audit_log_actor_idx" ON "audit_log" ("actor", "at" DESC);
CREATE INDEX "audit_log_at_idx" ON "audit_log" ("at" DESC);

-- 2) ชื่อเรียกหน่วยเฉพาะสินค้า (ลัง/กล่องของแต่ละยี่ห้อไม่เหมือนกัน เช่น "ลังใหญ่ 24 โหล")
ALTER TABLE "product_unit" ADD COLUMN "label" VARCHAR(60);
