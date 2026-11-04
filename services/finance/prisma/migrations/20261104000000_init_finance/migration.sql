-- CreateEnum
CREATE TYPE "PayableStatus" AS ENUM ('open', 'partial', 'paid', 'void');

-- CreateEnum
CREATE TYPE "PayMethod" AS ENUM ('cash', 'transfer', 'cheque');

-- CreateEnum
CREATE TYPE "SupplierCreditTopic" AS ENUM ('supplier_return', 'rebate', 'promo_claim', 'price_protection', 'other');

-- CreateEnum
CREATE TYPE "CreditStatus" AS ENUM ('received', 'partially_used', 'used', 'closed_short');

-- CreateEnum
CREATE TYPE "BudgetScope" AS ENUM ('all', 'supplier');

-- CreateEnum
CREATE TYPE "BudgetPeriod" AS ENUM ('day', 'week', 'month');

-- CreateTable
CREATE TABLE "payable" (
    "id" UUID NOT NULL,
    "supplier_id" UUID NOT NULL,
    "invoice_no" VARCHAR(60) NOT NULL,
    "invoice_date" DATE NOT NULL,
    "due_date" DATE NOT NULL,
    "po_no" VARCHAR(30),
    "grn_nos" TEXT[],
    "subtotal" DECIMAL(14,2) NOT NULL,
    "cash_disc" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "vat" DECIMAL(14,2) NOT NULL,
    "total" DECIMAL(14,2) NOT NULL,
    "status" "PayableStatus" NOT NULL DEFAULT 'open',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "event_id" UUID,

    CONSTRAINT "payable_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment" (
    "id" UUID NOT NULL,
    "no" VARCHAR(30) NOT NULL,
    "supplier_id" UUID NOT NULL,
    "method" "PayMethod" NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "paid_at" TIMESTAMPTZ(6) NOT NULL,
    "paid_by" VARCHAR(100) NOT NULL,
    "note" TEXT,

    CONSTRAINT "payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_allocation" (
    "payment_id" UUID NOT NULL,
    "payable_id" UUID NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "payment_allocation_pkey" PRIMARY KEY ("payment_id","payable_id")
);

-- CreateTable
CREATE TABLE "supplier_credit" (
    "id" UUID NOT NULL,
    "supplier_id" UUID NOT NULL,
    "topic" "SupplierCreditTopic" NOT NULL,
    "supplier_cn_no" VARCHAR(60),
    "cn_date" DATE NOT NULL,
    "ref_type" VARCHAR(20),
    "ref_no" VARCHAR(60),
    "expected" DECIMAL(14,2),
    "amount" DECIMAL(14,2) NOT NULL,
    "vat" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "status" "CreditStatus" NOT NULL DEFAULT 'received',
    "short_reason" TEXT,
    "approved_by" VARCHAR(100),
    "created_by" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_credit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "credit_allocation" (
    "credit_id" UUID NOT NULL,
    "payable_id" UUID NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "by" VARCHAR(100) NOT NULL,

    CONSTRAINT "credit_allocation_pkey" PRIMARY KEY ("credit_id","payable_id")
);

-- CreateTable
CREATE TABLE "budget" (
    "id" UUID NOT NULL,
    "scope" "BudgetScope" NOT NULL,
    "supplier_id" UUID,
    "period" "BudgetPeriod" NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "effective_from" DATE NOT NULL,
    "updated_by" VARCHAR(100) NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "budget_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attachment" (
    "id" UUID NOT NULL,
    "entity_type" VARCHAR(40) NOT NULL,
    "entity_id" UUID NOT NULL,
    "kind" VARCHAR(40) NOT NULL,
    "storage_key" VARCHAR(300) NOT NULL,
    "content_type" VARCHAR(80) NOT NULL,
    "uploaded_by" VARCHAR(100) NOT NULL,
    "uploaded_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "retain_until" DATE NOT NULL,

    CONSTRAINT "attachment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doc_sequence" (
    "doc_type" VARCHAR(10) NOT NULL,
    "year" INTEGER NOT NULL,
    "last_no" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "doc_sequence_pkey" PRIMARY KEY ("doc_type","year")
);

-- CreateTable
CREATE TABLE "audit_log" (
    "id" BIGSERIAL NOT NULL,
    "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actor" VARCHAR(100) NOT NULL,
    "entity" VARCHAR(40) NOT NULL,
    "entity_ref" VARCHAR(60) NOT NULL,
    "action" VARCHAR(120) NOT NULL,
    "detail" JSONB,

    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "processed_event" (
    "event_id" UUID NOT NULL,
    "type" VARCHAR(60) NOT NULL,
    "processed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "processed_event_pkey" PRIMARY KEY ("event_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "payable_event_id_key" ON "payable"("event_id");

-- CreateIndex
CREATE INDEX "payable_due_date_idx" ON "payable"("due_date");

-- CreateIndex
CREATE UNIQUE INDEX "payable_supplier_id_invoice_no_key" ON "payable"("supplier_id", "invoice_no");

-- CreateIndex
CREATE UNIQUE INDEX "payment_no_key" ON "payment"("no");

-- CreateIndex
CREATE INDEX "attachment_entity_type_entity_id_idx" ON "attachment"("entity_type", "entity_id");

-- CreateIndex
CREATE INDEX "audit_log_entity_entity_ref_idx" ON "audit_log"("entity", "entity_ref");

-- AddForeignKey
ALTER TABLE "payment_allocation" ADD CONSTRAINT "payment_allocation_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_allocation" ADD CONSTRAINT "payment_allocation_payable_id_fkey" FOREIGN KEY ("payable_id") REFERENCES "payable"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_allocation" ADD CONSTRAINT "credit_allocation_credit_id_fkey" FOREIGN KEY ("credit_id") REFERENCES "supplier_credit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_allocation" ADD CONSTRAINT "credit_allocation_payable_id_fkey" FOREIGN KEY ("payable_id") REFERENCES "payable"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ประวัติทุกการกระทำแก้/ลบไม่ได้ (SRC-0055) — กันทั้งจาก service user และ owner
CREATE FUNCTION forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME; END $$;
CREATE TRIGGER audit_log_append_only BEFORE UPDATE OR DELETE ON "audit_log" FOR EACH ROW EXECUTE FUNCTION forbid_change();
