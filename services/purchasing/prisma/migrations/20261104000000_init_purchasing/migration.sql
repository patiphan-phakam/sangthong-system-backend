-- CreateEnum
CREATE TYPE "PayMode" AS ENUM ('per_invoice', 'monthly');

-- CreateEnum
CREATE TYPE "ReturnCnBasis" AS ENUM ('net_after_cash', 'net_before_cash', 'list_price');

-- CreateEnum
CREATE TYPE "RepLinkPurpose" AS ENUM ('po', 'deals');

-- CreateEnum
CREATE TYPE "SettingSource" AS ENUM ('last_purchase', 'manual');

-- CreateEnum
CREATE TYPE "FreeGoodsMode" AS ENUM ('separate', 'average');

-- CreateEnum
CREATE TYPE "DealSource" AS ENUM ('shop', 'rep');

-- CreateEnum
CREATE TYPE "SubmissionAction" AS ENUM ('add', 'edit', 'remove');

-- CreateEnum
CREATE TYPE "ReviewStatus" AS ENUM ('pending', 'approved', 'rejected');

-- CreateEnum
CREATE TYPE "PoStatus" AS ENUM ('draft', 'pending_approval', 'approved', 'sent', 'replied', 'agreed', 'partially_received', 'fully_received', 'closed', 'cancelled');

-- CreateEnum
CREATE TYPE "RoundBy" AS ENUM ('shop', 'rep');

-- CreateEnum
CREATE TYPE "AfterReject" AS ENUM ('redeliver', 'close');

-- CreateTable
CREATE TABLE "supplier" (
    "id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "tax_id" VARCHAR(20),
    "credit_days" INTEGER NOT NULL DEFAULT 0,
    "pay_mode" "PayMode" NOT NULL DEFAULT 'per_invoice',
    "vat" BOOLEAN NOT NULL DEFAULT true,
    "min_expiry_months" INTEGER NOT NULL DEFAULT 12,
    "return_cn_basis" "ReturnCnBasis" NOT NULL DEFAULT 'net_after_cash',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "supplier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "department" (
    "id" UUID NOT NULL,
    "supplier_id" UUID NOT NULL,
    "code" VARCHAR(40),
    "name" VARCHAR(200) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "department_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_rep" (
    "id" UUID NOT NULL,
    "department_id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "phone" VARCHAR(30),
    "line_id" VARCHAR(80),
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "sales_rep_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rep_link" (
    "id" UUID NOT NULL,
    "rep_id" UUID NOT NULL,
    "purpose" "RepLinkPurpose" NOT NULL,
    "token_hash" VARCHAR(128) NOT NULL,
    "expires_at" TIMESTAMPTZ(6),
    "revoked_at" TIMESTAMPTZ(6),
    "created_by" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rep_link_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_purchase_setting" (
    "pro_id" VARCHAR(100) NOT NULL,
    "supplier_id" UUID NOT NULL,
    "department_id" UUID,
    "purchase_unit_name" VARCHAR(100) NOT NULL,
    "source" "SettingSource" NOT NULL DEFAULT 'last_purchase',
    "rop_factor" DECIMAL(6,3),
    "cover_months" DECIMAL(5,2),
    "min_expiry_months" INTEGER,
    "updated_by" VARCHAR(100),
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "product_purchase_setting_pkey" PRIMARY KEY ("pro_id")
);

-- CreateTable
CREATE TABLE "last_purchase" (
    "pro_id" VARCHAR(100) NOT NULL,
    "supplier_id" UUID NOT NULL,
    "department_id" UUID,
    "purchased_at" DATE NOT NULL,
    "unit_name" VARCHAR(100) NOT NULL,
    "unit_num" INTEGER NOT NULL,
    "unit_price" DECIMAL(14,4) NOT NULL,
    "source" VARCHAR(20) NOT NULL,

    CONSTRAINT "last_purchase_pkey" PRIMARY KEY ("pro_id")
);

-- CreateTable
CREATE TABLE "deal" (
    "id" UUID NOT NULL,
    "pro_id" VARCHAR(100) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "unit_name" VARCHAR(100) NOT NULL,
    "list_price" DECIMAL(14,4),
    "min_qty" DECIMAL(14,3) NOT NULL,
    "cash_disc_pct" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "free_goods_mode" "FreeGoodsMode" NOT NULL DEFAULT 'separate',
    "valid_from" DATE,
    "valid_to" DATE,
    "source" "DealSource" NOT NULL DEFAULT 'shop',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" VARCHAR(100) NOT NULL,
    "approved_by" VARCHAR(100),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "deal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "deal_free" (
    "deal_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "pro_id" VARCHAR(100) NOT NULL,
    "qty" DECIMAL(14,3) NOT NULL,
    "unit_name" VARCHAR(100) NOT NULL,

    CONSTRAINT "deal_free_pkey" PRIMARY KEY ("deal_id","seq")
);

-- CreateTable
CREATE TABLE "deal_discount" (
    "deal_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "pct" DECIMAL(5,2) NOT NULL,

    CONSTRAINT "deal_discount_pkey" PRIMARY KEY ("deal_id","seq")
);

-- CreateTable
CREATE TABLE "deal_submission" (
    "id" UUID NOT NULL,
    "rep_id" UUID NOT NULL,
    "pro_id" VARCHAR(100) NOT NULL,
    "action" "SubmissionAction" NOT NULL,
    "target_deal_id" UUID,
    "payload" JSONB,
    "note" TEXT,
    "status" "ReviewStatus" NOT NULL DEFAULT 'pending',
    "decided_by" VARCHAR(100),
    "decided_at" TIMESTAMPTZ(6),
    "reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "deal_submission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rebate" (
    "id" UUID NOT NULL,
    "supplier_id" UUID NOT NULL,
    "from_date" DATE NOT NULL,
    "to_date" DATE NOT NULL,
    "target" DECIMAL(14,2) NOT NULL,
    "pct" DECIMAL(5,2) NOT NULL,
    "note" TEXT,

    CONSTRAINT "rebate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_order" (
    "id" UUID NOT NULL,
    "no" VARCHAR(30) NOT NULL,
    "supplier_id" UUID NOT NULL,
    "department_id" UUID,
    "status" "PoStatus" NOT NULL DEFAULT 'draft',
    "is_retro" BOOLEAN NOT NULL DEFAULT false,
    "retro_reason" VARCHAR(120),
    "retro_note" TEXT,
    "pay_cash" BOOLEAN NOT NULL DEFAULT false,
    "cash_disc_pct" DECIMAL(5,2),
    "promo_text" TEXT,
    "approved_total" DECIMAL(14,2),
    "approved_by" VARCHAR(100),
    "approved_at" TIMESTAMPTZ(6),
    "sent_at" TIMESTAMPTZ(6),
    "closed_at" TIMESTAMPTZ(6),
    "close_reason" TEXT,
    "created_by" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "purchase_order_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "po_line" (
    "id" UUID NOT NULL,
    "po_id" UUID NOT NULL,
    "line_no" INTEGER NOT NULL,
    "pro_id" VARCHAR(100) NOT NULL,
    "unit_name" VARCHAR(100) NOT NULL,
    "unit_num" INTEGER NOT NULL,
    "qty_base" DECIMAL(14,3) NOT NULL,
    "free_base" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "base_price" DECIMAL(14,4) NOT NULL,
    "net_price" DECIMAL(14,4) NOT NULL,
    "deal_sel" VARCHAR(120),
    "deal_id" UUID,
    "deal_snapshot" JSONB,
    "free_of_line_id" UUID,
    "eta" DATE,
    "received_base" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "closed" BOOLEAN NOT NULL DEFAULT false,
    "close_reason" TEXT,
    "note" TEXT,

    CONSTRAINT "po_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "po_round" (
    "id" UUID NOT NULL,
    "po_id" UUID NOT NULL,
    "no" INTEGER NOT NULL,
    "by" "RoundBy" NOT NULL,
    "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "note" TEXT,
    "promo" TEXT,
    "lines" JSONB NOT NULL,

    CONSTRAINT "po_round_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "goods_receipt" (
    "id" UUID NOT NULL,
    "no" VARCHAR(30) NOT NULL,
    "po_id" UUID NOT NULL,
    "supplier_id" UUID NOT NULL,
    "invoice_no" VARCHAR(60),
    "vat" BOOLEAN NOT NULL DEFAULT true,
    "received_by" VARCHAR(100) NOT NULL,
    "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approved_by" VARCHAR(100),

    CONSTRAINT "goods_receipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "goods_receipt_line" (
    "id" UUID NOT NULL,
    "receipt_id" UUID NOT NULL,
    "po_line_id" UUID NOT NULL,
    "pro_id" VARCHAR(100) NOT NULL,
    "qty_base" DECIMAL(14,3) NOT NULL,
    "unit_price" DECIMAL(14,4) NOT NULL,
    "lot_no" VARCHAR(60) NOT NULL,
    "exp_date" DATE NOT NULL,
    "location_code" VARCHAR(40) NOT NULL,
    "exceptions" TEXT[],
    "reason" TEXT,
    "scan_count" INTEGER NOT NULL DEFAULT 0,
    "scan_checked" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "goods_receipt_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "receipt_approval_request" (
    "id" UUID NOT NULL,
    "po_id" UUID NOT NULL,
    "requested_by" VARCHAR(100) NOT NULL,
    "requested_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "payload" JSONB NOT NULL,
    "status" "ReviewStatus" NOT NULL DEFAULT 'pending',
    "decided_by" VARCHAR(100),
    "decided_at" TIMESTAMPTZ(6),
    "reason" TEXT,
    "receipt_id" UUID,

    CONSTRAINT "receipt_approval_request_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "delivery_rejection" (
    "id" UUID NOT NULL,
    "no" VARCHAR(30) NOT NULL,
    "po_id" UUID NOT NULL,
    "whole" BOOLEAN NOT NULL DEFAULT false,
    "invoice_no" VARCHAR(60),
    "by" VARCHAR(100) NOT NULL,
    "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "delivery_rejection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "delivery_rejection_line" (
    "id" UUID NOT NULL,
    "rejection_id" UUID NOT NULL,
    "po_line_id" UUID NOT NULL,
    "pro_id" VARCHAR(100) NOT NULL,
    "qty_base" DECIMAL(14,3) NOT NULL,
    "reason_code" VARCHAR(40) NOT NULL,
    "note" TEXT,
    "after" "AfterReject" NOT NULL,

    CONSTRAINT "delivery_rejection_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reject_reason" (
    "code" VARCHAR(40) NOT NULL,
    "label" VARCHAR(80) NOT NULL,
    "sort" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "reject_reason_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "attachment" (
    "id" UUID NOT NULL,
    "entity_type" VARCHAR(40) NOT NULL,
    "entity_id" UUID NOT NULL,
    "kind" VARCHAR(40) NOT NULL,
    "storage_key" VARCHAR(300) NOT NULL,
    "content_type" VARCHAR(80) NOT NULL,
    "uploaded_by" VARCHAR(100) NOT NULL,
    "uploaded_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "retain_until" DATE NOT NULL,

    CONSTRAINT "attachment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app_setting" (
    "key" VARCHAR(80) NOT NULL,
    "value" JSONB NOT NULL,
    "updated_by" VARCHAR(100) NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "app_setting_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "doc_sequence" (
    "doc_type" VARCHAR(10) NOT NULL,
    "year" INTEGER NOT NULL,
    "last_no" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "doc_sequence_pkey" PRIMARY KEY ("doc_type","year")
);

-- CreateTable
CREATE TABLE "audit_log" (
    "id" BIGSERIAL NOT NULL,
    "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actor" VARCHAR(100) NOT NULL,
    "entity" VARCHAR(40) NOT NULL,
    "entity_ref" VARCHAR(60) NOT NULL,
    "action" VARCHAR(120) NOT NULL,
    "detail" JSONB,

    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "outbox" (
    "id" BIGSERIAL NOT NULL,
    "event_id" UUID NOT NULL,
    "type" VARCHAR(60) NOT NULL,
    "target" VARCHAR(40) NOT NULL,
    "payload" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" TIMESTAMPTZ(6),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "last_error" TEXT,

    CONSTRAINT "outbox_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "supplier_code_key" ON "supplier"("code");

-- CreateIndex
CREATE UNIQUE INDEX "department_supplier_id_name_key" ON "department"("supplier_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "rep_link_token_hash_key" ON "rep_link"("token_hash");

-- CreateIndex
CREATE INDEX "product_purchase_setting_supplier_id_idx" ON "product_purchase_setting"("supplier_id");

-- CreateIndex
CREATE UNIQUE INDEX "deal_pro_id_name_key" ON "deal"("pro_id", "name");

-- CreateIndex
CREATE INDEX "deal_submission_status_idx" ON "deal_submission"("status");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_order_no_key" ON "purchase_order"("no");

-- CreateIndex
CREATE INDEX "purchase_order_status_idx" ON "purchase_order"("status");

-- CreateIndex
CREATE INDEX "purchase_order_supplier_id_idx" ON "purchase_order"("supplier_id");

-- CreateIndex
CREATE INDEX "po_line_pro_id_idx" ON "po_line"("pro_id");

-- CreateIndex
CREATE UNIQUE INDEX "po_line_po_id_line_no_key" ON "po_line"("po_id", "line_no");

-- CreateIndex
CREATE UNIQUE INDEX "po_round_po_id_no_key" ON "po_round"("po_id", "no");

-- CreateIndex
CREATE UNIQUE INDEX "goods_receipt_no_key" ON "goods_receipt"("no");

-- CreateIndex
CREATE INDEX "goods_receipt_po_id_idx" ON "goods_receipt"("po_id");

-- CreateIndex
CREATE INDEX "receipt_approval_request_status_idx" ON "receipt_approval_request"("status");

-- CreateIndex
CREATE UNIQUE INDEX "delivery_rejection_no_key" ON "delivery_rejection"("no");

-- CreateIndex
CREATE INDEX "attachment_entity_type_entity_id_idx" ON "attachment"("entity_type", "entity_id");

-- CreateIndex
CREATE INDEX "audit_log_entity_entity_ref_idx" ON "audit_log"("entity", "entity_ref");

-- CreateIndex
CREATE INDEX "audit_log_at_idx" ON "audit_log"("at");

-- CreateIndex
CREATE UNIQUE INDEX "outbox_event_id_key" ON "outbox"("event_id");

-- CreateIndex
CREATE INDEX "outbox_sent_at_target_idx" ON "outbox"("sent_at", "target");

-- AddForeignKey
ALTER TABLE "department" ADD CONSTRAINT "department_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_rep" ADD CONSTRAINT "sales_rep_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "department"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rep_link" ADD CONSTRAINT "rep_link_rep_id_fkey" FOREIGN KEY ("rep_id") REFERENCES "sales_rep"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deal_free" ADD CONSTRAINT "deal_free_deal_id_fkey" FOREIGN KEY ("deal_id") REFERENCES "deal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deal_discount" ADD CONSTRAINT "deal_discount_deal_id_fkey" FOREIGN KEY ("deal_id") REFERENCES "deal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_order" ADD CONSTRAINT "purchase_order_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "po_line" ADD CONSTRAINT "po_line_po_id_fkey" FOREIGN KEY ("po_id") REFERENCES "purchase_order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "po_round" ADD CONSTRAINT "po_round_po_id_fkey" FOREIGN KEY ("po_id") REFERENCES "purchase_order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_receipt" ADD CONSTRAINT "goods_receipt_po_id_fkey" FOREIGN KEY ("po_id") REFERENCES "purchase_order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_receipt_line" ADD CONSTRAINT "goods_receipt_line_receipt_id_fkey" FOREIGN KEY ("receipt_id") REFERENCES "goods_receipt"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_rejection" ADD CONSTRAINT "delivery_rejection_po_id_fkey" FOREIGN KEY ("po_id") REFERENCES "purchase_order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_rejection_line" ADD CONSTRAINT "delivery_rejection_line_rejection_id_fkey" FOREIGN KEY ("rejection_id") REFERENCES "delivery_rejection"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ประวัติทุกการกระทำแก้/ลบไม่ได้ (SRC-0055) — กันทั้งจาก service user และ owner
CREATE FUNCTION forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME; END $$;
CREATE TRIGGER audit_log_append_only BEFORE UPDATE OR DELETE ON "audit_log" FOR EACH ROW EXECUTE FUNCTION forbid_change();

-- เหตุผลไม่รับ/ตีกลับ (spec 5.1) — เพิ่มได้ภายหลัง
INSERT INTO "reject_reason" ("code", "label", "sort") VALUES
  ('damaged', 'ชำรุด', 1), ('wrong_item', 'ผิดรายการ', 2), ('short_expiry', 'อายุสั้น', 3), ('not_ordered', 'ไม่ได้สั่ง', 4), ('other', 'อื่น ๆ', 9);
