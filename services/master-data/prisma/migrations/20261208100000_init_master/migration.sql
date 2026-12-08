-- CreateEnum
CREATE TYPE "RecordStatus" AS ENUM ('active', 'inactive', 'discontinued');

-- CreateEnum
CREATE TYPE "UomKind" AS ENUM ('count', 'weight', 'volume', 'length');

-- CreateEnum
CREATE TYPE "BarcodeKind" AS ENUM ('ean13', 'ean8', 'upca', 'gs1_128', 'gs1_datamatrix', 'qr', 'internal');

-- CreateEnum
CREATE TYPE "BarcodeSource" AS ENUM ('supplier', 'generated', 'manual', 'membersoft');

-- CreateEnum
CREATE TYPE "PartyKind" AS ENUM ('person', 'org');

-- CreateEnum
CREATE TYPE "AddressKind" AS ENUM ('billing', 'shipping', 'office');

-- CreateEnum
CREATE TYPE "GeoSource" AS ENUM ('pin', 'gps', 'geocode', 'manual');

-- CreateEnum
CREATE TYPE "CustomerPriceSource" AS ENUM ('negotiated', 'imported_membersoft');

-- CreateEnum
CREATE TYPE "PaymentTerm" AS ENUM ('cash', 'credit', 'prepaid');

-- CreateEnum
CREATE TYPE "ApprovalStatus" AS ENUM ('pending', 'approved', 'rejected');

-- CreateEnum
CREATE TYPE "PriceAlertKind" AS ENUM ('below_cost', 'special_above_level');

-- CreateTable
CREATE TABLE "uom" (
    "id" UUID NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "name_th" VARCHAR(60) NOT NULL,
    "name_en" VARCHAR(60),
    "kind" "UomKind" NOT NULL DEFAULT 'count',
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "uom_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_channel" (
    "id" UUID NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "default_price_level_id" UUID,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "sales_channel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tax_code" (
    "id" UUID NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "tax_code_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tax_rate" (
    "id" UUID NOT NULL,
    "tax_code_id" UUID NOT NULL,
    "rate" DECIMAL(5,2) NOT NULL,
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,

    CONSTRAINT "tax_rate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "brand" (
    "id" UUID NOT NULL,
    "code" VARCHAR(30) NOT NULL,
    "name_th" VARCHAR(150) NOT NULL,
    "name_en" VARCHAR(150),
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "brand_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "manufacturer" (
    "id" UUID NOT NULL,
    "code" VARCHAR(30) NOT NULL,
    "name_th" VARCHAR(200) NOT NULL,
    "name_en" VARCHAR(200),
    "country" VARCHAR(2),
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "manufacturer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_type" (
    "id" UUID NOT NULL,
    "code" VARCHAR(30) NOT NULL,
    "name_th" VARCHAR(100) NOT NULL,
    "name_en" VARCHAR(100),
    "is_drug" BOOLEAN NOT NULL DEFAULT false,
    "sort" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "product_type_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product" (
    "id" UUID NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "legacy_code" VARCHAR(30),
    "name_th" VARCHAR(250) NOT NULL,
    "name_en" VARCHAR(250),
    "generic_name" VARCHAR(250),
    "trade_name" VARCHAR(250),
    "product_type_id" UUID NOT NULL,
    "brand_id" UUID,
    "manufacturer_id" UUID,
    "sales_tax_code_id" UUID NOT NULL,
    "track_lot" BOOLEAN NOT NULL DEFAULT true,
    "track_expiry" BOOLEAN NOT NULL DEFAULT true,
    "status" "RecordStatus" NOT NULL DEFAULT 'active',
    "description" TEXT,
    "extra" JSONB,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" VARCHAR(100),
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "updated_by" VARCHAR(100),
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "product_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_unit" (
    "id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "uom_id" UUID NOT NULL,
    "unit_seq" INTEGER NOT NULL,
    "is_base" BOOLEAN NOT NULL DEFAULT false,
    "contains_qty" DECIMAL(18,4),
    "contains_unit_id" UUID,
    "factor_to_base" DECIMAL(18,4) NOT NULL,
    "locked" BOOLEAN NOT NULL DEFAULT false,
    "net_weight_g" DECIMAL(12,3),
    "gross_weight_g" DECIMAL(12,3),
    "volume_ml" DECIMAL(12,3),
    "length_cm" DECIMAL(8,2),
    "width_cm" DECIMAL(8,2),
    "height_cm" DECIMAL(8,2),
    "can_purchase" BOOLEAN NOT NULL DEFAULT true,
    "can_receive" BOOLEAN NOT NULL DEFAULT true,
    "can_sell" BOOLEAN NOT NULL DEFAULT true,
    "is_default_sale" BOOLEAN NOT NULL DEFAULT false,
    "is_default_purchase" BOOLEAN NOT NULL DEFAULT false,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "status" "RecordStatus" NOT NULL DEFAULT 'active',
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "product_unit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_unit_channel" (
    "product_unit_id" UUID NOT NULL,
    "sales_channel_id" UUID NOT NULL,
    "can_sell" BOOLEAN NOT NULL DEFAULT true,
    "visible" BOOLEAN NOT NULL DEFAULT true,
    "min_qty" DECIMAL(18,4) NOT NULL DEFAULT 1,
    "step_qty" DECIMAL(18,4) NOT NULL DEFAULT 1,

    CONSTRAINT "product_unit_channel_pkey" PRIMARY KEY ("product_unit_id","sales_channel_id")
);

-- CreateTable
CREATE TABLE "barcode" (
    "id" UUID NOT NULL,
    "code" VARCHAR(64) NOT NULL,
    "product_unit_id" UUID NOT NULL,
    "kind" "BarcodeKind" NOT NULL,
    "source" "BarcodeSource" NOT NULL,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "last_printed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" VARCHAR(100),

    CONSTRAINT "barcode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_alias" (
    "id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "alias" VARCHAR(250) NOT NULL,
    "kind" VARCHAR(20) NOT NULL DEFAULT 'synonym',

    CONSTRAINT "product_alias_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_image" (
    "id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "product_unit_id" UUID,
    "url" VARCHAR(500) NOT NULL,
    "sort" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "product_image_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "category_type" (
    "id" UUID NOT NULL,
    "code" VARCHAR(30) NOT NULL,
    "name_th" VARCHAR(100) NOT NULL,
    "name_en" VARCHAR(100),
    "allow_multiple" BOOLEAN NOT NULL DEFAULT true,
    "requires_verification" BOOLEAN NOT NULL DEFAULT false,
    "sort" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "category_type_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "category" (
    "id" UUID NOT NULL,
    "category_type_id" UUID NOT NULL,
    "parent_id" UUID,
    "code" VARCHAR(40) NOT NULL,
    "name_th" VARCHAR(150) NOT NULL,
    "name_en" VARCHAR(150),
    "path" VARCHAR(500) NOT NULL,
    "depth" INTEGER NOT NULL DEFAULT 0,
    "sort" INTEGER NOT NULL DEFAULT 0,
    "image_url" VARCHAR(500),
    "status" "RecordStatus" NOT NULL DEFAULT 'active',

    CONSTRAINT "category_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_category" (
    "product_id" UUID NOT NULL,
    "category_id" UUID NOT NULL,
    "category_type_id" UUID NOT NULL,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "verified_by" VARCHAR(100),
    "verified_at" TIMESTAMPTZ(6),

    CONSTRAINT "product_category_pkey" PRIMARY KEY ("product_id","category_id")
);

-- CreateTable
CREATE TABLE "product_drug" (
    "product_id" UUID NOT NULL,
    "fda_reg_no" VARCHAR(50),
    "dosage_form_id" UUID,
    "legal_class_id" UUID,
    "storage_condition" VARCHAR(200),
    "needs_pharmacist" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "product_drug_pkey" PRIMARY KEY ("product_id")
);

-- CreateTable
CREATE TABLE "active_ingredient" (
    "id" UUID NOT NULL,
    "generic_name" VARCHAR(200) NOT NULL,
    "name_th" VARCHAR(200),
    "atc_code" VARCHAR(10),

    CONSTRAINT "active_ingredient_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_ingredient" (
    "product_id" UUID NOT NULL,
    "ingredient_id" UUID NOT NULL,
    "strength" DECIMAL(14,4) NOT NULL,
    "strength_unit" VARCHAR(20) NOT NULL,
    "strength_basis" VARCHAR(60),
    "sort" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "product_ingredient_pkey" PRIMARY KEY ("product_id","ingredient_id")
);

-- CreateTable
CREATE TABLE "dosage_form" (
    "id" UUID NOT NULL,
    "code" VARCHAR(30) NOT NULL,
    "name_th" VARCHAR(100) NOT NULL,
    "name_en" VARCHAR(100),

    CONSTRAINT "dosage_form_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "route" (
    "id" UUID NOT NULL,
    "code" VARCHAR(30) NOT NULL,
    "name_th" VARCHAR(100) NOT NULL,
    "name_en" VARCHAR(100),

    CONSTRAINT "route_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_route" (
    "product_id" UUID NOT NULL,
    "route_id" UUID NOT NULL,

    CONSTRAINT "product_route_pkey" PRIMARY KEY ("product_id","route_id")
);

-- CreateTable
CREATE TABLE "drug_class" (
    "id" UUID NOT NULL,
    "code" VARCHAR(30) NOT NULL,
    "name_th" VARCHAR(100) NOT NULL,
    "name_en" VARCHAR(100),

    CONSTRAINT "drug_class_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_drug_class" (
    "product_id" UUID NOT NULL,
    "drug_class_id" UUID NOT NULL,

    CONSTRAINT "product_drug_class_pkey" PRIMARY KEY ("product_id","drug_class_id")
);

-- CreateTable
CREATE TABLE "legal_class" (
    "id" UUID NOT NULL,
    "code" VARCHAR(30) NOT NULL,
    "name_th" VARCHAR(150) NOT NULL,

    CONSTRAINT "legal_class_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "price_level" (
    "id" UUID NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "sort" INTEGER NOT NULL DEFAULT 0,
    "price_includes_vat" BOOLEAN NOT NULL DEFAULT true,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "price_level_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_price" (
    "id" UUID NOT NULL,
    "product_unit_id" UUID NOT NULL,
    "price_level_id" UUID NOT NULL,
    "min_qty" DECIMAL(18,4) NOT NULL DEFAULT 1,
    "price" DECIMAL(14,4) NOT NULL,
    "effective_from" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "effective_to" TIMESTAMPTZ(6),
    "reason" VARCHAR(200),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" VARCHAR(100),

    CONSTRAINT "product_price_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_price" (
    "id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "price_unit_id" UUID NOT NULL,
    "price" DECIMAL(14,4) NOT NULL,
    "condition_unit_id" UUID,
    "min_qty" DECIMAL(18,4) NOT NULL DEFAULT 1,
    "effective_from" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ended_at" TIMESTAMPTZ(6),
    "end_reason" VARCHAR(200),
    "ended_by" VARCHAR(100),
    "reset_id" UUID,
    "source" "CustomerPriceSource" NOT NULL DEFAULT 'negotiated',
    "set_by" VARCHAR(100) NOT NULL,
    "note" VARCHAR(300),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_price_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_price_reset" (
    "id" UUID NOT NULL,
    "customer_id" UUID,
    "product_id" UUID,
    "affected" INTEGER NOT NULL DEFAULT 0,
    "reason" VARCHAR(300),
    "by" VARCHAR(100) NOT NULL,
    "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_price_reset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "price_alert" (
    "id" UUID NOT NULL,
    "kind" "PriceAlertKind" NOT NULL,
    "product_unit_id" UUID NOT NULL,
    "customer_id" UUID,
    "price_source" VARCHAR(30) NOT NULL,
    "price_per_base" DECIMAL(14,4) NOT NULL,
    "cost_per_base" DECIMAL(14,4),
    "ref_type" VARCHAR(30),
    "ref_id" VARCHAR(60),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ack_by" VARCHAR(100),
    "ack_at" TIMESTAMPTZ(6),

    CONSTRAINT "price_alert_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "party" (
    "id" UUID NOT NULL,
    "kind" "PartyKind" NOT NULL,
    "legal_name" VARCHAR(250) NOT NULL,
    "tax_id" VARCHAR(13),
    "branch_no" VARCHAR(5),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "party_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "party_address" (
    "id" UUID NOT NULL,
    "party_id" UUID NOT NULL,
    "kind" "AddressKind" NOT NULL,
    "label" VARCHAR(80),
    "line1" VARCHAR(250) NOT NULL,
    "line2" VARCHAR(250),
    "subdistrict" VARCHAR(80),
    "district" VARCHAR(80),
    "province" VARCHAR(80),
    "postcode" VARCHAR(5),
    "lat" DECIMAL(9,6),
    "lng" DECIMAL(9,6),
    "geo_source" "GeoSource",
    "geo_verified_at" TIMESTAMPTZ(6),
    "geo_verified_by" VARCHAR(100),
    "pin_note" VARCHAR(300),
    "photo_url" VARCHAR(500),
    "transport_line_ref" VARCHAR(40),
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "party_address_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "party_contact" (
    "id" UUID NOT NULL,
    "party_id" UUID NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "role" VARCHAR(80),
    "phone" VARCHAR(30),
    "email" VARCHAR(150),
    "line_id" VARCHAR(80),
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "party_contact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_type" (
    "id" UUID NOT NULL,
    "code" VARCHAR(30) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "customer_type_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer" (
    "id" UUID NOT NULL,
    "party_id" UUID NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "legacy_code" VARCHAR(30),
    "display_name" VARCHAR(250) NOT NULL,
    "customer_type_id" UUID NOT NULL,
    "price_level_id" UUID NOT NULL,
    "default_channel_id" UUID,
    "sales_rep_user" VARCHAR(100),
    "status" "RecordStatus" NOT NULL DEFAULT 'active',
    "note" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "customer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_group" (
    "id" UUID NOT NULL,
    "code" VARCHAR(30) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "customer_group_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_group_member" (
    "customer_id" UUID NOT NULL,
    "group_id" UUID NOT NULL,
    "effective_from" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "effective_to" TIMESTAMPTZ(6),

    CONSTRAINT "customer_group_member_pkey" PRIMARY KEY ("customer_id","group_id","effective_from")
);

-- CreateTable
CREATE TABLE "customer_credit" (
    "customer_id" UUID NOT NULL,
    "payment_term" "PaymentTerm" NOT NULL DEFAULT 'cash',
    "credit_limit" DECIMAL(14,2),
    "credit_days" INTEGER,
    "on_hold" BOOLEAN NOT NULL DEFAULT false,
    "hold_reason" VARCHAR(200),
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "updated_by" VARCHAR(100),

    CONSTRAINT "customer_credit_pkey" PRIMARY KEY ("customer_id")
);

-- CreateTable
CREATE TABLE "supplier" (
    "id" UUID NOT NULL,
    "party_id" UUID NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "legacy_code" VARCHAR(30),
    "display_name" VARCHAR(250) NOT NULL,
    "vat_registered" BOOLEAN NOT NULL DEFAULT true,
    "default_purchase_tax_code_id" UUID,
    "payment_term_days" INTEGER,
    "min_order_amount" DECIMAL(14,2),
    "lead_time_days" INTEGER,
    "status" "RecordStatus" NOT NULL DEFAULT 'active',
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "supplier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_bank_account" (
    "id" UUID NOT NULL,
    "supplier_id" UUID NOT NULL,
    "bank_code" VARCHAR(10) NOT NULL,
    "account_no" VARCHAR(30) NOT NULL,
    "account_name" VARCHAR(200) NOT NULL,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "status" "ApprovalStatus" NOT NULL DEFAULT 'pending',
    "requested_by" VARCHAR(100) NOT NULL,
    "requested_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approved_by" VARCHAR(100),
    "approved_at" TIMESTAMPTZ(6),
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "supplier_bank_account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_product" (
    "id" UUID NOT NULL,
    "supplier_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "supplier_sku" VARCHAR(60),
    "supplier_name" VARCHAR(250),
    "purchase_unit_id" UUID,
    "moq" DECIMAL(18,4),
    "order_multiple" DECIMAL(18,4),
    "lead_time_days" INTEGER,
    "min_shelf_life_days" INTEGER,
    "is_preferred" BOOLEAN NOT NULL DEFAULT false,
    "status" "RecordStatus" NOT NULL DEFAULT 'active',

    CONSTRAINT "supplier_product_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doc_sequence" (
    "key" VARCHAR(30) NOT NULL,
    "prefix" VARCHAR(10) NOT NULL DEFAULT '',
    "next_val" BIGINT NOT NULL,
    "pad" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "doc_sequence_pkey" PRIMARY KEY ("key")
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

    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "outbox" (
    "id" BIGSERIAL NOT NULL,
    "event_id" UUID NOT NULL,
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
CREATE UNIQUE INDEX "uom_code_key" ON "uom"("code");

-- CreateIndex
CREATE UNIQUE INDEX "sales_channel_code_key" ON "sales_channel"("code");

-- CreateIndex
CREATE UNIQUE INDEX "tax_code_code_key" ON "tax_code"("code");

-- CreateIndex
CREATE UNIQUE INDEX "tax_rate_tax_code_id_effective_from_key" ON "tax_rate"("tax_code_id", "effective_from");

-- CreateIndex
CREATE UNIQUE INDEX "brand_code_key" ON "brand"("code");

-- CreateIndex
CREATE UNIQUE INDEX "manufacturer_code_key" ON "manufacturer"("code");

-- CreateIndex
CREATE UNIQUE INDEX "product_type_code_key" ON "product_type"("code");

-- CreateIndex
CREATE UNIQUE INDEX "product_code_key" ON "product"("code");

-- CreateIndex
CREATE UNIQUE INDEX "product_legacy_code_key" ON "product"("legacy_code");

-- CreateIndex
CREATE INDEX "product_product_type_id_idx" ON "product"("product_type_id");

-- CreateIndex
CREATE INDEX "product_status_idx" ON "product"("status");

-- CreateIndex
CREATE UNIQUE INDEX "product_unit_product_id_uom_id_key" ON "product_unit"("product_id", "uom_id");

-- CreateIndex
CREATE UNIQUE INDEX "product_unit_product_id_unit_seq_key" ON "product_unit"("product_id", "unit_seq");

-- CreateIndex
CREATE INDEX "barcode_code_idx" ON "barcode"("code");

-- CreateIndex
CREATE INDEX "barcode_product_unit_id_idx" ON "barcode"("product_unit_id");

-- CreateIndex
CREATE UNIQUE INDEX "product_alias_product_id_alias_key" ON "product_alias"("product_id", "alias");

-- CreateIndex
CREATE INDEX "product_image_product_id_idx" ON "product_image"("product_id");

-- CreateIndex
CREATE UNIQUE INDEX "category_type_code_key" ON "category_type"("code");

-- CreateIndex
CREATE INDEX "category_parent_id_idx" ON "category"("parent_id");

-- CreateIndex
CREATE INDEX "category_path_idx" ON "category"("path");

-- CreateIndex
CREATE UNIQUE INDEX "category_category_type_id_code_key" ON "category"("category_type_id", "code");

-- CreateIndex
CREATE INDEX "product_category_category_id_idx" ON "product_category"("category_id");

-- CreateIndex
CREATE INDEX "product_drug_fda_reg_no_idx" ON "product_drug"("fda_reg_no");

-- CreateIndex
CREATE UNIQUE INDEX "active_ingredient_generic_name_key" ON "active_ingredient"("generic_name");

-- CreateIndex
CREATE INDEX "product_ingredient_ingredient_id_idx" ON "product_ingredient"("ingredient_id");

-- CreateIndex
CREATE UNIQUE INDEX "dosage_form_code_key" ON "dosage_form"("code");

-- CreateIndex
CREATE UNIQUE INDEX "route_code_key" ON "route"("code");

-- CreateIndex
CREATE UNIQUE INDEX "drug_class_code_key" ON "drug_class"("code");

-- CreateIndex
CREATE UNIQUE INDEX "legal_class_code_key" ON "legal_class"("code");

-- CreateIndex
CREATE UNIQUE INDEX "price_level_code_key" ON "price_level"("code");

-- CreateIndex
CREATE INDEX "product_price_product_unit_id_price_level_id_effective_to_idx" ON "product_price"("product_unit_id", "price_level_id", "effective_to");

-- CreateIndex
CREATE UNIQUE INDEX "product_price_product_unit_id_price_level_id_min_qty_effect_key" ON "product_price"("product_unit_id", "price_level_id", "min_qty", "effective_from");

-- CreateIndex
CREATE INDEX "customer_price_customer_id_product_id_ended_at_idx" ON "customer_price"("customer_id", "product_id", "ended_at");

-- CreateIndex
CREATE INDEX "customer_price_product_id_ended_at_idx" ON "customer_price"("product_id", "ended_at");

-- CreateIndex
CREATE INDEX "price_alert_ack_at_created_at_idx" ON "price_alert"("ack_at", "created_at");

-- CreateIndex
CREATE INDEX "party_tax_id_idx" ON "party"("tax_id");

-- CreateIndex
CREATE INDEX "party_address_party_id_kind_idx" ON "party_address"("party_id", "kind");

-- CreateIndex
CREATE INDEX "party_contact_party_id_idx" ON "party_contact"("party_id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_type_code_key" ON "customer_type"("code");

-- CreateIndex
CREATE UNIQUE INDEX "customer_party_id_key" ON "customer"("party_id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_code_key" ON "customer"("code");

-- CreateIndex
CREATE UNIQUE INDEX "customer_legacy_code_key" ON "customer"("legacy_code");

-- CreateIndex
CREATE INDEX "customer_customer_type_id_idx" ON "customer"("customer_type_id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_group_code_key" ON "customer_group"("code");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_party_id_key" ON "supplier"("party_id");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_code_key" ON "supplier"("code");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_legacy_code_key" ON "supplier"("legacy_code");

-- CreateIndex
CREATE INDEX "supplier_bank_account_supplier_id_idx" ON "supplier_bank_account"("supplier_id");

-- CreateIndex
CREATE INDEX "supplier_product_product_id_idx" ON "supplier_product"("product_id");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_product_supplier_id_product_id_key" ON "supplier_product"("supplier_id", "product_id");

-- CreateIndex
CREATE INDEX "audit_log_entity_entity_ref_idx" ON "audit_log"("entity", "entity_ref");

-- CreateIndex
CREATE UNIQUE INDEX "outbox_event_id_key" ON "outbox"("event_id");

-- CreateIndex
CREATE INDEX "outbox_sent_at_idx" ON "outbox"("sent_at");

-- AddForeignKey
ALTER TABLE "sales_channel" ADD CONSTRAINT "sales_channel_default_price_level_id_fkey" FOREIGN KEY ("default_price_level_id") REFERENCES "price_level"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tax_rate" ADD CONSTRAINT "tax_rate_tax_code_id_fkey" FOREIGN KEY ("tax_code_id") REFERENCES "tax_code"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product" ADD CONSTRAINT "product_product_type_id_fkey" FOREIGN KEY ("product_type_id") REFERENCES "product_type"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product" ADD CONSTRAINT "product_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brand"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product" ADD CONSTRAINT "product_manufacturer_id_fkey" FOREIGN KEY ("manufacturer_id") REFERENCES "manufacturer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product" ADD CONSTRAINT "product_sales_tax_code_id_fkey" FOREIGN KEY ("sales_tax_code_id") REFERENCES "tax_code"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_unit" ADD CONSTRAINT "product_unit_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_unit" ADD CONSTRAINT "product_unit_uom_id_fkey" FOREIGN KEY ("uom_id") REFERENCES "uom"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_unit" ADD CONSTRAINT "product_unit_contains_unit_id_fkey" FOREIGN KEY ("contains_unit_id") REFERENCES "product_unit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_unit_channel" ADD CONSTRAINT "product_unit_channel_product_unit_id_fkey" FOREIGN KEY ("product_unit_id") REFERENCES "product_unit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_unit_channel" ADD CONSTRAINT "product_unit_channel_sales_channel_id_fkey" FOREIGN KEY ("sales_channel_id") REFERENCES "sales_channel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "barcode" ADD CONSTRAINT "barcode_product_unit_id_fkey" FOREIGN KEY ("product_unit_id") REFERENCES "product_unit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_alias" ADD CONSTRAINT "product_alias_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_image" ADD CONSTRAINT "product_image_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_image" ADD CONSTRAINT "product_image_product_unit_id_fkey" FOREIGN KEY ("product_unit_id") REFERENCES "product_unit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "category" ADD CONSTRAINT "category_category_type_id_fkey" FOREIGN KEY ("category_type_id") REFERENCES "category_type"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "category" ADD CONSTRAINT "category_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "category"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_category" ADD CONSTRAINT "product_category_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_category" ADD CONSTRAINT "product_category_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_drug" ADD CONSTRAINT "product_drug_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_drug" ADD CONSTRAINT "product_drug_dosage_form_id_fkey" FOREIGN KEY ("dosage_form_id") REFERENCES "dosage_form"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_drug" ADD CONSTRAINT "product_drug_legal_class_id_fkey" FOREIGN KEY ("legal_class_id") REFERENCES "legal_class"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_ingredient" ADD CONSTRAINT "product_ingredient_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_ingredient" ADD CONSTRAINT "product_ingredient_ingredient_id_fkey" FOREIGN KEY ("ingredient_id") REFERENCES "active_ingredient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_route" ADD CONSTRAINT "product_route_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_route" ADD CONSTRAINT "product_route_route_id_fkey" FOREIGN KEY ("route_id") REFERENCES "route"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_drug_class" ADD CONSTRAINT "product_drug_class_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_drug_class" ADD CONSTRAINT "product_drug_class_drug_class_id_fkey" FOREIGN KEY ("drug_class_id") REFERENCES "drug_class"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_price" ADD CONSTRAINT "product_price_product_unit_id_fkey" FOREIGN KEY ("product_unit_id") REFERENCES "product_unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_price" ADD CONSTRAINT "product_price_price_level_id_fkey" FOREIGN KEY ("price_level_id") REFERENCES "price_level"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_price" ADD CONSTRAINT "customer_price_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_price" ADD CONSTRAINT "customer_price_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_price" ADD CONSTRAINT "customer_price_price_unit_id_fkey" FOREIGN KEY ("price_unit_id") REFERENCES "product_unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_price" ADD CONSTRAINT "customer_price_condition_unit_id_fkey" FOREIGN KEY ("condition_unit_id") REFERENCES "product_unit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_price" ADD CONSTRAINT "customer_price_reset_id_fkey" FOREIGN KEY ("reset_id") REFERENCES "customer_price_reset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price_alert" ADD CONSTRAINT "price_alert_product_unit_id_fkey" FOREIGN KEY ("product_unit_id") REFERENCES "product_unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price_alert" ADD CONSTRAINT "price_alert_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "party_address" ADD CONSTRAINT "party_address_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "party"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "party_contact" ADD CONSTRAINT "party_contact_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "party"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer" ADD CONSTRAINT "customer_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "party"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer" ADD CONSTRAINT "customer_customer_type_id_fkey" FOREIGN KEY ("customer_type_id") REFERENCES "customer_type"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer" ADD CONSTRAINT "customer_price_level_id_fkey" FOREIGN KEY ("price_level_id") REFERENCES "price_level"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer" ADD CONSTRAINT "customer_default_channel_id_fkey" FOREIGN KEY ("default_channel_id") REFERENCES "sales_channel"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_group_member" ADD CONSTRAINT "customer_group_member_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_group_member" ADD CONSTRAINT "customer_group_member_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "customer_group"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_credit" ADD CONSTRAINT "customer_credit_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier" ADD CONSTRAINT "supplier_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "party"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier" ADD CONSTRAINT "supplier_default_purchase_tax_code_id_fkey" FOREIGN KEY ("default_purchase_tax_code_id") REFERENCES "tax_code"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_bank_account" ADD CONSTRAINT "supplier_bank_account_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "supplier"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_product" ADD CONSTRAINT "supplier_product_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_product" ADD CONSTRAINT "supplier_product_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_product" ADD CONSTRAINT "supplier_product_purchase_unit_id_fkey" FOREIGN KEY ("purchase_unit_id") REFERENCES "product_unit"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ═══════════ ส่วนที่ Prisma เขียนไม่ได้ (เขียนมือ) ═══════════

-- ค้นชื่อไทย/อังกฤษที่สะกดผิด — pg_trgm ต้องติดตั้งใน schema public โดย admin ก่อน (scripts/db/create-master-user.sql)
CREATE EXTENSION IF NOT EXISTS pg_trgm SCHEMA public;
CREATE INDEX "product_name_th_trgm" ON "product" USING gin ("name_th" public.gin_trgm_ops);
CREATE INDEX "product_name_en_trgm" ON "product" USING gin ("name_en" public.gin_trgm_ops);
CREATE INDEX "product_generic_trgm" ON "product" USING gin ("generic_name" public.gin_trgm_ops);
CREATE INDEX "product_alias_trgm"   ON "product_alias" USING gin ("alias" public.gin_trgm_ops);

-- บาร์โค้ด: ห้ามซ้ำเฉพาะตัวที่ active; บาร์โค้ดหลักได้ 1 ตัวต่อหน่วย
CREATE UNIQUE INDEX "barcode_code_active_uq" ON "barcode" ("code") WHERE "active";
CREATE UNIQUE INDEX "barcode_primary_per_unit_uq" ON "barcode" ("product_unit_id") WHERE "is_primary" AND "active";

-- หน่วย: หน่วยฐานได้ 1 ตัวต่อสินค้า และ factor ต้องสอดคล้อง
CREATE UNIQUE INDEX "product_unit_one_base_uq" ON "product_unit" ("product_id") WHERE "is_base";
ALTER TABLE "product_unit" ADD CONSTRAINT "product_unit_factor_chk" CHECK (
  "factor_to_base" > 0
  AND ("is_base" = ("contains_unit_id" IS NULL))
  AND ("is_base" = false OR "factor_to_base" = 1)
  AND ("contains_unit_id" IS NULL OR "contains_qty" > 0)
  AND ("contains_unit_id" IS NULL OR "contains_unit_id" <> "id")
  AND "unit_seq" BETWEEN 1 AND 999
);
CREATE UNIQUE INDEX "product_unit_default_sale_uq" ON "product_unit" ("product_id") WHERE "is_default_sale";
CREATE UNIQUE INDEX "product_unit_default_purchase_uq" ON "product_unit" ("product_id") WHERE "is_default_purchase";

-- หมวด: primary ได้ 1 ตัวต่อประเภทหมวดต่อสินค้า
CREATE UNIQUE INDEX "product_category_primary_uq" ON "product_category" ("product_id", "category_type_id") WHERE "is_primary";

-- ราคา
ALTER TABLE "product_price" ADD CONSTRAINT "product_price_chk" CHECK ("price" >= 0 AND "min_qty" > 0 AND ("effective_to" IS NULL OR "effective_to" > "effective_from"));
ALTER TABLE "customer_price" ADD CONSTRAINT "customer_price_chk" CHECK ("price" >= 0 AND "min_qty" > 0);
-- ราคาพิเศษที่ยังใช้อยู่: ลูกค้า×สินค้า×หน่วยราคา×เงื่อนไข ซ้ำไม่ได้
CREATE UNIQUE INDEX "customer_price_active_uq" ON "customer_price"
  ("customer_id", "product_id", "price_unit_id", COALESCE("condition_unit_id", '00000000-0000-0000-0000-000000000000'::uuid), "min_qty")
  WHERE "ended_at" IS NULL;

-- ที่อยู่: ค่าเริ่มต้นได้ 1 ที่ต่อประเภท; พิกัดต้องอยู่ในช่วง
CREATE UNIQUE INDEX "party_address_default_uq" ON "party_address" ("party_id", "kind") WHERE "is_default" AND "active";
ALTER TABLE "party_address" ADD CONSTRAINT "party_address_geo_chk" CHECK (
  ("lat" IS NULL) = ("lng" IS NULL) AND ("lat" IS NULL OR ("lat" BETWEEN -90 AND 90 AND "lng" BETWEEN -180 AND 180)));

-- บัญชีธนาคารผู้ขาย: default ได้ 1 บัญชี (เฉพาะที่อนุมัติแล้ว)
CREATE UNIQUE INDEX "supplier_bank_default_uq" ON "supplier_bank_account" ("supplier_id") WHERE "is_default" AND "active" AND "status" = 'approved';

-- ประวัติแก้/ลบไม่ได้: audit_log, การ reset ราคา, แจ้งเตือนราคา (ack ทำได้ผ่าน trigger ด้านล่าง)
CREATE FUNCTION forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME; END $$;
CREATE TRIGGER audit_log_append_only BEFORE UPDATE OR DELETE ON "audit_log" FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER customer_price_reset_append_only BEFORE UPDATE OR DELETE ON "customer_price_reset" FOR EACH ROW EXECUTE FUNCTION forbid_change();
-- ราคา: ห้ามลบ และห้ามแก้ตัวเลขราคา — แก้ได้แค่ปิดแถว (effective_to / ended_at ...)
CREATE FUNCTION price_close_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION '% rows cannot be deleted (close them instead)', TG_TABLE_NAME; END IF;
  IF NEW.price IS DISTINCT FROM OLD.price OR NEW.min_qty IS DISTINCT FROM OLD.min_qty OR NEW.effective_from IS DISTINCT FROM OLD.effective_from THEN
    RAISE EXCEPTION '% price/min_qty/effective_from are immutable — close the row and insert a new one', TG_TABLE_NAME;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER product_price_close_only BEFORE UPDATE OR DELETE ON "product_price" FOR EACH ROW EXECUTE FUNCTION price_close_only();
CREATE TRIGGER customer_price_close_only BEFORE UPDATE OR DELETE ON "customer_price" FOR EACH ROW EXECUTE FUNCTION price_close_only();
-- หน่วยที่ locked (ถูกใช้ในเอกสารแล้ว) ห้ามแก้ตัวคูณ
CREATE FUNCTION product_unit_lock_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.locked AND (NEW.factor_to_base IS DISTINCT FROM OLD.factor_to_base OR NEW.contains_qty IS DISTINCT FROM OLD.contains_qty
       OR NEW.contains_unit_id IS DISTINCT FROM OLD.contains_unit_id OR NEW.uom_id IS DISTINCT FROM OLD.uom_id OR NOT NEW.locked) THEN
    RAISE EXCEPTION 'product_unit % is locked (used in documents) — deactivate and add a new unit instead', OLD.id;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER product_unit_lock BEFORE UPDATE ON "product_unit" FOR EACH ROW EXECUTE FUNCTION product_unit_lock_guard();

-- ═══════════ ข้อมูลตั้งต้น ═══════════

INSERT INTO "doc_sequence" ("key", "prefix", "next_val", "pad") VALUES
  ('PRODUCT',  '',  1000001, 7),  -- รหัสสินค้า 7 หลัก ไม่มีความหมาย ไม่นำกลับมาใช้ซ้ำ
  ('CUSTOMER', 'C', 1,       6),
  ('SUPPLIER', 'S', 1,       5);

INSERT INTO "app_setting" ("key", "value", "updated_at") VALUES
  ('auto_barcode_on_create', 'true', now()),        -- หน่วยที่ไม่มีบาร์โค้ด → ออก EAN-13 ภายในให้ทันที
  ('internal_barcode_prefix', '"20"', now()),       -- GS1 restricted circulation (ใช้ภายในร้าน)
  ('price_fallback_compute', 'true', now()),        -- หน่วยไม่มีราคา → คูณจากหน่วยเล็กที่มีราคา
  ('price_below_cost_alert', 'true', now()),
  ('customer_price_manager_roles', '["owner"]', now()); -- ตั้ง/reset ราคาพิเศษ: พี่แจ็ค (ผูก role จริงตอนทำ API)

INSERT INTO "uom" ("id", "code", "name_th", "name_en", "kind") VALUES
  (gen_random_uuid(), 'BOX',    'ลัง',   'Carton',  'count'),
  (gen_random_uuid(), 'DOZ',    'โหล',   'Dozen',   'count'),
  (gen_random_uuid(), 'PACK',   'แพ็ค',  'Pack',    'count'),
  (gen_random_uuid(), 'BTL',    'ขวด',   'Bottle',  'count'),
  (gen_random_uuid(), 'CTN',    'กล่อง', 'Box',     'count'),
  (gen_random_uuid(), 'STRIP',  'แผง',   'Strip',   'count'),
  (gen_random_uuid(), 'TAB',    'เม็ด',  'Tablet',  'count'),
  (gen_random_uuid(), 'CAP',    'แคปซูล','Capsule', 'count'),
  (gen_random_uuid(), 'SACHET', 'ซอง',   'Sachet',  'count'),
  (gen_random_uuid(), 'TUBE',   'หลอด',  'Tube',    'count'),
  (gen_random_uuid(), 'PCS',    'ชิ้น',  'Piece',   'count');

INSERT INTO "price_level" ("id", "code", "name", "sort", "price_includes_vat") VALUES
  (gen_random_uuid(), 'P1', 'ราคา 1', 1, true),
  (gen_random_uuid(), 'P2', 'ราคา 2', 2, true),
  (gen_random_uuid(), 'P3', 'ราคา 3', 3, true),
  (gen_random_uuid(), 'P4', 'ราคา 4', 4, true),
  (gen_random_uuid(), 'P5', 'ราคา 5', 5, true),
  (gen_random_uuid(), 'P6', 'ราคา 6', 6, true);

INSERT INTO "sales_channel" ("id", "code", "name", "default_price_level_id") VALUES
  (gen_random_uuid(), 'POS',        'หน้าร้าน',          (SELECT "id" FROM "price_level" WHERE "code" = 'P1')),
  (gen_random_uuid(), 'ECOM',       'ecommerce',         (SELECT "id" FROM "price_level" WHERE "code" = 'P1')),
  (gen_random_uuid(), 'REP_APP',    'เซลล์/ผู้แทน',       NULL),
  (gen_random_uuid(), 'MEMBERSOFT', 'Membersoft (เดิม)', NULL);

INSERT INTO "tax_code" ("id", "code", "name") VALUES
  (gen_random_uuid(), 'VAT7',         'ภาษีมูลค่าเพิ่ม 7%'),
  (gen_random_uuid(), 'VAT0',         'อัตรา 0%'),
  (gen_random_uuid(), 'EXEMPT',       'ยกเว้น VAT'),
  (gen_random_uuid(), 'NON_VAT',      'ไม่มี VAT (ผู้ขายไม่จด VAT)'),
  (gen_random_uuid(), 'OUT_OF_SCOPE', 'ไม่อยู่ในขอบเขต VAT');
INSERT INTO "tax_rate" ("id", "tax_code_id", "rate", "effective_from")
  SELECT gen_random_uuid(), "id", CASE "code" WHEN 'VAT7' THEN 7 ELSE 0 END, DATE '2000-01-01' FROM "tax_code";

INSERT INTO "product_type" ("id", "code", "name_th", "name_en", "is_drug", "sort") VALUES
  (gen_random_uuid(), 'DRUG',           'ยาแผนปัจจุบัน',          'Modern medicine', true,  1),
  (gen_random_uuid(), 'HERBAL',         'ยาสมุนไพร',              'Herbal medicine', true,  2),
  (gen_random_uuid(), 'SUPPLEMENT',     'วิตามินและอาหารเสริม',     'Supplement',      false, 3),
  (gen_random_uuid(), 'DEVICE',         'เครื่องมือแพทย์',          'Medical device',  false, 4),
  (gen_random_uuid(), 'MEDICAL_SUPPLY', 'เวชภัณฑ์',                'Medical supply',  false, 5),
  (gen_random_uuid(), 'COSMETIC',       'เครื่องสำอาง',             'Cosmetic',        false, 6),
  (gen_random_uuid(), 'HEALTHCARE',     'ผลิตภัณฑ์ดูแลสุขภาพ',      'Health care',     false, 7),
  (gen_random_uuid(), 'MOM_BABY',       'แม่และเด็ก',              'Mother & baby',   false, 8),
  (gen_random_uuid(), 'GENERAL',        'สินค้าทั่วไป',             'General',         false, 9);

INSERT INTO "category_type" ("id", "code", "name_th", "name_en", "requires_verification", "sort") VALUES
  (gen_random_uuid(), 'THERAPEUTIC', 'กลุ่มการรักษา', 'Therapeutic', false, 1),
  (gen_random_uuid(), 'BODY_SYSTEM', 'ระบบร่างกาย',  'Body system', false, 2),
  (gen_random_uuid(), 'SYMPTOM',     'อาการ',        'Symptom',     true,  3),
  (gen_random_uuid(), 'MARKETING',   'การตลาด',      'Marketing',   false, 4),
  (gen_random_uuid(), 'CUSTOM',      'กำหนดเอง',     'Custom',      false, 5);

INSERT INTO "customer_type" ("id", "code", "name") VALUES
  (gen_random_uuid(), 'RETAIL',        'ลูกค้าปลีก'),
  (gen_random_uuid(), 'PHARMACY',      'ร้านขายยา'),
  (gen_random_uuid(), 'CLINIC',        'คลินิก'),
  (gen_random_uuid(), 'HOSPITAL',      'โรงพยาบาล'),
  (gen_random_uuid(), 'WHOLESALE',     'ร้านค้าส่ง'),
  (gen_random_uuid(), 'GENERAL_STORE', 'ร้านค้าทั่วไป');
