-- รับคืนสินค้าบางรายการ (ใบลดหนี้ของบิลหน้าร้าน)
-- CreateTable
CREATE TABLE "sale_return" (
    "id" UUID NOT NULL,
    "sale_id" UUID NOT NULL,
    "sale_doc_no" VARCHAR(40) NOT NULL,
    "branch_id" UUID NOT NULL,
    "terminal_id" UUID NOT NULL,
    "shift_id" UUID,
    "doc_no" VARCHAR(40) NOT NULL,
    "series_id" UUID NOT NULL,
    "customer_id" UUID,
    "reason" VARCHAR(300) NOT NULL,
    "items_total" DECIMAL(12,2) NOT NULL,
    "discount" DECIMAL(12,2) NOT NULL,
    "before_vat" DECIMAL(12,2) NOT NULL,
    "vat_amount" DECIMAL(12,2) NOT NULL,
    "exempt_amount" DECIMAL(12,2) NOT NULL,
    "total" DECIMAL(12,2) NOT NULL,
    "points_reversed" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "points_restored" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "created_by" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sale_return_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_return_line" (
    "id" UUID NOT NULL,
    "return_id" UUID NOT NULL,
    "sale_line_id" UUID NOT NULL,
    "line_idx" INTEGER NOT NULL,
    "product_id" UUID NOT NULL,
    "product_code" VARCHAR(20) NOT NULL,
    "stock_pro_id" VARCHAR(100) NOT NULL,
    "name" VARCHAR(250) NOT NULL,
    "unit_name" VARCHAR(60) NOT NULL,
    "qty" DECIMAL(12,3) NOT NULL,
    "qty_base" DECIMAL(14,3) NOT NULL,
    "net_price" DECIMAL(12,2) NOT NULL,
    "line_total" DECIMAL(12,2) NOT NULL,
    "vat_rate" DECIMAL(5,2) NOT NULL,
    "restock" BOOLEAN NOT NULL,

    CONSTRAINT "sale_return_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_return_refund" (
    "id" UUID NOT NULL,
    "return_id" UUID NOT NULL,
    "method_code" VARCHAR(20) NOT NULL,
    "method_name" VARCHAR(100) NOT NULL,
    "kind" "PaymentKind" NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "ref" VARCHAR(100),

    CONSTRAINT "sale_return_refund_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sale_return_sale_id_idx" ON "sale_return"("sale_id");

-- CreateIndex
CREATE INDEX "sale_return_created_at_idx" ON "sale_return"("created_at");

-- CreateIndex
CREATE INDEX "sale_return_shift_id_idx" ON "sale_return"("shift_id");

-- CreateIndex
CREATE UNIQUE INDEX "sale_return_branch_id_doc_no_key" ON "sale_return"("branch_id", "doc_no");

-- CreateIndex
CREATE INDEX "sale_return_line_return_id_idx" ON "sale_return_line"("return_id");

-- CreateIndex
CREATE INDEX "sale_return_line_sale_line_id_idx" ON "sale_return_line"("sale_line_id");

-- CreateIndex
CREATE INDEX "sale_return_refund_return_id_idx" ON "sale_return_refund"("return_id");

-- AddForeignKey
ALTER TABLE "sale_return" ADD CONSTRAINT "sale_return_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_return_line" ADD CONSTRAINT "sale_return_line_return_id_fkey" FOREIGN KEY ("return_id") REFERENCES "sale_return"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_return_refund" ADD CONSTRAINT "sale_return_refund_return_id_fkey" FOREIGN KEY ("return_id") REFERENCES "sale_return"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ===================== กฎที่ฐานข้อมูลบังคับ =====================
ALTER TABLE "sale_return" ADD CONSTRAINT "sale_return_amounts" CHECK ("total" >= 0 AND "items_total" >= 0 AND "discount" >= 0 AND "vat_amount" >= 0);
ALTER TABLE "sale_return_line" ADD CONSTRAINT "sale_return_line_qty" CHECK ("qty" > 0 AND "qty_base" > 0 AND "line_total" >= 0);
ALTER TABLE "sale_return_refund" ADD CONSTRAINT "sale_return_refund_amount" CHECK ("amount" > 0);

-- ใบคืน/รายการ/การคืนเงิน ห้ามแก้ ห้ามลบ
CREATE TRIGGER sale_return_append_only BEFORE UPDATE OR DELETE ON "sale_return" FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER sale_return_line_append_only BEFORE UPDATE OR DELETE ON "sale_return_line" FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER sale_return_refund_append_only BEFORE UPDATE OR DELETE ON "sale_return_refund" FOR EACH ROW EXECUTE FUNCTION forbid_change();

-- คืนได้เฉพาะบิลที่ชำระแล้ว
CREATE FUNCTION sale_return_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE st "SaleStatus";
BEGIN
  SELECT "status" INTO st FROM "sale" WHERE "id" = NEW."sale_id";
  IF st IS DISTINCT FROM 'paid' THEN RAISE EXCEPTION 'cannot return items of a % sale', st; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sale_return_paid_only BEFORE INSERT ON "sale_return" FOR EACH ROW EXECUTE FUNCTION sale_return_guard();

-- บิลที่มีใบคืนแล้วยกเลิกทั้งบิลไม่ได้ (สต๊อก/แต้ม/เงินจะคืนซ้ำ)
CREATE FUNCTION sale_void_after_return_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."status" = 'voided' AND OLD."status" = 'paid' AND EXISTS (SELECT 1 FROM "sale_return" WHERE "sale_id" = OLD."id") THEN
    RAISE EXCEPTION 'sale % has returns — cannot void', OLD."doc_no";
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sale_void_after_return BEFORE UPDATE ON "sale" FOR EACH ROW EXECUTE FUNCTION sale_void_after_return_guard();
