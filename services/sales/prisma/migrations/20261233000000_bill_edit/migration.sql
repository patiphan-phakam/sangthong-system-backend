-- แก้ไขบิลหลังชำระ (VAL-0025 R23-E1, SRC-0111 Q-0387, ผู้ใช้ 2026-12-23 "ใส่เหตุผลหรือไม่ใส่ก็ได้")
-- แก้ในที่เดิม เลขที่เดิม · ทุกครั้งเก็บ sale_revision (ก่อน/หลัง/ส่วนต่าง) append-only · ส่วนต่าง → สต๊อก (sale.revised) / หนี้ / เงินในกะ / ใบลดหนี้-เพิ่มหนี้
ALTER TYPE "DocType" ADD VALUE 'DEBIT_NOTE';

ALTER TABLE "sale"
  ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "edited_at" TIMESTAMPTZ(6),
  ADD COLUMN "edited_by" VARCHAR(100);

CREATE TABLE "sale_revision" (
  "id" UUID NOT NULL,
  "sale_id" UUID NOT NULL,
  "rev_no" INTEGER NOT NULL,
  "by" VARCHAR(100) NOT NULL,
  "at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  "reason" VARCHAR(300),
  "terminal_id" UUID NOT NULL,
  "shift_id" UUID,
  "before" JSONB NOT NULL,
  "after" JSONB NOT NULL,
  "changes" JSONB NOT NULL,
  "delta_total" DECIMAL(12,2) NOT NULL,
  "delta_vat" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "adj_kind" VARCHAR(20),
  "adj_doc_no" VARCHAR(40),
  "settle" JSONB,
  "ar_delta" DECIMAL(12,2) NOT NULL DEFAULT 0,
  CONSTRAINT "sale_revision_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sale_revision_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "sale_revision_adj_chk" CHECK ("adj_kind" IS NULL OR ("adj_kind" IN ('credit_note', 'debit_note') AND "adj_doc_no" IS NOT NULL))
);
CREATE UNIQUE INDEX "sale_revision_sale_id_rev_no_key" ON "sale_revision"("sale_id", "rev_no");
CREATE INDEX "sale_revision_shift_id_idx" ON "sale_revision"("shift_id");
CREATE TRIGGER sale_revision_append_only BEFORE UPDATE OR DELETE ON "sale_revision" FOR EACH ROW EXECUTE FUNCTION forbid_change();

-- บิลชำระแล้ว: แก้ได้ทางเดียวคือ "แก้ไขบิล" — ธุรกรรมต้องตั้ง sales.bill_edit = id บิล และต้องมีแถว sale_revision ใหม่ (rev_no = revision ใหม่) ในธุรกรรมเดียวกัน
-- ห้ามเปลี่ยนเลขที่/สถานะ/วันชำระ/ลูกค้า/ชนิดเอกสาร/ปัดเศษ เสมอ
CREATE OR REPLACE FUNCTION sale_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE editing BOOLEAN;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."status" <> 'held' THEN RAISE EXCEPTION 'sale % is % — cannot delete', OLD."doc_no", OLD."status"; END IF;
    RETURN OLD;
  END IF;
  IF OLD."status" = 'voided' THEN RAISE EXCEPTION 'sale % is voided — read-only', OLD."doc_no"; END IF;
  IF OLD."status" = 'paid' THEN
    editing := current_setting('sales.bill_edit', true) = OLD."id"::text;
    IF editing AND NEW."status" = 'paid' THEN
      IF NEW."doc_no" IS DISTINCT FROM OLD."doc_no" OR NEW."paid_at" IS DISTINCT FROM OLD."paid_at" OR NEW."customer_id" IS DISTINCT FROM OLD."customer_id"
         OR NEW."doc_kind" <> OLD."doc_kind" OR NEW."rounding" <> OLD."rounding" OR NEW."branch_id" <> OLD."branch_id"
         OR NEW."revision" <> OLD."revision" + 1 THEN
        RAISE EXCEPTION 'sale % edit: number/status/date/customer/kind cannot change', OLD."doc_no";
      END IF;
      RETURN NEW;
    END IF;
    IF NEW."status" <> 'voided'
       OR NEW."doc_no" IS DISTINCT FROM OLD."doc_no" OR NEW."total" <> OLD."total" OR NEW."vat_amount" <> OLD."vat_amount"
       OR NEW."items_total" <> OLD."items_total" OR NEW."bill_discount" <> OLD."bill_discount" OR NEW."paid_at" IS DISTINCT FROM OLD."paid_at"
       OR NEW."customer_id" IS DISTINCT FROM OLD."customer_id" OR NEW."seller" <> OLD."seller" OR NEW."rounding" <> OLD."rounding"
       OR NEW."promo_discount" <> OLD."promo_discount" OR NEW."revision" <> OLD."revision"
       OR NEW."doc_kind" <> OLD."doc_kind" OR NEW."due_date" IS DISTINCT FROM OLD."due_date" OR NEW."buyer" IS DISTINCT FROM OLD."buyer" THEN
      RAISE EXCEPTION 'sale % is paid — only void is allowed', OLD."doc_no";
    END IF;
  END IF;
  RETURN NEW;
END $$;

-- แก้ไขบิลต้องมีประวัติ: revision เพิ่ม = ต้องมี sale_revision ของครั้งนั้น (ตรวจตอน commit)
CREATE FUNCTION sale_revision_required() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."revision" <> OLD."revision" AND NOT EXISTS (SELECT 1 FROM "sale_revision" WHERE "sale_id" = NEW."id" AND "rev_no" = NEW."revision") THEN
    RAISE EXCEPTION 'sale % edited without sale_revision', NEW."doc_no";
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER sale_revision_required AFTER UPDATE ON "sale" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION sale_revision_required();

-- รายการ: แก้ได้ตอน held หรือระหว่างแก้ไขบิลของบิลนั้น · การชำระเดิมไม่แก้ (ส่วนต่างเงินอยู่ที่ sale_revision.settle)
CREATE OR REPLACE FUNCTION sale_child_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE st "SaleStatus"; sid UUID;
BEGIN
  sid := COALESCE(NEW."sale_id", OLD."sale_id");
  SELECT "status" INTO st FROM "sale" WHERE "id" = sid;
  IF st IS DISTINCT FROM 'held'
     AND NOT (TG_TABLE_NAME = 'sale_line' AND st = 'paid' AND current_setting('sales.bill_edit', true) = sid::text) THEN
    RAISE EXCEPTION '% of a % sale cannot change', TG_TABLE_NAME, st;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
