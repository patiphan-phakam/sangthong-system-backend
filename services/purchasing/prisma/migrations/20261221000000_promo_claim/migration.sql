-- ใบเบิกของแถมคืนจากบริษัท (CL) — spec sales-promo ข้อ 5 (2026-12-10)
-- รายการในใบ = บรรทัดของแถมในบิลขาย (sales.sale_line) — บรรทัดหนึ่งอยู่ในใบที่ใช้อยู่ได้ใบเดียว
CREATE TABLE "promo_claim" (
    "id" UUID NOT NULL,
    "no" VARCHAR(30) NOT NULL,
    "supplier_id" UUID NOT NULL,
    "status" VARCHAR(10) NOT NULL DEFAULT 'sent',
    "note" TEXT,
    "goods_value" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "money_value" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "created_by" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "voided_by" VARCHAR(100),
    "voided_at" TIMESTAMPTZ(6),
    "void_reason" TEXT,
    CONSTRAINT "promo_claim_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "promo_claim_status" CHECK ("status" IN ('sent', 'partial', 'done', 'voided')),
    CONSTRAINT "promo_claim_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "promo_claim_no_key" ON "promo_claim"("no");
CREATE INDEX "promo_claim_supplier_id_idx" ON "promo_claim"("supplier_id");

CREATE TABLE "promo_claim_line" (
    "id" UUID NOT NULL,
    "claim_id" UUID NOT NULL,
    "sale_line_id" UUID NOT NULL,
    "sale_id" UUID NOT NULL,
    "sale_doc_no" VARCHAR(40) NOT NULL,
    "paid_at" TIMESTAMPTZ(6) NOT NULL,
    "branch_code" VARCHAR(20),
    "customer_name" VARCHAR(250),
    "promotion_id" UUID NOT NULL,
    "promo_no" VARCHAR(30) NOT NULL,
    "pro_id" VARCHAR(100) NOT NULL,
    "product_code" VARCHAR(20),
    "name" VARCHAR(250) NOT NULL,
    "unit_name" VARCHAR(60),
    "qty_base" DECIMAL(14,3) NOT NULL,
    "kind" VARCHAR(10) NOT NULL,
    "value" DECIMAL(14,2) NOT NULL,
    "voided" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "promo_claim_line_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "promo_claim_line_kind" CHECK ("kind" IN ('goods', 'money') AND "qty_base" > 0 AND "value" >= 0),
    CONSTRAINT "promo_claim_line_claim_id_fkey" FOREIGN KEY ("claim_id") REFERENCES "promo_claim"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "promo_claim_line_claim_id_idx" ON "promo_claim_line"("claim_id");
CREATE INDEX "promo_claim_line_promotion_id_idx" ON "promo_claim_line"("promotion_id");
CREATE UNIQUE INDEX "promo_claim_line_active" ON "promo_claim_line"("sale_line_id") WHERE NOT "voided";

-- รับของ/เงินคืนตามใบเบิก (ของ: ไม่มี PO ไม่คิดราคา ไม่ตั้งหนี้ → inventory ผ่าน claim.received)
CREATE TABLE "promo_claim_receipt" (
    "id" UUID NOT NULL,
    "claim_id" UUID NOT NULL,
    "no" VARCHAR(30) NOT NULL,
    "kind" VARCHAR(10) NOT NULL,
    "amount" DECIMAL(14,2),
    "lines" JSONB NOT NULL DEFAULT '[]',
    "note" TEXT,
    "by" VARCHAR(100) NOT NULL,
    "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "promo_claim_receipt_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "promo_claim_receipt_kind" CHECK (("kind" = 'goods' AND "amount" IS NULL) OR ("kind" = 'money' AND "amount" > 0)),
    CONSTRAINT "promo_claim_receipt_claim_id_fkey" FOREIGN KEY ("claim_id") REFERENCES "promo_claim"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "promo_claim_receipt_no_key" ON "promo_claim_receipt"("no");
CREATE INDEX "promo_claim_receipt_claim_id_idx" ON "promo_claim_receipt"("claim_id");
