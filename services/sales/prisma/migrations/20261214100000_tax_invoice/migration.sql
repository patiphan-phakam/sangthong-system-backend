-- ใบกำกับภาษีเต็มรูป + ปัดเศษเงินสด
-- CreateEnum
CREATE TYPE "TaxInvoiceStatus" AS ENUM ('issued', 'voided');

-- AlterEnum
ALTER TYPE "DocType" ADD VALUE 'TAX_INVOICE_FULL';

-- AlterTable
ALTER TABLE "sale" ADD COLUMN     "rounding" DECIMAL(12,2) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "tax_invoice" (
    "id" UUID NOT NULL,
    "sale_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "doc_no" VARCHAR(40) NOT NULL,
    "series_id" UUID NOT NULL,
    "status" "TaxInvoiceStatus" NOT NULL DEFAULT 'issued',
    "customer_id" UUID,
    "buyer_name" VARCHAR(250) NOT NULL,
    "buyer_tax_id" VARCHAR(13),
    "buyer_branch_no" VARCHAR(5),
    "buyer_address" VARCHAR(500) NOT NULL,
    "issued_by" VARCHAR(100) NOT NULL,
    "issued_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voided_by" VARCHAR(100),
    "voided_at" TIMESTAMPTZ(6),
    "void_reason" VARCHAR(300),

    CONSTRAINT "tax_invoice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "tax_invoice_sale_id_idx" ON "tax_invoice"("sale_id");

-- CreateIndex
CREATE INDEX "tax_invoice_issued_at_idx" ON "tax_invoice"("issued_at");

-- CreateIndex
CREATE UNIQUE INDEX "tax_invoice_branch_id_doc_no_key" ON "tax_invoice"("branch_id", "doc_no");

-- AddForeignKey
ALTER TABLE "tax_invoice" ADD CONSTRAINT "tax_invoice_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ใบเต็มรูปที่ใช้อยู่ได้ 1 ใบต่อบิล
CREATE UNIQUE INDEX "tax_invoice_issued_one" ON "tax_invoice" ("sale_id") WHERE "status" = 'issued';
ALTER TABLE "tax_invoice" ADD CONSTRAINT "tax_invoice_buyer_tax_id_fmt" CHECK ("buyer_tax_id" IS NULL OR "buyer_tax_id" ~ '^[0-9]{13}$');
ALTER TABLE "tax_invoice" ADD CONSTRAINT "tax_invoice_buyer_branch_fmt" CHECK ("buyer_branch_no" IS NULL OR "buyer_branch_no" ~ '^[0-9]{5}$');

-- ห้ามลบ ห้ามแก้ — เปลี่ยนได้ทางเดียว issued → voided (เติมข้อมูลการยกเลิก)
CREATE FUNCTION tax_invoice_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'tax_invoice % cannot be deleted', OLD."doc_no"; END IF;
  IF OLD."status" = 'voided' THEN RAISE EXCEPTION 'tax_invoice % is voided — read-only', OLD."doc_no"; END IF;
  IF NEW."status" <> 'voided' OR NEW."doc_no" <> OLD."doc_no" OR NEW."sale_id" <> OLD."sale_id" OR NEW."buyer_name" <> OLD."buyer_name"
     OR NEW."buyer_tax_id" IS DISTINCT FROM OLD."buyer_tax_id" OR NEW."buyer_branch_no" IS DISTINCT FROM OLD."buyer_branch_no"
     OR NEW."buyer_address" <> OLD."buyer_address" OR NEW."issued_at" <> OLD."issued_at" THEN
    RAISE EXCEPTION 'tax_invoice % — only void is allowed', OLD."doc_no";
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER tax_invoice_lock BEFORE UPDATE OR DELETE ON "tax_invoice" FOR EACH ROW EXECUTE FUNCTION tax_invoice_guard();

-- บิลที่ชำระแล้ว: เพิ่มห้ามแก้ยอดปัดเศษ
CREATE OR REPLACE FUNCTION sale_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."status" <> 'held' THEN RAISE EXCEPTION 'sale % is % — cannot delete', OLD."doc_no", OLD."status"; END IF;
    RETURN OLD;
  END IF;
  IF OLD."status" = 'voided' THEN RAISE EXCEPTION 'sale % is voided — read-only', OLD."doc_no"; END IF;
  IF OLD."status" = 'paid' THEN
    IF NEW."status" <> 'voided'
       OR NEW."doc_no" IS DISTINCT FROM OLD."doc_no" OR NEW."total" <> OLD."total" OR NEW."vat_amount" <> OLD."vat_amount"
       OR NEW."items_total" <> OLD."items_total" OR NEW."bill_discount" <> OLD."bill_discount" OR NEW."paid_at" IS DISTINCT FROM OLD."paid_at"
       OR NEW."customer_id" IS DISTINCT FROM OLD."customer_id" OR NEW."seller" <> OLD."seller" OR NEW."rounding" <> OLD."rounding" THEN
      RAISE EXCEPTION 'sale % is paid — only void is allowed', OLD."doc_no";
    END IF;
  END IF;
  RETURN NEW;
END $$;
