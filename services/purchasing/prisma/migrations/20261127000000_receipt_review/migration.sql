-- ตรวจใบรับตามหลัง (เกด) และอนุมัติราคาสูงกว่า PO (พี่แจ็ค) — ใบรับเดิมเป็น NULL = ไม่เข้าคิว
ALTER TABLE "goods_receipt"
  ADD COLUMN "review_status" VARCHAR(20),
  ADD COLUMN "checked_by" VARCHAR(100),
  ADD COLUMN "checked_at" TIMESTAMPTZ(6),
  ADD COLUMN "check_note" TEXT,
  ADD COLUMN "price_decided_by" VARCHAR(100),
  ADD COLUMN "price_decided_at" TIMESTAMPTZ(6),
  ADD COLUMN "price_note" TEXT;
CREATE INDEX "goods_receipt_review_status_idx" ON "goods_receipt"("review_status");
