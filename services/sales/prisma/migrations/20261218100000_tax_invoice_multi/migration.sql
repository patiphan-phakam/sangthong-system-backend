-- ใบกำกับภาษีเต็มรูปรวมหลายบิล: ตารางบิลในใบ (ใบเดิม = 1 บิล เติมให้)
CREATE TABLE "tax_invoice_sale" (
    "tax_invoice_id" UUID NOT NULL,
    "sale_id" UUID NOT NULL,
    "idx" INTEGER NOT NULL,

    CONSTRAINT "tax_invoice_sale_pkey" PRIMARY KEY ("tax_invoice_id","sale_id")
);
CREATE INDEX "tax_invoice_sale_sale_id_idx" ON "tax_invoice_sale"("sale_id");
ALTER TABLE "tax_invoice_sale" ADD CONSTRAINT "tax_invoice_sale_tax_invoice_id_fkey" FOREIGN KEY ("tax_invoice_id") REFERENCES "tax_invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "tax_invoice_sale" ADD CONSTRAINT "tax_invoice_sale_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

INSERT INTO "tax_invoice_sale" ("tax_invoice_id", "sale_id", "idx") SELECT "id", "sale_id", 0 FROM "tax_invoice";

CREATE TRIGGER tax_invoice_sale_append_only BEFORE UPDATE OR DELETE ON "tax_invoice_sale" FOR EACH ROW EXECUTE FUNCTION forbid_change();

-- ใส่บิลในใบได้เมื่อ: บิลชำระแล้ว มี VAT สาขาเดียวกับใบ และไม่อยู่ในใบอื่นที่ยังใช้อยู่
CREATE FUNCTION tax_invoice_sale_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE s RECORD; ti RECORD;
BEGIN
  SELECT "status", "vat_mode", "branch_id", "doc_no" INTO s FROM "sale" WHERE "id" = NEW."sale_id";
  SELECT "branch_id", "status" INTO ti FROM "tax_invoice" WHERE "id" = NEW."tax_invoice_id";
  IF s."status" IS DISTINCT FROM 'paid' THEN RAISE EXCEPTION 'sale % is % — cannot be in a tax invoice', s."doc_no", s."status"; END IF;
  IF s."vat_mode" = 'none' THEN RAISE EXCEPTION 'sale % has no VAT', s."doc_no"; END IF;
  IF s."branch_id" <> ti."branch_id" THEN RAISE EXCEPTION 'sale % is from another branch', s."doc_no"; END IF;
  IF EXISTS (SELECT 1 FROM "tax_invoice_sale" x JOIN "tax_invoice" t ON t."id" = x."tax_invoice_id"
             WHERE x."sale_id" = NEW."sale_id" AND t."status" = 'issued' AND t."id" <> NEW."tax_invoice_id") THEN
    RAISE EXCEPTION 'sale % already has an issued tax invoice', s."doc_no";
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER tax_invoice_sale_check BEFORE INSERT ON "tax_invoice_sale" FOR EACH ROW EXECUTE FUNCTION tax_invoice_sale_guard();
