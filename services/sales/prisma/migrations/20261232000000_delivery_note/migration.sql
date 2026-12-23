-- ใบส่งสินค้าขายส่ง (VAL-0025 R23-S1/S2): คีย์ที่หน้าขายเดิม ไม่รับเงิน ตั้งหนี้ทั้งใบ
ALTER TYPE "DocType" ADD VALUE 'DELIVERY_NOTE';

ALTER TABLE "sale"
  ADD COLUMN "doc_kind" VARCHAR(10) NOT NULL DEFAULT 'pos',
  ADD COLUMN "due_date" DATE,
  ADD COLUMN "buyer" JSONB;
ALTER TABLE "sale" ADD CONSTRAINT "sale_doc_kind_chk" CHECK ("doc_kind" IN ('pos', 'delivery'));
-- ใบส่งสินค้าต้องมีลูกค้า (ตั้งหนี้)
ALTER TABLE "sale" ADD CONSTRAINT "sale_delivery_customer_chk" CHECK ("doc_kind" <> 'delivery' OR "status" = 'held' OR "customer_id" IS NOT NULL);

-- บิลชำระแล้ว: ล็อกชนิดเอกสาร/วันครบกำหนด/ข้อมูลผู้ซื้อเพิ่ม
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
       OR NEW."promo_discount" <> OLD."promo_discount"
       OR NEW."doc_kind" <> OLD."doc_kind" OR NEW."due_date" IS DISTINCT FROM OLD."due_date" OR NEW."buyer" IS DISTINCT FROM OLD."buyer" THEN
      RAISE EXCEPTION 'sale % is paid — only void is allowed', OLD."doc_no";
    END IF;
  END IF;
  RETURN NEW;
END $$;
