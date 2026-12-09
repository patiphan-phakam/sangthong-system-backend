-- CreateEnum
CREATE TYPE "DocType" AS ENUM ('TAX_INVOICE_ABB', 'VOID_NOTE');

-- CreateEnum
CREATE TYPE "SeqScope" AS ENUM ('branch', 'terminal');

-- CreateEnum
CREATE TYPE "SeqReset" AS ENUM ('never', 'year', 'month', 'day');

-- CreateEnum
CREATE TYPE "PaymentKind" AS ENUM ('cash', 'transfer', 'qr', 'card', 'ewallet', 'other');

-- CreateEnum
CREATE TYPE "ShiftStatus" AS ENUM ('open', 'closed');

-- CreateEnum
CREATE TYPE "SaleStatus" AS ENUM ('held', 'paid', 'voided');

-- CreateEnum
CREATE TYPE "VatMode" AS ENUM ('inclusive', 'exclusive', 'none');

-- CreateTable
CREATE TABLE "branch" (
    "id" UUID NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "legal_name" VARCHAR(250),
    "tax_id" VARCHAR(13),
    "branch_no" VARCHAR(5),
    "address" TEXT,
    "phone" VARCHAR(50),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "branch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "terminal" (
    "id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "code" VARCHAR(10) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "terminal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doc_series" (
    "id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "doc_type" "DocType" NOT NULL,
    "pattern" VARCHAR(80) NOT NULL,
    "scope" "SeqScope" NOT NULL DEFAULT 'branch',
    "reset" "SeqReset" NOT NULL DEFAULT 'month',
    "start_at" INTEGER NOT NULL DEFAULT 1,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" VARCHAR(100) NOT NULL,

    CONSTRAINT "doc_series_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doc_counter" (
    "series_id" UUID NOT NULL,
    "scope_key" VARCHAR(40) NOT NULL,
    "period_key" VARCHAR(10) NOT NULL,
    "next_val" INTEGER NOT NULL,

    CONSTRAINT "doc_counter_pkey" PRIMARY KEY ("series_id","scope_key","period_key")
);

-- CreateTable
CREATE TABLE "pos_setting" (
    "scope_type" VARCHAR(10) NOT NULL,
    "scope_id" UUID NOT NULL,
    "key" VARCHAR(60) NOT NULL,
    "value" JSONB NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "updated_by" VARCHAR(100) NOT NULL,

    CONSTRAINT "pos_setting_pkey" PRIMARY KEY ("scope_type","scope_id","key")
);

-- CreateTable
CREATE TABLE "payment_method" (
    "id" UUID NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "kind" "PaymentKind" NOT NULL,
    "needs_ref" BOOLEAN NOT NULL DEFAULT false,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "payment_method_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shift_template" (
    "id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "name" VARCHAR(50) NOT NULL,
    "start_time" VARCHAR(5) NOT NULL,
    "end_time" VARCHAR(5) NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "shift_template_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shift" (
    "id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "terminal_id" UUID NOT NULL,
    "template_id" UUID,
    "status" "ShiftStatus" NOT NULL DEFAULT 'open',
    "opened_by" VARCHAR(100) NOT NULL,
    "opened_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "opening_cash" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "closed_by" VARCHAR(100),
    "closed_at" TIMESTAMPTZ(6),
    "expected" JSONB,
    "counted" JSONB,
    "diff_total" DECIMAL(12,2),
    "note" TEXT,

    CONSTRAINT "shift_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cash_movement" (
    "id" UUID NOT NULL,
    "shift_id" UUID NOT NULL,
    "kind" VARCHAR(3) NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "reason" VARCHAR(200) NOT NULL,
    "by" VARCHAR(100) NOT NULL,
    "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cash_movement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale" (
    "id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "terminal_id" UUID NOT NULL,
    "shift_id" UUID,
    "status" "SaleStatus" NOT NULL,
    "doc_no" VARCHAR(40),
    "series_id" UUID,
    "held_label" VARCHAR(60),
    "customer_id" UUID,
    "customer_code" VARCHAR(20),
    "customer_name" VARCHAR(250),
    "price_level" VARCHAR(10) NOT NULL,
    "vat_mode" "VatMode" NOT NULL,
    "items_total" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "bill_discount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "before_vat" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "vat_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "exempt_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "received" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "change" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "seller" VARCHAR(100) NOT NULL,
    "created_by" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paid_at" TIMESTAMPTZ(6),
    "voided_at" TIMESTAMPTZ(6),
    "voided_by" VARCHAR(100),
    "void_reason" VARCHAR(300),
    "void_doc_no" VARCHAR(40),
    "note" TEXT,

    CONSTRAINT "sale_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_line" (
    "id" UUID NOT NULL,
    "sale_id" UUID NOT NULL,
    "idx" INTEGER NOT NULL,
    "product_id" UUID NOT NULL,
    "product_code" VARCHAR(20) NOT NULL,
    "stock_pro_id" VARCHAR(100) NOT NULL,
    "name" VARCHAR(250) NOT NULL,
    "unit_id" UUID NOT NULL,
    "unit_name" VARCHAR(60) NOT NULL,
    "factor_to_base" DECIMAL(14,4) NOT NULL,
    "qty" DECIMAL(12,3) NOT NULL,
    "qty_base" DECIMAL(14,3) NOT NULL,
    "price_level" VARCHAR(10) NOT NULL,
    "list_price" DECIMAL(12,2),
    "price_source" VARCHAR(30),
    "unit_price" DECIMAL(12,2) NOT NULL,
    "discount_per_unit" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "line_total" DECIMAL(12,2) NOT NULL,
    "vat_rate" DECIMAL(5,2) NOT NULL,
    "avg_cost_per_base" DECIMAL(14,4),
    "below_cost" BOOLEAN NOT NULL DEFAULT false,
    "lot_no" VARCHAR(60),
    "exp_date" DATE,

    CONSTRAINT "sale_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_payment" (
    "id" UUID NOT NULL,
    "sale_id" UUID NOT NULL,
    "method_code" VARCHAR(20) NOT NULL,
    "method_name" VARCHAR(100) NOT NULL,
    "kind" "PaymentKind" NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "ref" VARCHAR(100),

    CONSTRAINT "sale_payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app_setting" (
    "key" VARCHAR(60) NOT NULL,
    "value" JSONB NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "updated_by" VARCHAR(100),

    CONSTRAINT "app_setting_pkey" PRIMARY KEY ("key")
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
    "scope" VARCHAR(40),
    "scope_ref" VARCHAR(60),

    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "outbox" (
    "id" BIGSERIAL NOT NULL,
    "event_id" UUID NOT NULL,
    "target" VARCHAR(30) NOT NULL,
    "type" VARCHAR(60) NOT NULL,
    "aggregate" VARCHAR(60) NOT NULL,
    "version" INTEGER NOT NULL,
    "payload" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" TIMESTAMPTZ(6),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "last_error" TEXT,

    CONSTRAINT "outbox_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "branch_code_key" ON "branch"("code");

-- CreateIndex
CREATE UNIQUE INDEX "terminal_branch_id_code_key" ON "terminal"("branch_id", "code");

-- CreateIndex
CREATE INDEX "doc_series_branch_id_doc_type_idx" ON "doc_series"("branch_id", "doc_type");

-- CreateIndex
CREATE UNIQUE INDEX "payment_method_code_key" ON "payment_method"("code");

-- CreateIndex
CREATE INDEX "shift_terminal_id_status_idx" ON "shift"("terminal_id", "status");

-- CreateIndex
CREATE INDEX "sale_branch_id_paid_at_idx" ON "sale"("branch_id", "paid_at");

-- CreateIndex
CREATE INDEX "sale_shift_id_idx" ON "sale"("shift_id");

-- CreateIndex
CREATE INDEX "sale_status_terminal_id_idx" ON "sale"("status", "terminal_id");

-- CreateIndex
CREATE INDEX "sale_line_sale_id_idx" ON "sale_line"("sale_id");

-- CreateIndex
CREATE INDEX "sale_line_product_id_idx" ON "sale_line"("product_id");

-- CreateIndex
CREATE INDEX "sale_payment_sale_id_idx" ON "sale_payment"("sale_id");

-- CreateIndex
CREATE INDEX "audit_log_entity_entity_ref_idx" ON "audit_log"("entity", "entity_ref");

-- CreateIndex
CREATE INDEX "audit_log_scope_scope_ref_at_idx" ON "audit_log"("scope", "scope_ref", "at");

-- CreateIndex
CREATE INDEX "audit_log_at_idx" ON "audit_log"("at");

-- CreateIndex
CREATE UNIQUE INDEX "outbox_event_id_key" ON "outbox"("event_id");

-- CreateIndex
CREATE INDEX "outbox_sent_at_idx" ON "outbox"("sent_at");

-- AddForeignKey
ALTER TABLE "terminal" ADD CONSTRAINT "terminal_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doc_counter" ADD CONSTRAINT "doc_counter_series_id_fkey" FOREIGN KEY ("series_id") REFERENCES "doc_series"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_movement" ADD CONSTRAINT "cash_movement_shift_id_fkey" FOREIGN KEY ("shift_id") REFERENCES "shift"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale" ADD CONSTRAINT "sale_shift_id_fkey" FOREIGN KEY ("shift_id") REFERENCES "shift"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_line" ADD CONSTRAINT "sale_line_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_payment" ADD CONSTRAINT "sale_payment_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ===================== กฎที่ฐานข้อมูลบังคับเอง =====================
-- เลขที่เอกสาร: ชุดรูปแบบที่ใช้อยู่ 1 ชุดต่อชนิดเอกสารต่อสาขา; เลขที่ห้ามซ้ำในสาขา
CREATE UNIQUE INDEX "doc_series_active_one" ON "doc_series" ("branch_id", "doc_type") WHERE "active";
CREATE UNIQUE INDEX "sale_doc_no_unique" ON "sale" ("branch_id", "doc_no") WHERE "doc_no" IS NOT NULL;
CREATE UNIQUE INDEX "sale_void_doc_no_unique" ON "sale" ("branch_id", "void_doc_no") WHERE "void_doc_no" IS NOT NULL;
-- เปิดกะได้ 1 กะต่อเครื่อง
CREATE UNIQUE INDEX "shift_open_one" ON "shift" ("terminal_id") WHERE "status" = 'open';

ALTER TABLE "sale_line" ADD CONSTRAINT "sale_line_qty_pos" CHECK ("qty" > 0 AND "qty_base" > 0 AND "factor_to_base" > 0);
ALTER TABLE "sale_line" ADD CONSTRAINT "sale_line_money" CHECK ("unit_price" >= 0 AND "discount_per_unit" >= 0 AND "discount_per_unit" <= "unit_price" AND "vat_rate" >= 0);
ALTER TABLE "sale" ADD CONSTRAINT "sale_money" CHECK ("bill_discount" >= 0 AND "total" >= 0 AND "received" >= 0 AND "change" >= 0);
ALTER TABLE "sale" ADD CONSTRAINT "sale_paid_has_no" CHECK ("status" = 'held' OR "doc_no" IS NOT NULL);
ALTER TABLE "sale_payment" ADD CONSTRAINT "sale_payment_pos" CHECK ("amount" > 0);
ALTER TABLE "cash_movement" ADD CONSTRAINT "cash_movement_kind" CHECK ("kind" IN ('in', 'out') AND "amount" > 0);
ALTER TABLE "doc_series" ADD CONSTRAINT "doc_series_has_seq" CHECK ("pattern" LIKE '%{SEQ%' AND "start_at" >= 1);

-- ประวัติแก้/ลบไม่ได้
CREATE FUNCTION forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME; END $$;
CREATE TRIGGER audit_log_append_only BEFORE UPDATE OR DELETE ON "audit_log" FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER cash_movement_append_only BEFORE UPDATE OR DELETE ON "cash_movement" FOR EACH ROW EXECUTE FUNCTION forbid_change();

-- บิลที่ชำระแล้ว: ห้ามลบ ห้ามแก้ยอด/รายการ — เปลี่ยนได้ทางเดียวคือ paid → voided (เติมข้อมูลการยกเลิก)
CREATE FUNCTION sale_guard() RETURNS trigger LANGUAGE plpgsql AS $$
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
       OR NEW."customer_id" IS DISTINCT FROM OLD."customer_id" OR NEW."seller" <> OLD."seller" THEN
      RAISE EXCEPTION 'sale % is paid — only void is allowed', OLD."doc_no";
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sale_lock BEFORE UPDATE OR DELETE ON "sale" FOR EACH ROW EXECUTE FUNCTION sale_guard();

-- รายการ/การชำระ แก้ได้เฉพาะตอนบิลยังเป็น held
CREATE FUNCTION sale_child_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE st "SaleStatus";
BEGIN
  SELECT "status" INTO st FROM "sale" WHERE "id" = COALESCE(NEW."sale_id", OLD."sale_id");
  IF st IS DISTINCT FROM 'held' THEN RAISE EXCEPTION '% of a % sale cannot change', TG_TABLE_NAME, st; END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sale_line_lock BEFORE INSERT OR UPDATE OR DELETE ON "sale_line" FOR EACH ROW EXECUTE FUNCTION sale_child_guard();
CREATE TRIGGER sale_payment_lock BEFORE INSERT OR UPDATE OR DELETE ON "sale_payment" FOR EACH ROW EXECUTE FUNCTION sale_child_guard();

-- ===================== ค่าเริ่มต้น (แก้ได้จากหน้าตั้งค่า) =====================
INSERT INTO "branch" ("id", "code", "name", "branch_no") VALUES ('00000000-0000-4000-8000-000000000001', 'HQ', 'สำนักงานใหญ่', '00000');
INSERT INTO "terminal" ("id", "branch_id", "code", "name") VALUES
  ('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-000000000001', 'P01', 'หน้าร้าน 1'),
  ('00000000-0000-4000-8000-000000000102', '00000000-0000-4000-8000-000000000001', 'P02', 'หน้าร้าน 2');
-- ใบกำกับภาษีอย่างย่อ: รันต่อสาขา รีเซ็ตรายเดือน ปี พ.ศ. 2 หลัก เช่น TV6912-00001
INSERT INTO "doc_series" ("id", "branch_id", "doc_type", "pattern", "scope", "reset", "created_by") VALUES
  (gen_random_uuid(), '00000000-0000-4000-8000-000000000001', 'TAX_INVOICE_ABB', 'TV{BB}{MM}-{SEQ:5}', 'branch', 'month', 'system'),
  (gen_random_uuid(), '00000000-0000-4000-8000-000000000001', 'VOID_NOTE', 'CN{BB}{MM}-{SEQ:4}', 'branch', 'month', 'system');
INSERT INTO "payment_method" ("id", "code", "name", "kind", "needs_ref", "sort_order") VALUES
  (gen_random_uuid(), 'CASH', 'เงินสด', 'cash', false, 1),
  (gen_random_uuid(), 'TRANSFER', 'โอนเงิน', 'transfer', true, 2),
  (gen_random_uuid(), 'PROMPTPAY', 'PromptPay', 'qr', false, 3),
  (gen_random_uuid(), 'CARD', 'บัตร (EDC)', 'card', true, 4),
  (gen_random_uuid(), 'EWALLET', 'TrueMoney / e-Wallet', 'ewallet', false, 5),
  (gen_random_uuid(), 'OTHER', 'อื่น ๆ', 'other', true, 9);
INSERT INTO "shift_template" ("id", "branch_id", "name", "start_time", "end_time", "sort_order") VALUES
  (gen_random_uuid(), '00000000-0000-4000-8000-000000000001', 'เช้า', '07:00', '15:00', 1),
  (gen_random_uuid(), '00000000-0000-4000-8000-000000000001', 'บ่าย', '15:00', '22:00', 2),
  (gen_random_uuid(), '00000000-0000-4000-8000-000000000001', 'ดึก', '22:00', '07:00', 3);
INSERT INTO "pos_setting" ("scope_type", "scope_id", "key", "value", "updated_at", "updated_by") VALUES
  ('branch', '00000000-0000-4000-8000-000000000001', 'vat_mode', '"inclusive"', now(), 'system'),
  ('branch', '00000000-0000-4000-8000-000000000001', 'receipt_print', '"ask"', now(), 'system'),
  ('branch', '00000000-0000-4000-8000-000000000001', 'shift_mode', '"per_user"', now(), 'system'),
  ('branch', '00000000-0000-4000-8000-000000000001', 'shift_cash_count', 'true', now(), 'system'),
  ('branch', '00000000-0000-4000-8000-000000000001', 'lot_pick_mode', '"fefo"', now(), 'system'),
  ('branch', '00000000-0000-4000-8000-000000000001', 'sales_channel', '"POS"', now(), 'system'),
  ('branch', '00000000-0000-4000-8000-000000000001', 'require_shift', 'true', now(), 'system');
