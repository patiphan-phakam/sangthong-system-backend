-- ลูกหนี้ช่วงที่ 2 (AR-DESIGN-v1 §3–4, VAL-0016 R16-A4/A5/A10, VAL-0017 R17-A1/A4/A5)
-- เงินรับล่วงหน้า (จ่ายเกิน) · หักเครดิต/CN · คืนเงิน (พี่แจ็คอนุมัติ) · หัก ณ ที่จ่าย · หนี้สูญ/ปัดเศษ · เช็คคืน

ALTER TYPE "ArReceiptStatus" ADD VALUE IF NOT EXISTS 'bounced';

-- รับเงิน: หัก ณ ที่จ่าย (ยอดตัดหนี้ = amount + wht_amount) · ส่วนที่เกินบิล = เงินรับล่วงหน้า · เช็คคืน
ALTER TABLE "ar_receipt"
  ADD COLUMN "wht_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN "advance_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN "bounce_reason" TEXT,
  ADD COLUMN "bounced_by" VARCHAR(100),
  ADD COLUMN "bounced_at" TIMESTAMPTZ(6);
ALTER TABLE "ar_receipt" ADD CONSTRAINT "ar_receipt_wht_chk" CHECK ("wht_amount" >= 0 AND "advance_amount" >= 0);

-- เอกสารตัดหนี้ที่ไม่ใช่เงินเข้า: หักเครดิต/CN, คืนเงิน, หนี้สูญ, ปัดเศษ, เช็คคืน (ใช้เงินล่วงหน้าที่ยังไม่ใช้)
CREATE TABLE "ar_settlement" (
  "id" UUID NOT NULL,
  "no" VARCHAR(30) NOT NULL,
  "kind" VARCHAR(20) NOT NULL,
  "customer_id" UUID,
  "customer_code" VARCHAR(30) NOT NULL,
  "customer_name" VARCHAR(250) NOT NULL,
  "amount" DECIMAL(14,2) NOT NULL,
  "reason" TEXT,
  "plan" JSONB NOT NULL,
  "status" VARCHAR(20) NOT NULL,
  "refund_method" VARCHAR(20),
  "refund_ref" VARCHAR(100),
  "receipt_id" UUID,
  "requested_by" VARCHAR(100) NOT NULL,
  "requested_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "decided_by" VARCHAR(100),
  "decided_at" TIMESTAMPTZ(6),
  "reject_reason" TEXT,
  "void_reason" TEXT,
  "voided_by" VARCHAR(100),
  "voided_at" TIMESTAMPTZ(6),
  CONSTRAINT "ar_settlement_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ar_settlement_no_key" ON "ar_settlement"("no");
CREATE INDEX "ar_settlement_customer_code_idx" ON "ar_settlement"("customer_code");
CREATE INDEX "ar_settlement_status_idx" ON "ar_settlement"("status");
ALTER TABLE "ar_settlement" ADD CONSTRAINT "ar_settlement_kind_chk" CHECK ("kind" IN ('credit_apply', 'refund', 'writeoff', 'rounding', 'bounce'));
ALTER TABLE "ar_settlement" ADD CONSTRAINT "ar_settlement_status_chk" CHECK ("status" IN ('requested', 'done', 'rejected', 'void'));
ALTER TABLE "ar_settlement" ADD CONSTRAINT "ar_settlement_amount_chk" CHECK ("amount" > 0);
-- คืนเงิน: ผู้อนุมัติ ≠ ผู้ขอ (R17-A5) · ไม่อนุมัติต้องมีเหตุผล · หนี้สูญ/ปัดเศษต้องมีเหตุผล (R16-A10)
ALTER TABLE "ar_settlement" ADD CONSTRAINT "ar_settlement_refund_chk" CHECK ("kind" <> 'refund' OR "decided_by" IS NULL OR "decided_by" <> "requested_by");
ALTER TABLE "ar_settlement" ADD CONSTRAINT "ar_settlement_reject_chk" CHECK ("status" <> 'rejected' OR "reject_reason" IS NOT NULL);
ALTER TABLE "ar_settlement" ADD CONSTRAINT "ar_settlement_reason_chk" CHECK ("kind" NOT IN ('writeoff', 'rounding', 'refund') OR "reason" IS NOT NULL);
ALTER TABLE "ar_settlement" ADD CONSTRAINT "ar_settlement_void_chk" CHECK ("status" <> 'void' OR ("void_reason" IS NOT NULL AND "voided_by" IS NOT NULL));

-- ยอดตัดมาจากใบรับเงิน หรือเอกสารตัดหนี้ อย่างใดอย่างหนึ่ง
ALTER TABLE "ar_allocation" ALTER COLUMN "receipt_id" DROP NOT NULL;
ALTER TABLE "ar_allocation" ADD COLUMN "settlement_id" UUID;
ALTER TABLE "ar_allocation" ADD CONSTRAINT "ar_allocation_settlement_id_fkey" FOREIGN KEY ("settlement_id") REFERENCES "ar_settlement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ar_allocation" ADD CONSTRAINT "ar_allocation_owner_chk" CHECK (num_nonnulls("receipt_id", "settlement_id") = 1);
CREATE INDEX "ar_allocation_settlement_id_idx" ON "ar_allocation"("settlement_id");

-- เอกสารตัดหนี้: ลบไม่ได้ · ปิดแล้ว (ไม่อนุมัติ/ยกเลิก) แก้ไม่ได้ · ทำแล้ว ทำได้แค่ยกเลิก · เนื้อเอกสารแก้ไม่ได้
CREATE FUNCTION ar_settlement_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'ar_settlement ลบไม่ได้'; END IF;
  IF OLD.status IN ('rejected', 'void') THEN RAISE EXCEPTION 'เอกสารที่ปิดแล้วแก้ไม่ได้'; END IF;
  IF (NEW.no, NEW.kind, NEW.customer_code, NEW.amount, NEW.requested_by, NEW.requested_at, NEW.receipt_id)
     IS DISTINCT FROM (OLD.no, OLD.kind, OLD.customer_code, OLD.amount, OLD.requested_by, OLD.requested_at, OLD.receipt_id) THEN
    RAISE EXCEPTION 'รายละเอียดเอกสารตัดหนี้แก้ไม่ได้';
  END IF;
  IF OLD.status = 'done' AND (NEW.status <> 'void' OR NEW.plan IS DISTINCT FROM OLD.plan OR NEW.decided_by IS DISTINCT FROM OLD.decided_by) THEN
    RAISE EXCEPTION 'เอกสารที่ทำแล้ว ทำได้แค่ยกเลิก';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER ar_settlement_guard BEFORE UPDATE OR DELETE ON "ar_settlement" FOR EACH ROW EXECUTE FUNCTION ar_settlement_guard();

-- รับเงิน: ยืนยันแล้ว → ยกเลิก (void) หรือ เช็คคืน (bounced) · หัก ณ ที่จ่ายแก้ไม่ได้ · ยอดเงินล่วงหน้ากำหนดตอนยืนยันครั้งเดียว
CREATE OR REPLACE FUNCTION ar_receipt_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'ar_receipt ลบไม่ได้'; END IF;
  IF OLD.status::text IN ('rejected', 'cancelled', 'void', 'bounced') THEN RAISE EXCEPTION 'รายการรับเงินที่ปิดแล้วแก้ไม่ได้'; END IF;
  IF (NEW.draft_no, NEW.customer_code, NEW.method, NEW.amount, NEW.wht_amount, NEW.received_at, NEW.recorded_by, NEW.recorded_at)
     IS DISTINCT FROM (OLD.draft_no, OLD.customer_code, OLD.method, OLD.amount, OLD.wht_amount, OLD.received_at, OLD.recorded_by, OLD.recorded_at) THEN
    RAISE EXCEPTION 'รายละเอียดการรับเงินแก้ไม่ได้ (ยกเลิกแล้วบันทึกใหม่)';
  END IF;
  IF OLD.status = 'confirmed' AND (NEW.status::text NOT IN ('void', 'bounced') OR NEW.no IS DISTINCT FROM OLD.no OR NEW.plan IS DISTINCT FROM OLD.plan
     OR NEW.confirmed_by IS DISTINCT FROM OLD.confirmed_by OR NEW.advance_amount IS DISTINCT FROM OLD.advance_amount) THEN
    RAISE EXCEPTION 'ใบเสร็จที่ยืนยันแล้ว ทำได้แค่ยกเลิก หรือบันทึกเช็คคืน';
  END IF;
  IF NEW.status::text = 'bounced' AND (OLD.method <> 'cheque' OR NEW.bounce_reason IS NULL OR NEW.bounced_by IS NULL) THEN
    RAISE EXCEPTION 'เช็คคืนใช้ได้เฉพาะใบเสร็จที่รับเป็นเช็ค และต้องมีเหตุผล';
  END IF;
  RETURN NEW;
END $$;
