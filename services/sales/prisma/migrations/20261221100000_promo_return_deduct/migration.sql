-- ขั้นที่ 3 ของแถม (spec sales-promo 4B/5, 2026-12-10)
-- 1) เก็บเงื่อนไขโปร ณ ตอนขายไว้กับบิล (ใช้คิดตอนรับคืนว่ายังถึงเกณฑ์ไหม — โปรอาจถูกแก้ภายหลัง)
ALTER TABLE "sale_promotion" ADD COLUMN "rule" JSONB;
-- 2) รับคืนแล้วบิลไม่ถึงเกณฑ์โปร + ลูกค้าไม่คืนของแถม → หักมูลค่าของแถมตามทุนจากยอดคืน
ALTER TABLE "sale_return" ADD COLUMN "free_deduct" DECIMAL(12,2) NOT NULL DEFAULT 0;
ALTER TABLE "sale_return" ADD COLUMN "free_deduct_detail" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "sale_return" ADD CONSTRAINT "sale_return_free_deduct" CHECK ("free_deduct" >= 0);
CREATE INDEX "sale_line_promotion_id_idx" ON "sale_line"("promotion_id") WHERE "line_type" = 'free_gift';
