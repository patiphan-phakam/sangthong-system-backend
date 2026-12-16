-- ใบวางบิลจากผู้ขาย (2026-12-15) — เทียบกับเจ้าหนี้ในระบบ แล้วจ่ายตามใบ
CREATE TYPE "BillingNoteStatus" AS ENUM ('open', 'paid', 'void');

CREATE TABLE "billing_note" (
    "id" UUID NOT NULL,
    "no" VARCHAR(30) NOT NULL,
    "supplier_id" UUID NOT NULL,
    "supplier_note_no" VARCHAR(60),
    "note_date" DATE NOT NULL,
    "collector" VARCHAR(120),
    "claimed_total" DECIMAL(14,2) NOT NULL,
    "note" TEXT,
    "status" "BillingNoteStatus" NOT NULL DEFAULT 'open',
    "payment_id" UUID,
    "void_reason" TEXT,
    "created_by" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "billing_note_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "billing_note_no_key" ON "billing_note"("no");
CREATE INDEX "billing_note_supplier_id_status_idx" ON "billing_note"("supplier_id", "status");

CREATE TABLE "billing_note_line" (
    "id" UUID NOT NULL,
    "note_id" UUID NOT NULL,
    "invoice_no" VARCHAR(60) NOT NULL,
    "claimed" DECIMAL(14,2) NOT NULL,
    "payable_id" UUID,
    CONSTRAINT "billing_note_line_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "billing_note_line_note_id_invoice_no_key" ON "billing_note_line"("note_id", "invoice_no");
ALTER TABLE "billing_note_line" ADD CONSTRAINT "billing_note_line_note_id_fkey" FOREIGN KEY ("note_id") REFERENCES "billing_note"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ใบที่จ่าย/ยกเลิกแล้วแก้ไม่ได้ (รายการในใบแก้ไม่ได้เลยหลังบันทึก)
CREATE FUNCTION billing_note_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'billing_note ห้ามลบ'; END IF;
  IF OLD.status <> 'open' THEN RAISE EXCEPTION 'ใบวางบิล % ปิดแล้ว แก้ไม่ได้', OLD.no; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER billing_note_guard BEFORE UPDATE OR DELETE ON "billing_note" FOR EACH ROW EXECUTE FUNCTION billing_note_guard();
CREATE TRIGGER billing_note_line_append_only BEFORE UPDATE OR DELETE ON "billing_note_line" FOR EACH ROW EXECUTE FUNCTION forbid_change();
