-- ลูกหนี้ช่วงที่ 3: อนุมัติเปิดบิลเครดิตเมื่อร้านติดปัญหา (AR-DESIGN-v1 §5)
CREATE TABLE "ar_credit_approval" (
  "id" UUID NOT NULL,
  "customer_id" UUID NOT NULL,
  "customer_code" VARCHAR(30) NOT NULL,
  "customer_name" VARCHAR(250) NOT NULL,
  "kind" VARCHAR(10) NOT NULL,
  "amount" DECIMAL(14,2),
  "until_date" DATE,
  "status" VARCHAR(12) NOT NULL,
  "problems" JSONB,
  "reason" VARCHAR(500),
  "source" VARCHAR(20) NOT NULL DEFAULT 'manual',
  "source_ref" VARCHAR(100),
  "requested_by" VARCHAR(100),
  "requested_at" TIMESTAMPTZ(6),
  "decided_by" VARCHAR(100),
  "decided_at" TIMESTAMPTZ(6),
  "decision_note" VARCHAR(500),
  "used_ref" VARCHAR(100),
  "used_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ar_credit_approval_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ar_credit_approval_kind_chk" CHECK ("kind" IN ('once', 'until')),
  CONSTRAINT "ar_credit_approval_status_chk" CHECK ("status" IN ('requested', 'approved', 'rejected', 'used', 'revoked')),
  CONSTRAINT "ar_credit_approval_shape_chk" CHECK (
    ("kind" = 'once' AND "amount" IS NOT NULL AND "amount" > 0) OR ("kind" = 'until' AND ("status" = 'requested' OR "until_date" IS NOT NULL))
  ),
  -- อนุมัติ/ปฏิเสธต้องมีคนตัดสิน · ใช้แล้วต้องมีบิลที่ใช้
  CONSTRAINT "ar_credit_approval_decided_chk" CHECK ("status" = 'requested' OR "decided_by" IS NOT NULL),
  CONSTRAINT "ar_credit_approval_used_chk" CHECK ("status" <> 'used' OR ("kind" = 'once' AND "used_ref" IS NOT NULL))
);
CREATE INDEX "ar_credit_approval_customer_id_status_idx" ON "ar_credit_approval"("customer_id", "status");
CREATE INDEX "ar_credit_approval_status_idx" ON "ar_credit_approval"("status");

-- ห้ามลบ · ปิดแล้ว (rejected/used/revoked) ห้ามแก้
CREATE OR REPLACE FUNCTION ar_credit_approval_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'ar_credit_approval ลบไม่ได้'; END IF;
  IF OLD.status IN ('rejected', 'used', 'revoked') THEN RAISE EXCEPTION 'การอนุมัติที่ปิดแล้วแก้ไม่ได้'; END IF;
  IF NEW.customer_id <> OLD.customer_id OR NEW.created_at <> OLD.created_at THEN RAISE EXCEPTION 'แก้ร้าน/วันที่สร้างไม่ได้'; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER ar_credit_approval_guard BEFORE UPDATE OR DELETE ON "ar_credit_approval" FOR EACH ROW EXECUTE FUNCTION ar_credit_approval_guard();
