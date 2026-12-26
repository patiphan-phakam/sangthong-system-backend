-- แก้ประเภทการชำระของบิลที่ชำระแล้ว (append-only)
CREATE TABLE "sale_payment_fix" (
    "id" UUID NOT NULL,
    "sale_id" UUID NOT NULL,
    "shift_id" UUID NOT NULL,
    "terminal_id" UUID NOT NULL,
    "from_method" VARCHAR(20) NOT NULL,
    "from_name" VARCHAR(100) NOT NULL,
    "to_method" VARCHAR(20) NOT NULL,
    "to_name" VARCHAR(100) NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "ref" VARCHAR(100),
    "reason" VARCHAR(300),
    "by_user" VARCHAR(100) NOT NULL,
    "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "sale_payment_fix_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "sale_payment_fix_amount_chk" CHECK ("amount" > 0),
    CONSTRAINT "sale_payment_fix_method_chk" CHECK ("from_method" <> "to_method")
);
CREATE INDEX "sale_payment_fix_sale_id_idx" ON "sale_payment_fix"("sale_id");
CREATE INDEX "sale_payment_fix_shift_id_idx" ON "sale_payment_fix"("shift_id");
CREATE TRIGGER sale_payment_fix_append_only BEFORE UPDATE OR DELETE ON "sale_payment_fix" FOR EACH ROW EXECUTE FUNCTION forbid_change();
-- แก้ได้เฉพาะบิลที่ชำระแล้ว
CREATE OR REPLACE FUNCTION sale_payment_fix_paid_only() RETURNS trigger AS $$
BEGIN
  IF (SELECT status FROM "sale" WHERE id = NEW.sale_id) IS DISTINCT FROM 'paid' THEN
    RAISE EXCEPTION 'แก้การชำระได้เฉพาะบิลที่ชำระแล้ว';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER sale_payment_fix_paid_only BEFORE INSERT ON "sale_payment_fix" FOR EACH ROW EXECUTE FUNCTION sale_payment_fix_paid_only();
