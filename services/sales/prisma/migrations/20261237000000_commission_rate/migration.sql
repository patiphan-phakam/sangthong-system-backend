-- ค่าเชียร์ (คอมมิชชั่นคนขาย) — VAL-0021 R20-P8 / VAL-0022 R21-P1 / VAL-0028
CREATE TABLE "commission_rate" (
    "id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "product_code" VARCHAR(20) NOT NULL,
    "product_name" VARCHAR(250) NOT NULL,
    "unit_name" VARCHAR(60) NOT NULL,
    "factor" DECIMAL(14,4) NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "kind" VARCHAR(10) NOT NULL DEFAULT 'shop',
    "supplier_id" UUID,
    "supplier_name" VARCHAR(250),
    "seller_pct" DECIMAL(5,2) NOT NULL DEFAULT 100,
    "start_date" DATE NOT NULL,
    "end_date" DATE,
    "note" VARCHAR(300),
    "source" VARCHAR(20),
    "source_ref" VARCHAR(80),
    "created_by" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" VARCHAR(100),
    "updated_at" TIMESTAMPTZ(6),
    CONSTRAINT "commission_rate_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "commission_rate_kind_chk" CHECK ("kind" IN ('shop', 'rep')),
    CONSTRAINT "commission_rate_amount_chk" CHECK ("amount" > 0 AND "factor" > 0),
    CONSTRAINT "commission_rate_pct_chk" CHECK ("seller_pct" >= 0 AND "seller_pct" <= 100),
    CONSTRAINT "commission_rate_dates_chk" CHECK ("end_date" IS NULL OR "end_date" >= "start_date"),
    CONSTRAINT "commission_rate_rep_chk" CHECK ("kind" = 'shop' OR "supplier_id" IS NOT NULL)
);
CREATE UNIQUE INDEX "commission_rate_source_ref_key" ON "commission_rate"("source_ref");
CREATE INDEX "commission_rate_product_id_start_date_idx" ON "commission_rate"("product_id", "start_date");

-- ห้ามลบ · อัตราที่เริ่มมีผลแล้ว (start_date ≤ วันนี้ เวลาไทย) แก้ได้แค่ end_date (ไม่ย้อนก่อนเมื่อวาน) / note
CREATE OR REPLACE FUNCTION commission_rate_guard() RETURNS trigger AS $$
DECLARE today date := (now() AT TIME ZONE 'Asia/Bangkok')::date;
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'commission_rate ห้ามลบ — ใช้ปิด (end_date)'; END IF;
  IF OLD.start_date <= today THEN
    IF NEW.product_id <> OLD.product_id OR NEW.unit_name <> OLD.unit_name OR NEW.factor <> OLD.factor OR NEW.amount <> OLD.amount
       OR NEW.kind <> OLD.kind OR NEW.supplier_id IS DISTINCT FROM OLD.supplier_id OR NEW.seller_pct <> OLD.seller_pct OR NEW.start_date <> OLD.start_date THEN
      RAISE EXCEPTION 'อัตราค่าเชียร์ที่เริ่มมีผลแล้วแก้ได้แค่วันสิ้นสุด/หมายเหตุ — ปิดแล้วตั้งใหม่';
    END IF;
    IF NEW.end_date IS DISTINCT FROM OLD.end_date AND NEW.end_date IS NOT NULL AND NEW.end_date < today - 1 THEN
      RAISE EXCEPTION 'วันสิ้นสุดย้อนหลังได้ไม่เกินเมื่อวาน';
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER commission_rate_guard BEFORE UPDATE OR DELETE ON "commission_rate" FOR EACH ROW EXECUTE FUNCTION commission_rate_guard();
