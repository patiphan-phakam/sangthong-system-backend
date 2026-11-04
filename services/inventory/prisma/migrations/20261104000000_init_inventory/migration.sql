-- CreateEnum
CREATE TYPE "StockStatus" AS ENUM ('sellable', 'hold', 'awaiting_return', 'expired');

-- CreateEnum
CREATE TYPE "MovementType" AS ENUM ('opening', 'receive', 'claim_receive', 'sale', 'customer_return', 'supplier_return', 'adjust', 'move', 'status_change');

-- CreateEnum
CREATE TYPE "CostMethod" AS ENUM ('moving_average', 'fifo', 'lot');

-- CreateTable
CREATE TABLE "warehouse" (
    "id" UUID NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "warehouse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "location" (
    "id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "zone" VARCHAR(20),
    "shelf" VARCHAR(20),
    "slot" VARCHAR(20),
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "location_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lot" (
    "id" UUID NOT NULL,
    "pro_id" VARCHAR(100) NOT NULL,
    "lot_no" VARCHAR(60) NOT NULL,
    "exp_date" DATE,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_balance" (
    "pro_id" VARCHAR(100) NOT NULL,
    "lot_id" UUID NOT NULL,
    "location_id" UUID NOT NULL,
    "status" "StockStatus" NOT NULL DEFAULT 'sellable',
    "qty_base" DECIMAL(14,3) NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "stock_balance_pkey" PRIMARY KEY ("pro_id","lot_id","location_id","status")
);

-- CreateTable
CREATE TABLE "stock_movement" (
    "id" BIGSERIAL NOT NULL,
    "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "type" "MovementType" NOT NULL,
    "pro_id" VARCHAR(100) NOT NULL,
    "lot_id" UUID NOT NULL,
    "location_id" UUID NOT NULL,
    "status" "StockStatus" NOT NULL DEFAULT 'sellable',
    "qty_base" DECIMAL(14,3) NOT NULL,
    "unit_cost" DECIMAL(14,4),
    "ref_type" VARCHAR(30) NOT NULL,
    "ref_no" VARCHAR(60) NOT NULL,
    "event_id" UUID,
    "by" VARCHAR(100) NOT NULL,

    CONSTRAINT "stock_movement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_cost_setting" (
    "pro_id" VARCHAR(100) NOT NULL,
    "method" "CostMethod" NOT NULL,
    "updated_by" VARCHAR(100) NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "product_cost_setting_pkey" PRIMARY KEY ("pro_id")
);

-- CreateTable
CREATE TABLE "product_avg_cost" (
    "pro_id" VARCHAR(100) NOT NULL,
    "qty_base" DECIMAL(14,3) NOT NULL,
    "avg_cost" DECIMAL(14,4) NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "product_avg_cost_pkey" PRIMARY KEY ("pro_id")
);

-- CreateTable
CREATE TABLE "cost_layer" (
    "id" BIGSERIAL NOT NULL,
    "pro_id" VARCHAR(100) NOT NULL,
    "lot_id" UUID NOT NULL,
    "received_at" TIMESTAMPTZ(6) NOT NULL,
    "qty_in" DECIMAL(14,3) NOT NULL,
    "qty_remaining" DECIMAL(14,3) NOT NULL,
    "unit_cost" DECIMAL(14,4) NOT NULL,
    "ref_no" VARCHAR(60) NOT NULL,

    CONSTRAINT "cost_layer_pkey" PRIMARY KEY ("id")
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
CREATE TABLE "barcode" (
    "code" VARCHAR(60) NOT NULL,
    "pro_id" VARCHAR(100) NOT NULL,
    "unit_name" VARCHAR(100) NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "default_location_id" UUID,
    "source" VARCHAR(20) NOT NULL DEFAULT 'added',
    "created_by" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" VARCHAR(100),
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "barcode_pkey" PRIMARY KEY ("code")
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
CREATE TABLE "processed_event" (
    "event_id" UUID NOT NULL,
    "type" VARCHAR(60) NOT NULL,
    "processed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "processed_event_pkey" PRIMARY KEY ("event_id")
);

-- CreateTable
CREATE TABLE "outbox" (
    "id" BIGSERIAL NOT NULL,
    "event_id" UUID NOT NULL,
    "type" VARCHAR(60) NOT NULL,
    "payload" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" TIMESTAMPTZ(6),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "last_error" TEXT,

    CONSTRAINT "outbox_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "warehouse_code_key" ON "warehouse"("code");

-- CreateIndex
CREATE UNIQUE INDEX "location_warehouse_id_code_key" ON "location"("warehouse_id", "code");

-- CreateIndex
CREATE INDEX "lot_pro_id_exp_date_idx" ON "lot"("pro_id", "exp_date");

-- CreateIndex
CREATE UNIQUE INDEX "lot_pro_id_lot_no_exp_date_key" ON "lot"("pro_id", "lot_no", "exp_date");

-- CreateIndex
CREATE INDEX "stock_balance_pro_id_idx" ON "stock_balance"("pro_id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_movement_event_id_key" ON "stock_movement"("event_id");

-- CreateIndex
CREATE INDEX "stock_movement_pro_id_at_idx" ON "stock_movement"("pro_id", "at");

-- CreateIndex
CREATE INDEX "stock_movement_ref_type_ref_no_idx" ON "stock_movement"("ref_type", "ref_no");

-- CreateIndex
CREATE INDEX "cost_layer_pro_id_received_at_idx" ON "cost_layer"("pro_id", "received_at");

-- CreateIndex
CREATE INDEX "cost_layer_lot_id_idx" ON "cost_layer"("lot_id");

-- CreateIndex
CREATE INDEX "barcode_pro_id_idx" ON "barcode"("pro_id");

-- CreateIndex
CREATE INDEX "audit_log_entity_entity_ref_idx" ON "audit_log"("entity", "entity_ref");

-- CreateIndex
CREATE UNIQUE INDEX "outbox_event_id_key" ON "outbox"("event_id");

-- CreateIndex
CREATE INDEX "outbox_sent_at_idx" ON "outbox"("sent_at");

-- AddForeignKey
ALTER TABLE "location" ADD CONSTRAINT "location_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouse"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ประวัติทุกการกระทำแก้/ลบไม่ได้ (SRC-0055) — กันทั้งจาก service user และ owner
CREATE FUNCTION forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME; END $$;
CREATE TRIGGER audit_log_append_only BEFORE UPDATE OR DELETE ON "audit_log" FOR EACH ROW EXECUTE FUNCTION forbid_change();
-- ledger สต๊อกแก้/ลบไม่ได้ — ปรับยอดด้วยรายการใหม่เท่านั้น
CREATE TRIGGER stock_movement_append_only BEFORE UPDATE OR DELETE ON "stock_movement" FOR EACH ROW EXECUTE FUNCTION forbid_change();

-- คลังหลัก (ตอนนี้คลังเดียว) + จุดวาง "ยังไม่ระบุ" + วิธีคิดต้นทุนค่าเริ่ม
INSERT INTO "warehouse" ("id", "code", "name") VALUES ('00000000-0000-0000-0000-000000000001', 'MAIN', 'คลังหลัก');
INSERT INTO "location" ("id", "warehouse_id", "code") VALUES ('00000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000001', 'UNASSIGNED');
INSERT INTO "app_setting" ("key", "value", "updated_by", "updated_at") VALUES ('cost_method_default', '"moving_average"', 'migration', now());
