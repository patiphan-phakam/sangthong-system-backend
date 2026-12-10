-- การขายของสินค้า (spec sales-promo 4B, 2026-12-10): ขายปกติ / ของแถมเท่านั้น / ไม่ขาย — สต๊อกนับปกติทุกแบบ
CREATE TYPE "SaleMode" AS ENUM ('normal', 'freebie_only', 'not_for_sale');
ALTER TABLE "product" ADD COLUMN "sale_mode" "SaleMode" NOT NULL DEFAULT 'normal';
CREATE INDEX "product_sale_mode_idx" ON "product" ("sale_mode") WHERE "sale_mode" <> 'normal';
