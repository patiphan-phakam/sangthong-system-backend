-- AlterTable
ALTER TABLE "sale" ADD COLUMN     "points_discount" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "points_earned" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "points_redeemed" DECIMAL(12,2) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "loyalty_program" (
    "id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "earn_per_baht" DECIMAL(12,2) NOT NULL,
    "rounding" VARCHAR(10) NOT NULL DEFAULT 'floor',
    "redeem_value" DECIMAL(12,4) NOT NULL,
    "redeem_min" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "redeem_max_pct" DECIMAL(5,2) NOT NULL DEFAULT 100,
    "expiry_mode" VARCHAR(10) NOT NULL DEFAULT 'never',
    "expiry_months" INTEGER,
    "eligible_types" JSONB,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "updated_by" VARCHAR(100),

    CONSTRAINT "loyalty_program_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loyalty_rule" (
    "id" UUID NOT NULL,
    "program_id" UUID NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "target" VARCHAR(10) NOT NULL,
    "cond" JSONB NOT NULL DEFAULT '{}',
    "op" VARCHAR(10) NOT NULL,
    "value" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "stop" BOOLEAN NOT NULL DEFAULT false,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "updated_by" VARCHAR(100),

    CONSTRAINT "loyalty_rule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loyalty_lot" (
    "id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "earned_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6),
    "points" DECIMAL(12,2) NOT NULL,
    "remaining" DECIMAL(12,2) NOT NULL,
    "sale_id" UUID,

    CONSTRAINT "loyalty_lot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loyalty_ledger" (
    "id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "kind" VARCHAR(20) NOT NULL,
    "points" DECIMAL(12,2) NOT NULL,
    "sale_id" UUID,
    "doc_no" VARCHAR(40),
    "lot_id" UUID,
    "uses" JSONB,
    "reason" VARCHAR(300),
    "by" VARCHAR(100) NOT NULL,
    "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "loyalty_ledger_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_health" (
    "customer_id" UUID NOT NULL,
    "allergies" JSONB NOT NULL DEFAULT '[]',
    "conditions" JSONB NOT NULL DEFAULT '[]',
    "note" VARCHAR(1000),
    "consent_at" TIMESTAMPTZ(6),
    "consent_by" VARCHAR(100),
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "updated_by" VARCHAR(100) NOT NULL,

    CONSTRAINT "customer_health_pkey" PRIMARY KEY ("customer_id")
);

-- CreateIndex
CREATE INDEX "loyalty_rule_program_id_sort_order_idx" ON "loyalty_rule"("program_id", "sort_order");

-- CreateIndex
CREATE INDEX "loyalty_lot_customer_id_remaining_idx" ON "loyalty_lot"("customer_id", "remaining");

-- CreateIndex
CREATE INDEX "loyalty_ledger_customer_id_at_idx" ON "loyalty_ledger"("customer_id", "at");

-- CreateIndex
CREATE INDEX "loyalty_ledger_sale_id_idx" ON "loyalty_ledger"("sale_id");

-- AddForeignKey
ALTER TABLE "loyalty_rule" ADD CONSTRAINT "loyalty_rule_program_id_fkey" FOREIGN KEY ("program_id") REFERENCES "loyalty_program"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- สมุดแต้มแก้/ลบไม่ได้
CREATE TRIGGER loyalty_ledger_append_only BEFORE UPDATE OR DELETE ON "loyalty_ledger" FOR EACH ROW EXECUTE FUNCTION forbid_change();
