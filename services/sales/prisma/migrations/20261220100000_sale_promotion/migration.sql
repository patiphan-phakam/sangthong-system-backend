-- โปรของแถมอัตโนมัติในบิล (spec sales-promo 4B, 2026-12-10)
ALTER TABLE "sale" ADD COLUMN "promo_discount" DECIMAL(12,2) NOT NULL DEFAULT 0;
CREATE TABLE "sale_promotion" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "sale_id" UUID NOT NULL,
  "promotion_id" UUID NOT NULL,
  "promo_no" VARCHAR(30) NOT NULL,
  "name" VARCHAR(200) NOT NULL,
  "version" INTEGER NOT NULL,
  "sets" INTEGER NOT NULL CHECK ("sets" > 0),
  "discount" DECIMAL(12,2) NOT NULL DEFAULT 0 CHECK ("discount" >= 0),
  "customer_id" UUID,
  "removed" JSONB NOT NULL DEFAULT '[]',
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sale_promotion_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sale_promotion_sale_fkey" FOREIGN KEY ("sale_id") REFERENCES "sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "sale_promotion_promotion_id_idx" ON "sale_promotion"("promotion_id");
CREATE INDEX "sale_promotion_sale_id_idx" ON "sale_promotion"("sale_id");
CREATE TRIGGER sale_promotion_append_only BEFORE UPDATE OR DELETE ON "sale_promotion" FOR EACH ROW EXECUTE FUNCTION forbid_change();

-- บิลชำระแล้วห้ามแก้ส่วนลดจากโปรด้วย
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
       OR NEW."customer_id" IS DISTINCT FROM OLD."customer_id" OR NEW."seller" <> OLD."seller" OR NEW."rounding" <> OLD."rounding"
       OR NEW."promo_discount" <> OLD."promo_discount" THEN
      RAISE EXCEPTION 'sale % is paid — only void is allowed', OLD."doc_no";
    END IF;
  END IF;
  RETURN NEW;
END $$;
