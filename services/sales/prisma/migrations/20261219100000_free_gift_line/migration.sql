-- บรรทัดของแถม (spec sales-promo 4B, 2026-12-10): ราคา 0 ตัดสต๊อกปกติ, อ้างโปร (ภายหลัง) หรือแถมนอกโปรพร้อมเหตุผล
CREATE TYPE "SaleLineType" AS ENUM ('normal', 'free_gift');
ALTER TABLE "sale_line"
  ADD COLUMN "line_type" "SaleLineType" NOT NULL DEFAULT 'normal',
  ADD COLUMN "promotion_id" UUID,
  ADD COLUMN "auto_applied" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "free_reason" VARCHAR(300);
ALTER TABLE "sale_line" ADD CONSTRAINT "sale_line_free_zero" CHECK ("line_type" <> 'free_gift' OR ("unit_price" = 0 AND "discount_per_unit" = 0 AND "line_total" = 0));
CREATE INDEX "sale_line_free_idx" ON "sale_line" ("promotion_id") WHERE "line_type" = 'free_gift';
