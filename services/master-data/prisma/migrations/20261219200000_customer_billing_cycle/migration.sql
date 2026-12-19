-- ลูกหนี้ R16-A2 (VAL-0016): ร้านวางบิลรายเดือน = ครบกำหนดสิ้นเดือนของบิล + เครดิต
CREATE TYPE "BillingCycle" AS ENUM ('per_bill', 'monthly');
ALTER TABLE "customer_credit" ADD COLUMN "billing_cycle" "BillingCycle" NOT NULL DEFAULT 'per_bill';
ALTER TABLE "customer_credit" ADD COLUMN "billing_day" INTEGER;
ALTER TABLE "customer_credit" ADD CONSTRAINT "customer_credit_billing_day_chk" CHECK ("billing_day" IS NULL OR ("billing_day" BETWEEN 1 AND 31));
