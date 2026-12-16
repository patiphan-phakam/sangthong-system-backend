-- CreateTable
CREATE TABLE "vehicle_type" (
    "id" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "vehicle_type_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vehicle" (
    "id" UUID NOT NULL,
    "core_car_id" VARCHAR(100),
    "name" VARCHAR(100) NOT NULL,
    "registration" VARCHAR(100),
    "brand" VARCHAR(100),
    "model" VARCHAR(100),
    "type_id" UUID,
    "ownership" VARCHAR(20) NOT NULL DEFAULT 'own',
    "year" INTEGER,
    "color" VARCHAR(50),
    "chassis_no" VARCHAR(60),
    "engine_no" VARCHAR(60),
    "fuel_type" VARCHAR(30),
    "payload_kg" INTEGER,
    "crate_capacity" INTEGER,
    "acquired_at" DATE,
    "purchase_price" DECIMAL(14,2),
    "status" VARCHAR(20) NOT NULL DEFAULT 'active',
    "mileage" INTEGER NOT NULL DEFAULT 0,
    "mileage_at" TIMESTAMPTZ(6),
    "note" TEXT,
    "photo_file_ids" TEXT[],
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "synced_at" TIMESTAMPTZ(6),
    "sync_error" TEXT,

    CONSTRAINT "vehicle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_type" (
    "id" UUID NOT NULL,
    "code" VARCHAR(30) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "has_expiry" BOOLEAN NOT NULL DEFAULT true,
    "remind_days" INTEGER[],
    "repeat_days" INTEGER,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "document_type_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vehicle_document" (
    "id" UUID NOT NULL,
    "vehicle_id" UUID NOT NULL,
    "type_code" VARCHAR(30) NOT NULL,
    "doc_no" VARCHAR(80),
    "provider" VARCHAR(120),
    "cover_class" VARCHAR(40),
    "premium" DECIMAL(14,2),
    "start_date" DATE,
    "expiry_date" DATE,
    "file_ids" TEXT[],
    "note" TEXT,
    "replaced_by" UUID,
    "created_by" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vehicle_document_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "maintenance_item" (
    "id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "km_interval" INTEGER,
    "month_interval" INTEGER,
    "core_ac_id" VARCHAR(100),
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "maintenance_item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "maintenance_plan" (
    "id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "type_id" UUID,
    "vehicle_id" UUID,
    "km_interval" INTEGER,
    "month_interval" INTEGER,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "maintenance_plan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "maintenance_record" (
    "id" UUID NOT NULL,
    "vehicle_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "done_at" DATE NOT NULL,
    "mileage" INTEGER,
    "cost" DECIMAL(14,2),
    "shop" VARCHAR(120),
    "note" TEXT,
    "file_ids" TEXT[],
    "repair_id" UUID,
    "core_acl_id" VARCHAR(100),
    "created_by" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "maintenance_record_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mileage_reading" (
    "id" UUID NOT NULL,
    "vehicle_id" UUID NOT NULL,
    "at" TIMESTAMPTZ(6) NOT NULL,
    "mileage" INTEGER NOT NULL,
    "source" VARCHAR(20) NOT NULL,
    "anomaly" VARCHAR(200),
    "note" TEXT,
    "by" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mileage_reading_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "repair" (
    "id" UUID NOT NULL,
    "no" VARCHAR(30) NOT NULL,
    "vehicle_id" UUID NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'pending',
    "symptom" TEXT NOT NULL,
    "mileage" INTEGER,
    "reported_by" VARCHAR(100) NOT NULL,
    "reported_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "photo_ids" TEXT[],
    "inspection_id" UUID,
    "decided_by" VARCHAR(100),
    "decided_at" TIMESTAMPTZ(6),
    "decision_note" TEXT,
    "shop" VARCHAR(120),
    "lines" JSONB NOT NULL DEFAULT '[]',
    "total" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "start_at" TIMESTAMPTZ(6),
    "end_at" TIMESTAMPTZ(6),
    "receipt_ids" TEXT[],
    "note" TEXT,

    CONSTRAINT "repair_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fuel_log" (
    "id" UUID NOT NULL,
    "vehicle_id" UUID NOT NULL,
    "at" TIMESTAMPTZ(6) NOT NULL,
    "liters" DECIMAL(10,2),
    "amount" DECIMAL(14,2) NOT NULL,
    "mileage" INTEGER,
    "full_tank" BOOLEAN NOT NULL DEFAULT true,
    "station" VARCHAR(120),
    "driver_name" VARCHAR(100),
    "slip_file_ids" TEXT[],
    "source" VARCHAR(20) NOT NULL DEFAULT 'manual',
    "core_refuel_id" INTEGER,
    "by" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fuel_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "checklist_item" (
    "id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "checklist_item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inspection" (
    "id" UUID NOT NULL,
    "vehicle_id" UUID NOT NULL,
    "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "mileage" INTEGER,
    "results" JSONB NOT NULL,
    "passed" BOOLEAN NOT NULL,
    "repair_id" UUID,
    "photo_ids" TEXT[],
    "by" VARCHAR(100) NOT NULL,

    CONSTRAINT "inspection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "incident" (
    "id" UUID NOT NULL,
    "vehicle_id" UUID NOT NULL,
    "kind" VARCHAR(20) NOT NULL,
    "at" TIMESTAMPTZ(6) NOT NULL,
    "place" VARCHAR(200),
    "driver_user_id" VARCHAR(100),
    "driver_name" VARCHAR(100),
    "description" TEXT NOT NULL,
    "fine" DECIMAL(14,2),
    "damage_cost" DECIMAL(14,2),
    "claim_no" VARCHAR(60),
    "deductible" DECIMAL(14,2),
    "paid_by" VARCHAR(20),
    "status" VARCHAR(20) NOT NULL DEFAULT 'open',
    "file_ids" TEXT[],
    "by" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "incident_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "driver_license" (
    "id" UUID NOT NULL,
    "user_id" VARCHAR(100) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "license_no" VARCHAR(40),
    "license_type" VARCHAR(60),
    "expiry_date" DATE,
    "file_ids" TEXT[],
    "note" TEXT,
    "updated_by" VARCHAR(100) NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "driver_license_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stored_file" (
    "id" UUID NOT NULL,
    "mime" VARCHAR(60) NOT NULL,
    "size" INTEGER NOT NULL,
    "path" VARCHAR(200) NOT NULL,
    "name" VARCHAR(200),
    "uploaded_by" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stored_file_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doc_sequence" (
    "doc_type" VARCHAR(10) NOT NULL,
    "year" INTEGER NOT NULL,
    "last_no" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "doc_sequence_pkey" PRIMARY KEY ("doc_type","year")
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
CREATE TABLE "audit_log" (
    "id" BIGSERIAL NOT NULL,
    "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actor" VARCHAR(100) NOT NULL,
    "entity" VARCHAR(40) NOT NULL,
    "entity_ref" VARCHAR(100) NOT NULL,
    "action" VARCHAR(200) NOT NULL,
    "detail" JSONB,

    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "vehicle_type_name_key" ON "vehicle_type"("name");

-- CreateIndex
CREATE UNIQUE INDEX "vehicle_core_car_id_key" ON "vehicle"("core_car_id");

-- CreateIndex
CREATE UNIQUE INDEX "document_type_code_key" ON "document_type"("code");

-- CreateIndex
CREATE INDEX "vehicle_document_vehicle_id_type_code_idx" ON "vehicle_document"("vehicle_id", "type_code");

-- CreateIndex
CREATE UNIQUE INDEX "maintenance_item_name_key" ON "maintenance_item"("name");

-- CreateIndex
CREATE UNIQUE INDEX "maintenance_item_core_ac_id_key" ON "maintenance_item"("core_ac_id");

-- CreateIndex
CREATE UNIQUE INDEX "maintenance_plan_item_id_type_id_vehicle_id_key" ON "maintenance_plan"("item_id", "type_id", "vehicle_id");

-- CreateIndex
CREATE UNIQUE INDEX "maintenance_record_core_acl_id_key" ON "maintenance_record"("core_acl_id");

-- CreateIndex
CREATE INDEX "maintenance_record_vehicle_id_item_id_done_at_idx" ON "maintenance_record"("vehicle_id", "item_id", "done_at");

-- CreateIndex
CREATE INDEX "mileage_reading_vehicle_id_at_idx" ON "mileage_reading"("vehicle_id", "at");

-- CreateIndex
CREATE UNIQUE INDEX "repair_no_key" ON "repair"("no");

-- CreateIndex
CREATE INDEX "repair_vehicle_id_status_idx" ON "repair"("vehicle_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "fuel_log_core_refuel_id_key" ON "fuel_log"("core_refuel_id");

-- CreateIndex
CREATE INDEX "fuel_log_vehicle_id_at_idx" ON "fuel_log"("vehicle_id", "at");

-- CreateIndex
CREATE UNIQUE INDEX "checklist_item_name_key" ON "checklist_item"("name");

-- CreateIndex
CREATE INDEX "inspection_vehicle_id_at_idx" ON "inspection"("vehicle_id", "at");

-- CreateIndex
CREATE INDEX "incident_vehicle_id_at_idx" ON "incident"("vehicle_id", "at");

-- CreateIndex
CREATE UNIQUE INDEX "driver_license_user_id_key" ON "driver_license"("user_id");

-- CreateIndex
CREATE INDEX "audit_log_entity_entity_ref_idx" ON "audit_log"("entity", "entity_ref");

-- AddForeignKey
ALTER TABLE "vehicle" ADD CONSTRAINT "vehicle_type_id_fkey" FOREIGN KEY ("type_id") REFERENCES "vehicle_type"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_plan" ADD CONSTRAINT "maintenance_plan_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "maintenance_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_plan" ADD CONSTRAINT "maintenance_plan_type_id_fkey" FOREIGN KEY ("type_id") REFERENCES "vehicle_type"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- audit_log แก้/ลบไม่ได้
CREATE FUNCTION forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME; END $$;
CREATE TRIGGER audit_log_append_only BEFORE UPDATE OR DELETE ON "audit_log" FOR EACH ROW EXECUTE FUNCTION forbid_change();

-- ค่าตั้งต้น (VAL-0009) — แก้/เพิ่มได้จากหน้าตั้งค่า
INSERT INTO "vehicle_type" ("id", "name", "sort_order") VALUES
  (gen_random_uuid(), 'รถส่งของ', 1),
  (gen_random_uuid(), 'มอเตอร์ไซค์', 2),
  (gen_random_uuid(), 'รถผู้บริหาร/รถส่วนกลาง', 3),
  (gen_random_uuid(), 'รถเช่า/รถร่วม', 4);

INSERT INTO "document_type" ("id", "code", "name", "has_expiry", "remind_days", "repeat_days", "sort_order") VALUES
  (gen_random_uuid(), 'tax', 'ภาษีรถประจำปี', true, '{30,15,7}', 7, 1),
  (gen_random_uuid(), 'compulsory', 'พ.ร.บ.', true, '{30,15,7}', 7, 2),
  (gen_random_uuid(), 'insurance', 'ประกันภัย', true, '{30,15,7}', 7, 3),
  (gen_random_uuid(), 'inspection', 'ตรวจสภาพรถ (ตรอ.)', true, '{30,7}', 7, 4),
  (gen_random_uuid(), 'registration', 'เล่มทะเบียน', false, '{}', NULL, 5),
  (gen_random_uuid(), 'photo', 'รูปรถ', false, '{}', NULL, 6),
  (gen_random_uuid(), 'other', 'อื่น ๆ', false, '{}', NULL, 7);

INSERT INTO "checklist_item" ("id", "name", "sort_order") VALUES
  (gen_random_uuid(), 'ลมยาง/สภาพยาง', 1),
  (gen_random_uuid(), 'ไฟหน้า/ไฟเบรก/ไฟเลี้ยว', 2),
  (gen_random_uuid(), 'น้ำมันเครื่อง', 3),
  (gen_random_uuid(), 'น้ำในหม้อน้ำ', 4),
  (gen_random_uuid(), 'เบรก', 5),
  (gen_random_uuid(), 'ไฟเตือนหน้าปัด', 6);

-- ค่าเตือนรอบบำรุง/ใบขับขี่ (ตั้งได้)
INSERT INTO "app_setting" ("key", "value", "updated_by", "updated_at") VALUES
  ('reminders', '{"maintenanceKm": 1000, "maintenanceDays": 14, "licenseDays": [60, 30, 7], "mileageJumpPerDay": 1000, "fuelDeviationPct": 20}', 'migration', CURRENT_TIMESTAMP);
