-- แก้ใบรับหลังบันทึก (เฉพาะตอนรอตรวจ) + ประวัติการแก้
ALTER TABLE "goods_receipt" ADD COLUMN "edit_count" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "goods_receipt" ADD COLUMN "edited_by" VARCHAR(100);
ALTER TABLE "goods_receipt" ADD COLUMN "edited_at" TIMESTAMPTZ(6);

CREATE TABLE "goods_receipt_edit" (
    "id" UUID NOT NULL,
    "receipt_id" UUID NOT NULL,
    "no" INTEGER NOT NULL,
    "by" VARCHAR(100) NOT NULL,
    "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reason" TEXT NOT NULL,
    "changes" TEXT[],
    "before" JSONB NOT NULL,
    "after" JSONB NOT NULL,
    CONSTRAINT "goods_receipt_edit_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "goods_receipt_edit_receipt_id_no_key" ON "goods_receipt_edit"("receipt_id", "no");
ALTER TABLE "goods_receipt_edit" ADD CONSTRAINT "goods_receipt_edit_receipt_id_fkey" FOREIGN KEY ("receipt_id") REFERENCES "goods_receipt"("id") ON DELETE CASCADE ON UPDATE CASCADE;
