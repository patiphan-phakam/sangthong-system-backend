-- CreateEnum
CREATE TYPE "LineStatus" AS ENUM ('need_items', 'received', 'arrived', 'pending_restock', 'pending_writeoff', 'restocked', 'wait_supplier', 'at_supplier', 'supplier_ack', 'supplier_decided', 'wait_customer_choice', 'wait_return_customer', 'customer_received', 'written_off', 'closed');

-- CreateTable
CREATE TABLE "stored_file" (
    "id" UUID NOT NULL,
    "mime" VARCHAR(80) NOT NULL,
    "size" INTEGER NOT NULL,
    "path" VARCHAR(300) NOT NULL,
    "name" VARCHAR(200),
    "uploaded_by" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stored_file_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "return_reason" (
    "code" VARCHAR(30) NOT NULL,
    "label" VARCHAR(120) NOT NULL,
    "fault" VARCHAR(20) NOT NULL,
    "default_route" VARCHAR(20) NOT NULL,
    "default_comp" VARCHAR(20) NOT NULL,
    "legacy" VARCHAR(120),
    "sort" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "return_reason_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "supplier_return_policy" (
    "id" UUID NOT NULL,
    "supplier_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "valid_from" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "valid_to" TIMESTAMPTZ(6),
    "rep_name" VARCHAR(120),
    "contact" VARCHAR(200),
    "before_expiry_months" INTEGER NOT NULL DEFAULT 6,
    "after_expiry_months" INTEGER NOT NULL DEFAULT 0,
    "opened_ok" BOOLEAN NOT NULL DEFAULT false,
    "lot_match" BOOLEAN NOT NULL DEFAULT true,
    "rate_pct" DECIMAL(5,2) NOT NULL DEFAULT 100,
    "comp_types" JSONB NOT NULL,
    "mode" VARCHAR(10) NOT NULL DEFAULT 'strict',
    "sla_days" INTEGER NOT NULL DEFAULT 14,
    "docs" TEXT,
    "note" TEXT,
    "created_by" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_return_policy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_return" (
    "id" UUID NOT NULL,
    "no" VARCHAR(30) NOT NULL,
    "cus_id" VARCHAR(100) NOT NULL,
    "cus_name" VARCHAR(200) NOT NULL,
    "channel" VARCHAR(20) NOT NULL,
    "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "received_by" VARCHAR(100) NOT NULL,
    "route_name" VARCHAR(120),
    "returner_name" VARCHAR(120),
    "signature_id" UUID,
    "ship_cost_by" VARCHAR(20),
    "note" TEXT,
    "arrived_at" TIMESTAMPTZ(6),
    "closed_at" TIMESTAMPTZ(6),

    CONSTRAINT "customer_return_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_return_line" (
    "id" UUID NOT NULL,
    "rt_id" UUID NOT NULL,
    "line_no" INTEGER NOT NULL,
    "pro_id" VARCHAR(100),
    "unit_name" VARCHAR(100),
    "unit_num" INTEGER NOT NULL DEFAULT 1,
    "qty_base" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "reason" VARCHAR(30) NOT NULL,
    "reason_note" TEXT,
    "bill_id" VARCHAR(100),
    "bill_date" TIMESTAMPTZ(6),
    "price_base" DECIMAL(14,4),
    "lot_no" VARCHAR(60),
    "exp_date" DATE,
    "photo_ids" JSONB NOT NULL DEFAULT '[]',
    "status" "LineStatus" NOT NULL DEFAULT 'received',
    "out_of_policy" BOOLEAN NOT NULL DEFAULT false,
    "counted_base" DECIMAL(14,3),
    "count_note" TEXT,
    "ours" BOOLEAN,
    "condition" VARCHAR(20),
    "route" VARCHAR(20),
    "route_note" TEXT,
    "supplier_id" UUID,
    "location_code" VARCHAR(40),
    "inspected_by" VARCHAR(100),
    "inspected_at" TIMESTAMPTZ(6),
    "approved_by" VARCHAR(100),
    "comp" VARCHAR(20),
    "comp_status" VARCHAR(20) NOT NULL DEFAULT 'pending',
    "customer_choice" VARCHAR(20),

    CONSTRAINT "customer_return_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_return" (
    "id" UUID NOT NULL,
    "no" VARCHAR(30) NOT NULL,
    "supplier_id" UUID NOT NULL,
    "supplier_name" VARCHAR(200) NOT NULL,
    "policy_id" UUID,
    "status" VARCHAR(20) NOT NULL DEFAULT 'draft',
    "created_by" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" TIMESTAMPTZ(6),
    "sent_by" VARCHAR(100),
    "receiver_name" VARCHAR(120),
    "ack_no" VARCHAR(80),
    "ack_at" TIMESTAMPTZ(6),
    "closed_at" TIMESTAMPTZ(6),
    "close_reason" TEXT,

    CONSTRAINT "supplier_return_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_return_line" (
    "id" UUID NOT NULL,
    "sr_id" UUID NOT NULL,
    "rt_line_id" UUID NOT NULL,
    "pro_id" VARCHAR(100) NOT NULL,
    "qty_base" DECIMAL(14,3) NOT NULL,
    "lot_no" VARCHAR(60),
    "exp_date" DATE,
    "approved_base" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "rejected_base" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "approved_value" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "comp_type" VARCHAR(20),
    "reject_reason" TEXT,
    "decided" BOOLEAN NOT NULL DEFAULT false,
    "comp_received_base" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "cn_no" VARCHAR(60),

    CONSTRAINT "supplier_return_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_credit" (
    "id" UUID NOT NULL,
    "no" VARCHAR(30),
    "draft_no" VARCHAR(30) NOT NULL,
    "cus_id" VARCHAR(100) NOT NULL,
    "cus_name" VARCHAR(200) NOT NULL,
    "topic" VARCHAR(20) NOT NULL,
    "vat_doc" BOOLEAN NOT NULL DEFAULT false,
    "bill_id" VARCHAR(100),
    "rt_id" UUID,
    "lines" JSONB NOT NULL,
    "gross_amount" DECIMAL(14,2) NOT NULL,
    "deduct_pct" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "amount" DECIMAL(14,2) NOT NULL,
    "settle" VARCHAR(20) NOT NULL DEFAULT 'next_bill',
    "status" VARCHAR(20) NOT NULL DEFAULT 'pending_check',
    "approval_why" JSONB NOT NULL DEFAULT '[]',
    "note" TEXT,
    "created_by" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "checked_by" VARCHAR(100),
    "checked_at" TIMESTAMPTZ(6),
    "approved_by" VARCHAR(100),
    "issued_at" TIMESTAMPTZ(6),
    "reject_reason" TEXT,
    "cancel_reason" TEXT,
    "history" JSONB NOT NULL DEFAULT '[]',

    CONSTRAINT "customer_credit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_credit_allocation" (
    "id" UUID NOT NULL,
    "credit_id" UUID NOT NULL,
    "bill_ref" VARCHAR(100) NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "by" VARCHAR(100) NOT NULL,
    "note" TEXT,

    CONSTRAINT "customer_credit_allocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fulfillment" (
    "id" UUID NOT NULL,
    "rt_id" UUID NOT NULL,
    "kind" VARCHAR(20) NOT NULL,
    "line_ids" JSONB NOT NULL,
    "items" JSONB NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'pending',
    "created_by" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "delivered_at" TIMESTAMPTZ(6),
    "delivered_by" VARCHAR(100),
    "receiver_name" VARCHAR(120),
    "signature_id" UUID,
    "photo_ids" JSONB NOT NULL DEFAULT '[]',

    CONSTRAINT "fulfillment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "return_event" (
    "id" BIGSERIAL NOT NULL,
    "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actor" VARCHAR(100) NOT NULL,
    "rt_id" UUID,
    "sr_id" UUID,
    "credit_id" UUID,
    "line_id" UUID,
    "action" VARCHAR(160) NOT NULL,
    "detail" JSONB,
    "file_ids" JSONB NOT NULL DEFAULT '[]',

    CONSTRAINT "return_event_pkey" PRIMARY KEY ("id")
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
CREATE UNIQUE INDEX "supplier_return_policy_supplier_id_version_key" ON "supplier_return_policy"("supplier_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "customer_return_no_key" ON "customer_return"("no");

-- CreateIndex
CREATE INDEX "customer_return_cus_id_idx" ON "customer_return"("cus_id");

-- CreateIndex
CREATE INDEX "customer_return_received_at_idx" ON "customer_return"("received_at");

-- CreateIndex
CREATE INDEX "customer_return_line_status_idx" ON "customer_return_line"("status");

-- CreateIndex
CREATE INDEX "customer_return_line_pro_id_idx" ON "customer_return_line"("pro_id");

-- CreateIndex
CREATE INDEX "customer_return_line_bill_id_idx" ON "customer_return_line"("bill_id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_return_line_rt_id_line_no_key" ON "customer_return_line"("rt_id", "line_no");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_return_no_key" ON "supplier_return"("no");

-- CreateIndex
CREATE INDEX "supplier_return_status_idx" ON "supplier_return"("status");

-- CreateIndex
CREATE INDEX "supplier_return_ack_no_idx" ON "supplier_return"("ack_no");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_return_line_rt_line_id_key" ON "supplier_return_line"("rt_line_id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_credit_no_key" ON "customer_credit"("no");

-- CreateIndex
CREATE UNIQUE INDEX "customer_credit_draft_no_key" ON "customer_credit"("draft_no");

-- CreateIndex
CREATE INDEX "customer_credit_cus_id_idx" ON "customer_credit"("cus_id");

-- CreateIndex
CREATE INDEX "customer_credit_status_idx" ON "customer_credit"("status");

-- CreateIndex
CREATE INDEX "fulfillment_status_idx" ON "fulfillment"("status");

-- CreateIndex
CREATE INDEX "return_event_rt_id_idx" ON "return_event"("rt_id");

-- CreateIndex
CREATE INDEX "return_event_sr_id_idx" ON "return_event"("sr_id");

-- CreateIndex
CREATE INDEX "audit_log_entity_entity_ref_idx" ON "audit_log"("entity", "entity_ref");

-- CreateIndex
CREATE INDEX "audit_log_at_idx" ON "audit_log"("at");

-- CreateIndex
CREATE UNIQUE INDEX "outbox_event_id_key" ON "outbox"("event_id");

-- CreateIndex
CREATE INDEX "outbox_sent_at_target_idx" ON "outbox"("sent_at", "target");

-- AddForeignKey
ALTER TABLE "customer_return_line" ADD CONSTRAINT "customer_return_line_rt_id_fkey" FOREIGN KEY ("rt_id") REFERENCES "customer_return"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_return_line" ADD CONSTRAINT "supplier_return_line_sr_id_fkey" FOREIGN KEY ("sr_id") REFERENCES "supplier_return"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_credit_allocation" ADD CONSTRAINT "customer_credit_allocation_credit_id_fkey" FOREIGN KEY ("credit_id") REFERENCES "customer_credit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ประวัติ/timeline แก้/ลบไม่ได้ (REQ-SYSTEM-003)
CREATE FUNCTION forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME; END $$;
CREATE TRIGGER audit_log_append_only BEFORE UPDATE OR DELETE ON "audit_log" FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER return_event_append_only BEFORE UPDATE OR DELETE ON "return_event" FOR EACH ROW EXECUTE FUNCTION forbid_change();

-- สาเหตุการคืน + เส้นทาง/การชดเชยเริ่มต้น (spec ข้อ 4)
INSERT INTO "return_reason" ("code", "label", "fault", "default_route", "default_comp", "legacy", "sort") VALUES
  ('damaged', 'ชำรุดจากขนส่ง', 'warehouse', 'supplier', 'cn', 'ชำรุด', 1),
  ('wrong_item', 'คลังจัดส่งผิด (ผิดตัว/จำนวน/ขนาด/ความแรง/ล็อต)', 'warehouse', 'restock', 'cn', 'ของผิด, ไม่ได้สั่ง', 2),
  ('over', 'สินค้าเกินจำนวน', 'warehouse', 'restock', 'none', 'ของเกิน', 3),
  ('wrong_order', 'ร้านสั่งผิด', 'customer', 'restock', 'cn', 'สั่งผิด', 4),
  ('expired', 'หมดอายุ / ใกล้หมดอายุ', 'none', 'supplier', 'wait', 'หมดอายุ, อายุสั้น', 5),
  ('other', 'อื่น ๆ', 'other', 'supplier', 'wait', NULL, 9);

-- ค่าตั้ง (spec 4, 5.1 CN — ตั้งค่าได้)
INSERT INTO "app_setting" ("key", "value", "updated_by", "updated_at") VALUES
  ('cn_deduct_pct', '10', 'migration', now()),
  ('cn_approval_limit', '2000', 'migration', now()),
  ('wrong_order_days', '14', 'migration', now()),
  ('damage_report_days', '14', 'migration', now()),
  ('courier_days', '7', 'migration', now()),
  ('history_months', '6', 'migration', now()),
  ('lot_history_months', '24', 'migration', now()),
  ('stale_inspect_days', '2', 'migration', now()),
  ('supplier_cn_stale_days', '30', 'migration', now()),
  ('inactive_customer_refund_pct', '70', 'migration', now());
