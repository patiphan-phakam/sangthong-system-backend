-- โปรที่ยกจาก MemberSoft (VAL-0028 R27-P1): ที่มา + รหัสอ้างอิง (นำเข้าซ้ำไม่สร้างซ้ำ) + เคยเปิดอยู่ใน MemberSoft
ALTER TABLE "promotion" ADD COLUMN "source" VARCHAR(20);
ALTER TABLE "promotion" ADD COLUMN "source_ref" VARCHAR(80);
ALTER TABLE "promotion" ADD COLUMN "legacy_active" BOOLEAN NOT NULL DEFAULT false;
CREATE UNIQUE INDEX "promotion_source_ref_key" ON "promotion"("source_ref");
CREATE INDEX "promotion_source_legacy_active_status_idx" ON "promotion"("source", "legacy_active", "status");
