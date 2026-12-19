-- ลูกหนี้ช่วงที่ 1 (AR-DESIGN-v1 / VAL-0016): หนี้รายบิล + รับเงิน 2 ขั้น (บันทึก → ยืนยัน) + ยอดตัด append-only
-- CreateEnum
CREATE TYPE "ArInvoiceStatus" AS ENUM ('open', 'partial', 'paid', 'void');

-- CreateEnum
CREATE TYPE "ArInvoiceKind" AS ENUM ('bill', 'credit');

-- CreateEnum
CREATE TYPE "ArReceiptMethod" AS ENUM ('cash_driver', 'transfer', 'cheque', 'cash_counter');

-- CreateEnum
CREATE TYPE "ArReceiptStatus" AS ENUM ('recorded', 'confirmed', 'rejected', 'cancelled', 'void');

-- CreateTable
CREATE TABLE "ar_invoice" (
    "id" UUID NOT NULL,
    "source" VARCHAR(20) NOT NULL,
    "source_ref" VARCHAR(100) NOT NULL,
    "kind" "ArInvoiceKind" NOT NULL DEFAULT 'bill',
    "doc_no" VARCHAR(60) NOT NULL,
    "customer_id" UUID,
    "customer_code" VARCHAR(30) NOT NULL,
    "legacy_code" VARCHAR(30),
    "customer_name" VARCHAR(250) NOT NULL,
    "sales_rep" VARCHAR(100),
    "channel" VARCHAR(20),
    "seller" VARCHAR(100),
    "bill_date" DATE NOT NULL,
    "due_date" DATE NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "original_amount" DECIMAL(14,2),
    "status" "ArInvoiceStatus" NOT NULL DEFAULT 'open',
    "note" TEXT,
    "event_id" VARCHAR(100),
    "created_by" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "void_reason" TEXT,

    CONSTRAINT "ar_invoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ar_receipt" (
    "id" UUID NOT NULL,
    "draft_no" VARCHAR(30) NOT NULL,
    "no" VARCHAR(30),
    "customer_id" UUID,
    "customer_code" VARCHAR(30) NOT NULL,
    "customer_name" VARCHAR(250) NOT NULL,
    "method" "ArReceiptMethod" NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "received_at" TIMESTAMPTZ(6) NOT NULL,
    "ref" VARCHAR(100),
    "cheque_bank" VARCHAR(100),
    "cheque_no" VARCHAR(30),
    "cheque_date" DATE,
    "note" TEXT,
    "plan" JSONB NOT NULL,
    "status" "ArReceiptStatus" NOT NULL DEFAULT 'recorded',
    "recorded_by" VARCHAR(100) NOT NULL,
    "recorded_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "confirmed_by" VARCHAR(100),
    "confirmed_at" TIMESTAMPTZ(6),
    "reject_reason" TEXT,
    "void_reason" TEXT,
    "voided_by" VARCHAR(100),
    "voided_at" TIMESTAMPTZ(6),

    CONSTRAINT "ar_receipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ar_allocation" (
    "id" UUID NOT NULL,
    "receipt_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "reverses_id" UUID,
    "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "by" VARCHAR(100) NOT NULL,

    CONSTRAINT "ar_allocation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ar_invoice_event_id_key" ON "ar_invoice"("event_id");

-- CreateIndex
CREATE INDEX "ar_invoice_customer_code_status_idx" ON "ar_invoice"("customer_code", "status");

-- CreateIndex
CREATE INDEX "ar_invoice_due_date_idx" ON "ar_invoice"("due_date");

-- CreateIndex
CREATE UNIQUE INDEX "ar_invoice_source_source_ref_key" ON "ar_invoice"("source", "source_ref");

-- CreateIndex
CREATE UNIQUE INDEX "ar_receipt_draft_no_key" ON "ar_receipt"("draft_no");

-- CreateIndex
CREATE UNIQUE INDEX "ar_receipt_no_key" ON "ar_receipt"("no");

-- CreateIndex
CREATE INDEX "ar_receipt_customer_code_idx" ON "ar_receipt"("customer_code");

-- CreateIndex
CREATE INDEX "ar_receipt_status_idx" ON "ar_receipt"("status");

-- CreateIndex
CREATE UNIQUE INDEX "ar_allocation_reverses_id_key" ON "ar_allocation"("reverses_id");

-- CreateIndex
CREATE INDEX "ar_allocation_invoice_id_idx" ON "ar_allocation"("invoice_id");

-- AddForeignKey
ALTER TABLE "ar_allocation" ADD CONSTRAINT "ar_allocation_receipt_id_fkey" FOREIGN KEY ("receipt_id") REFERENCES "ar_receipt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ar_allocation" ADD CONSTRAINT "ar_allocation_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "ar_invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------- กฎที่ DB บังคับ ----------
ALTER TABLE "ar_invoice" ADD CONSTRAINT "ar_invoice_amount_chk" CHECK ("amount" > 0);
ALTER TABLE "ar_invoice" ADD CONSTRAINT "ar_invoice_due_chk" CHECK ("due_date" >= "bill_date");
ALTER TABLE "ar_receipt" ADD CONSTRAINT "ar_receipt_amount_chk" CHECK ("amount" > 0);
-- คนยืนยันเงินเข้าต้องไม่ใช่คนบันทึก (R16-A3)
ALTER TABLE "ar_receipt" ADD CONSTRAINT "ar_receipt_confirmer_chk" CHECK ("confirmed_by" IS NULL OR "confirmed_by" <> "recorded_by");
ALTER TABLE "ar_receipt" ADD CONSTRAINT "ar_receipt_confirmed_chk" CHECK ("status" NOT IN ('confirmed', 'void') OR ("no" IS NOT NULL AND "confirmed_by" IS NOT NULL));
ALTER TABLE "ar_receipt" ADD CONSTRAINT "ar_receipt_reject_chk" CHECK ("status" <> 'rejected' OR "reject_reason" IS NOT NULL);
ALTER TABLE "ar_receipt" ADD CONSTRAINT "ar_receipt_void_chk" CHECK ("status" <> 'void' OR ("void_reason" IS NOT NULL AND "voided_by" IS NOT NULL));
ALTER TABLE "ar_allocation" ADD CONSTRAINT "ar_allocation_amount_chk" CHECK ("amount" <> 0 AND (("reverses_id" IS NULL) = ("amount" > 0)));

-- ยอดตัดเพิ่มได้อย่างเดียว
CREATE TRIGGER ar_allocation_append_only BEFORE UPDATE OR DELETE ON "ar_allocation" FOR EACH ROW EXECUTE FUNCTION forbid_change();

-- หนี้: ลบไม่ได้ · แก้ได้เฉพาะสถานะ/เหตุผลยกเลิก/ผู้ดูแลร้าน (ข้อมูลหลักเปลี่ยน) · void แล้วแก้ไม่ได้
CREATE FUNCTION ar_invoice_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'ar_invoice ลบไม่ได้'; END IF;
  IF OLD.status = 'void' THEN RAISE EXCEPTION 'หนี้ที่ยกเลิกแล้วแก้ไม่ได้'; END IF;
  IF (NEW.source, NEW.source_ref, NEW.kind, NEW.doc_no, NEW.customer_code, NEW.bill_date, NEW.due_date, NEW.amount, NEW.created_by, NEW.created_at)
     IS DISTINCT FROM (OLD.source, OLD.source_ref, OLD.kind, OLD.doc_no, OLD.customer_code, OLD.bill_date, OLD.due_date, OLD.amount, OLD.created_by, OLD.created_at) THEN
    RAISE EXCEPTION 'รายละเอียดหนี้แก้ไม่ได้ (ยกเลิกแล้วตั้งใหม่)';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER ar_invoice_guard BEFORE UPDATE OR DELETE ON "ar_invoice" FOR EACH ROW EXECUTE FUNCTION ar_invoice_guard();

-- รับเงิน: ลบไม่ได้ · ยืนยันแล้ว แก้ได้แค่ยกเลิก (void) · ปิดแล้ว (ไม่ผ่าน/ยกเลิก/void) แก้ไม่ได้
CREATE FUNCTION ar_receipt_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'ar_receipt ลบไม่ได้'; END IF;
  IF OLD.status IN ('rejected', 'cancelled', 'void') THEN RAISE EXCEPTION 'รายการรับเงินที่ปิดแล้วแก้ไม่ได้'; END IF;
  IF (NEW.draft_no, NEW.customer_code, NEW.method, NEW.amount, NEW.received_at, NEW.recorded_by, NEW.recorded_at)
     IS DISTINCT FROM (OLD.draft_no, OLD.customer_code, OLD.method, OLD.amount, OLD.received_at, OLD.recorded_by, OLD.recorded_at) THEN
    RAISE EXCEPTION 'รายละเอียดการรับเงินแก้ไม่ได้ (ยกเลิกแล้วบันทึกใหม่)';
  END IF;
  IF OLD.status = 'confirmed' AND (NEW.status <> 'void' OR NEW.no IS DISTINCT FROM OLD.no OR NEW.plan IS DISTINCT FROM OLD.plan OR NEW.confirmed_by IS DISTINCT FROM OLD.confirmed_by) THEN
    RAISE EXCEPTION 'ใบเสร็จที่ยืนยันแล้ว ทำได้แค่ยกเลิก';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER ar_receipt_guard BEFORE UPDATE OR DELETE ON "ar_receipt" FOR EACH ROW EXECUTE FUNCTION ar_receipt_guard();
