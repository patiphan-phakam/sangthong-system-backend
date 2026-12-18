-- CreateTable
CREATE TABLE "department" (
    "id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "head_employee_id" UUID,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "department_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "position" (
    "id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "department_id" UUID,
    "schedule_id" UUID,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "position_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "work_schedule" (
    "id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "start_time" VARCHAR(5) NOT NULL,
    "end_time" VARCHAR(5) NOT NULL,
    "work_days" INTEGER[],
    "grace_minutes" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "work_schedule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "work_site" (
    "id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "lat" DECIMAL(9,6) NOT NULL,
    "lng" DECIMAL(9,6) NOT NULL,
    "radius_m" INTEGER NOT NULL DEFAULT 50,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "work_site_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee" (
    "id" UUID NOT NULL,
    "core_user_id" VARCHAR(60) NOT NULL,
    "username" VARCHAR(100) NOT NULL,
    "display_name" VARCHAR(200) NOT NULL,
    "nickname" VARCHAR(50),
    "department_id" UUID,
    "position_id" UUID,
    "supervisor_id" UUID,
    "employment_type" VARCHAR(10) NOT NULL DEFAULT 'monthly',
    "start_date" DATE,
    "status" VARCHAR(10) NOT NULL DEFAULT 'active',
    "resigned_on" DATE,
    "resign_reason" VARCHAR(500),
    "social_security_no" VARCHAR(20),
    "emergency_contact" JSONB,
    "shirt_size" VARCHAR(10),
    "schedule_id" UUID,
    "site_id" UUID,
    "geo_check" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "employee_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device" (
    "id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "device_key" VARCHAR(64) NOT NULL,
    "label" VARCHAR(200) NOT NULL DEFAULT '',
    "status" VARCHAR(10) NOT NULL DEFAULT 'pending',
    "requested_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_by" VARCHAR(100),
    "decided_at" TIMESTAMPTZ(6),
    "reason" VARCHAR(300),

    CONSTRAINT "device_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "time_punch" (
    "id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "kind" VARCHAR(12) NOT NULL,
    "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "work_date" DATE NOT NULL,
    "lat" DECIMAL(9,6),
    "lng" DECIMAL(9,6),
    "accuracy_m" INTEGER,
    "distance_m" INTEGER,
    "site_id" UUID,
    "device_id" UUID,
    "photo_path" VARCHAR(200),
    "source" VARCHAR(12) NOT NULL,
    "by" VARCHAR(100) NOT NULL,
    "correction_id" UUID,
    "checks" JSONB NOT NULL,
    "note" VARCHAR(300),

    CONSTRAINT "time_punch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "time_correction" (
    "id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "work_date" DATE NOT NULL,
    "kind" VARCHAR(12) NOT NULL,
    "requested_at" TIMESTAMPTZ(6) NOT NULL,
    "reason" VARCHAR(500) NOT NULL,
    "status" VARCHAR(10) NOT NULL DEFAULT 'pending',
    "requested_by" VARCHAR(100) NOT NULL,
    "decided_by" VARCHAR(100),
    "decided_at" TIMESTAMPTZ(6),
    "decision_note" VARCHAR(500),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "time_correction_pkey" PRIMARY KEY ("id")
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
CREATE UNIQUE INDEX "department_name_key" ON "department"("name");

-- CreateIndex
CREATE UNIQUE INDEX "position_name_key" ON "position"("name");

-- CreateIndex
CREATE UNIQUE INDEX "work_schedule_name_key" ON "work_schedule"("name");

-- CreateIndex
CREATE UNIQUE INDEX "work_site_name_key" ON "work_site"("name");

-- CreateIndex
CREATE UNIQUE INDEX "employee_core_user_id_key" ON "employee"("core_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "employee_username_key" ON "employee"("username");

-- CreateIndex
CREATE UNIQUE INDEX "device_employee_id_device_key_key" ON "device"("employee_id", "device_key");

-- CreateIndex
CREATE UNIQUE INDEX "time_punch_correction_id_key" ON "time_punch"("correction_id");

-- CreateIndex
CREATE INDEX "time_punch_employee_id_work_date_idx" ON "time_punch"("employee_id", "work_date");

-- CreateIndex
CREATE INDEX "time_punch_work_date_idx" ON "time_punch"("work_date");

-- CreateIndex
CREATE INDEX "time_correction_status_created_at_idx" ON "time_correction"("status", "created_at");

-- CreateIndex
CREATE INDEX "audit_log_entity_entity_ref_idx" ON "audit_log"("entity", "entity_ref");

-- AddForeignKey
ALTER TABLE "department" ADD CONSTRAINT "department_head_employee_id_fkey" FOREIGN KEY ("head_employee_id") REFERENCES "employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "position" ADD CONSTRAINT "position_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "department"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "position" ADD CONSTRAINT "position_schedule_id_fkey" FOREIGN KEY ("schedule_id") REFERENCES "work_schedule"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee" ADD CONSTRAINT "employee_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "department"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee" ADD CONSTRAINT "employee_position_id_fkey" FOREIGN KEY ("position_id") REFERENCES "position"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee" ADD CONSTRAINT "employee_supervisor_id_fkey" FOREIGN KEY ("supervisor_id") REFERENCES "employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee" ADD CONSTRAINT "employee_schedule_id_fkey" FOREIGN KEY ("schedule_id") REFERENCES "work_schedule"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee" ADD CONSTRAINT "employee_site_id_fkey" FOREIGN KEY ("site_id") REFERENCES "work_site"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device" ADD CONSTRAINT "device_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "time_punch" ADD CONSTRAINT "time_punch_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "time_punch" ADD CONSTRAINT "time_punch_site_id_fkey" FOREIGN KEY ("site_id") REFERENCES "work_site"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "time_punch" ADD CONSTRAINT "time_punch_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "time_punch" ADD CONSTRAINT "time_punch_correction_id_fkey" FOREIGN KEY ("correction_id") REFERENCES "time_correction"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "time_correction" ADD CONSTRAINT "time_correction_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------- กฎที่ฐานข้อมูลบังคับ ----------
CREATE FUNCTION forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME; END $$;
CREATE TRIGGER audit_log_append_only BEFORE UPDATE OR DELETE ON "audit_log" FOR EACH ROW EXECUTE FUNCTION forbid_change();
-- รายการลงเวลาแก้/ลบไม่ได้ — ลืมลง/ลงผิด = ขอแก้เวลา (เพิ่มรายการใหม่ source=correction)
CREATE TRIGGER time_punch_append_only BEFORE UPDATE OR DELETE ON "time_punch" FOR EACH ROW EXECUTE FUNCTION forbid_change();

ALTER TABLE "time_punch" ADD CONSTRAINT "time_punch_kind_chk" CHECK ("kind" IN ('in', 'out', 'break_start', 'break_end'));
ALTER TABLE "time_punch" ADD CONSTRAINT "time_punch_source_chk" CHECK ("source" IN ('self', 'proxy', 'correction'));
ALTER TABLE "time_punch" ADD CONSTRAINT "time_punch_correction_chk" CHECK (("source" = 'correction') = ("correction_id" IS NOT NULL));
ALTER TABLE "time_punch" ADD CONSTRAINT "time_punch_latlng_chk" CHECK ((lat IS NULL) = (lng IS NULL) AND (lat IS NULL OR (lat BETWEEN -90 AND 90 AND lng BETWEEN -180 AND 180)));
ALTER TABLE "time_correction" ADD CONSTRAINT "time_correction_kind_chk" CHECK ("kind" IN ('in', 'out', 'break_start', 'break_end'));
ALTER TABLE "time_correction" ADD CONSTRAINT "time_correction_status_chk" CHECK ("status" IN ('pending', 'approved', 'rejected', 'cancelled'));
ALTER TABLE "time_correction" ADD CONSTRAINT "time_correction_reason_chk" CHECK (btrim("reason") <> '');
-- อนุมัติ/ไม่อนุมัติ ต้องไม่ใช่คนขอเอง
ALTER TABLE "time_correction" ADD CONSTRAINT "time_correction_not_self_chk" CHECK ("decided_by" IS NULL OR "status" = 'cancelled' OR "decided_by" <> "requested_by");
ALTER TABLE "device" ADD CONSTRAINT "device_status_chk" CHECK ("status" IN ('pending', 'active', 'revoked', 'rejected'));
-- 1 คน 1 เครื่องที่ใช้อยู่ (H-01)
CREATE UNIQUE INDEX "device_one_active" ON "device"("employee_id") WHERE "status" = 'active';
ALTER TABLE "employee" ADD CONSTRAINT "employee_status_chk" CHECK ("status" IN ('active', 'resigned'));
ALTER TABLE "employee" ADD CONSTRAINT "employee_type_chk" CHECK ("employment_type" IN ('monthly', 'daily'));
ALTER TABLE "work_schedule" ADD CONSTRAINT "work_schedule_time_chk" CHECK ("start_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND "end_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND "grace_minutes" BETWEEN 0 AND 120);
ALTER TABLE "work_site" ADD CONSTRAINT "work_site_radius_chk" CHECK ("radius_m" BETWEEN 10 AND 5000);

-- ค่าเริ่ม (แก้ได้จากหน้าตั้งค่า): เวลางานร้าน 07:40 จ.–ส. (VAL-0013 H-08, VAL-0015 R15-H4)
INSERT INTO "work_schedule" ("id", "name", "start_time", "end_time", "work_days", "grace_minutes")
VALUES ('00000000-0000-4000-8000-000000000001', 'เวลางานร้าน', '07:40', '17:00', '{1,2,3,4,5,6}', 0);
