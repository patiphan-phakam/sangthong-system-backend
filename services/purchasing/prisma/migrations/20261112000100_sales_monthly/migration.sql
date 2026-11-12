-- ยอดขายรายเดือนต่อสินค้า (สำเนาจาก core) สำหรับจุดสั่งซื้อ
CREATE TABLE "sales_monthly" (
    "pro_id" VARCHAR(100) NOT NULL,
    "month" VARCHAR(7) NOT NULL,
    "qty_base" DECIMAL(16,3) NOT NULL,
    "amount" DECIMAL(16,2) NOT NULL,
    "synced_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "sales_monthly_pkey" PRIMARY KEY ("pro_id","month")
);
CREATE INDEX "sales_monthly_month_idx" ON "sales_monthly"("month");
