-- CreateTable
CREATE TABLE "leave_type" (
    "id" UUID NOT NULL,
    "code" VARCHAR(30) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "paid" BOOLEAN NOT NULL DEFAULT true,
    "units" TEXT[],
    "days_per_year" DECIMAL(6,2),
    "require_years" INTEGER NOT NULL DEFAULT 0,
    "advance_days" INTEGER NOT NULL DEFAULT 0,
    "backdate_days" INTEGER NOT NULL DEFAULT 30,
    "deduct_bonus" BOOLEAN NOT NULL DEFAULT true,
    "sort" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "leave_type_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_entitlement" (
    "id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "leave_type_id" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "days" DECIMAL(6,2) NOT NULL,
    "reason" VARCHAR(300) NOT NULL,
    "by" VARCHAR(100) NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "leave_entitlement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_request" (
    "id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "leave_type_id" UUID NOT NULL,
    "unit" VARCHAR(5) NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "half_part" VARCHAR(2),
    "start_time" VARCHAR(5),
    "end_time" VARCHAR(5),
    "start_at" TIMESTAMPTZ(6) NOT NULL,
    "end_at" TIMESTAMPTZ(6) NOT NULL,
    "days" DECIMAL(7,3) NOT NULL,
    "year" INTEGER NOT NULL,
    "reason" VARCHAR(500) NOT NULL,
    "status" VARCHAR(10) NOT NULL DEFAULT 'pending',
    "flow" JSONB NOT NULL,
    "step" INTEGER NOT NULL DEFAULT 0,
    "current_approver" VARCHAR(100),
    "requested_by" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_at" TIMESTAMPTZ(6),

    CONSTRAINT "leave_request_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_action" (
    "id" BIGSERIAL NOT NULL,
    "request_id" UUID NOT NULL,
    "step" INTEGER NOT NULL,
    "action" VARCHAR(10) NOT NULL,
    "actor" VARCHAR(100) NOT NULL,
    "employee_username" VARCHAR(100) NOT NULL,
    "note" VARCHAR(500),
    "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "leave_action_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "warning_notice" (
    "id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "level" VARCHAR(10) NOT NULL,
    "subject" VARCHAR(200) NOT NULL,
    "detail" VARCHAR(2000),
    "issued_by" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voided_at" TIMESTAMPTZ(6),
    "voided_by" VARCHAR(100),
    "void_reason" VARCHAR(300),

    CONSTRAINT "warning_notice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "leave_type_code_key" ON "leave_type"("code");

-- CreateIndex
CREATE UNIQUE INDEX "leave_type_name_key" ON "leave_type"("name");

-- CreateIndex
CREATE UNIQUE INDEX "leave_entitlement_employee_id_leave_type_id_year_key" ON "leave_entitlement"("employee_id", "leave_type_id", "year");

-- CreateIndex
CREATE INDEX "leave_request_employee_id_start_at_idx" ON "leave_request"("employee_id", "start_at");

-- CreateIndex
CREATE INDEX "leave_request_status_current_approver_idx" ON "leave_request"("status", "current_approver");

-- CreateIndex
CREATE INDEX "leave_action_request_id_idx" ON "leave_action"("request_id");

-- CreateIndex
CREATE INDEX "warning_notice_employee_id_date_idx" ON "warning_notice"("employee_id", "date");

-- AddForeignKey
ALTER TABLE "leave_entitlement" ADD CONSTRAINT "leave_entitlement_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_entitlement" ADD CONSTRAINT "leave_entitlement_leave_type_id_fkey" FOREIGN KEY ("leave_type_id") REFERENCES "leave_type"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_request" ADD CONSTRAINT "leave_request_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_request" ADD CONSTRAINT "leave_request_leave_type_id_fkey" FOREIGN KEY ("leave_type_id") REFERENCES "leave_type"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_action" ADD CONSTRAINT "leave_action_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "leave_request"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "warning_notice" ADD CONSTRAINT "warning_notice_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------- กฎที่ฐานข้อมูลบังคับ (HR ช่วงที่ 2) ----------
ALTER TABLE "leave_type" ADD CONSTRAINT "leave_type_units_chk" CHECK (cardinality("units") > 0 AND "units" <@ ARRAY['full', 'half', 'hour']::text[]);
ALTER TABLE "leave_type" ADD CONSTRAINT "leave_type_num_chk" CHECK (("days_per_year" IS NULL OR "days_per_year" >= 0) AND "require_years" >= 0 AND "advance_days" >= 0 AND "backdate_days" >= 0);
ALTER TABLE "leave_entitlement" ADD CONSTRAINT "leave_entitlement_days_chk" CHECK ("days" >= 0 AND btrim("reason") <> '');
ALTER TABLE "leave_request" ADD CONSTRAINT "leave_request_unit_chk" CHECK ("unit" IN ('full', 'half', 'hour'));
ALTER TABLE "leave_request" ADD CONSTRAINT "leave_request_status_chk" CHECK ("status" IN ('pending', 'approved', 'rejected', 'cancelled'));
ALTER TABLE "leave_request" ADD CONSTRAINT "leave_request_range_chk" CHECK ("end_date" >= "start_date" AND "end_at" > "start_at" AND "days" > 0 AND btrim("reason") <> '');
ALTER TABLE "leave_request" ADD CONSTRAINT "leave_request_shape_chk" CHECK (
  ("unit" = 'full' AND "half_part" IS NULL AND "start_time" IS NULL AND "end_time" IS NULL)
  OR ("unit" = 'half' AND "start_date" = "end_date" AND "half_part" IN ('am', 'pm') AND "start_time" IS NULL)
  OR ("unit" = 'hour' AND "start_date" = "end_date" AND "half_part" IS NULL AND "start_time" < "end_time"));
ALTER TABLE "leave_action" ADD CONSTRAINT "leave_action_kind_chk" CHECK ("action" IN ('submit', 'approve', 'reject', 'cancel'));
-- อนุมัติ/ไม่อนุมัติใบลาของตัวเองไม่ได้
ALTER TABLE "leave_action" ADD CONSTRAINT "leave_action_not_self_chk" CHECK ("action" NOT IN ('approve', 'reject') OR "actor" <> "employee_username");
ALTER TABLE "warning_notice" ADD CONSTRAINT "warning_notice_chk" CHECK ("level" IN ('verbal', 'written', 'final') AND btrim("subject") <> '' AND (("voided_at" IS NULL) = ("voided_by" IS NULL)) AND ("voided_at" IS NULL OR btrim(coalesce("void_reason", '')) <> ''));

CREATE TRIGGER leave_action_append_only BEFORE UPDATE OR DELETE ON "leave_action" FOR EACH ROW EXECUTE FUNCTION forbid_change();

-- ใบลาซ้อนช่วงเวลากันเอง (ที่รอ/อนุมัติแล้ว) ไม่ได้ — ล็อกต่อพนักงานกันยื่นพร้อมกัน
CREATE FUNCTION leave_no_overlap() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."status" IN ('pending', 'approved') THEN
    PERFORM pg_advisory_xact_lock(hashtext('leave:' || NEW."employee_id"::text));
    IF EXISTS (SELECT 1 FROM "leave_request" r WHERE r."employee_id" = NEW."employee_id" AND r."id" <> NEW."id" AND r."status" IN ('pending', 'approved') AND r."start_at" < NEW."end_at" AND NEW."start_at" < r."end_at") THEN
      RAISE EXCEPTION 'leave_overlap' USING ERRCODE = '23P01';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER leave_request_no_overlap BEFORE INSERT OR UPDATE ON "leave_request" FOR EACH ROW EXECUTE FUNCTION leave_no_overlap();
-- ใบลา: แก้ได้เฉพาะสถานะ/ขั้น/ผู้อนุมัติ/เวลาตัดสิน — ช่วงวัน ประเภท จำนวนวัน แก้ไม่ได้ · ลบไม่ได้
CREATE FUNCTION leave_request_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'leave_request cannot be deleted'; END IF;
  IF (NEW."employee_id", NEW."leave_type_id", NEW."unit", NEW."start_at", NEW."end_at", NEW."days", NEW."year", NEW."reason", NEW."requested_by", NEW."created_at")
     IS DISTINCT FROM (OLD."employee_id", OLD."leave_type_id", OLD."unit", OLD."start_at", OLD."end_at", OLD."days", OLD."year", OLD."reason", OLD."requested_by", OLD."created_at") THEN
    RAISE EXCEPTION 'leave_request details are immutable';
  END IF;
  IF OLD."status" IN ('rejected', 'cancelled') THEN RAISE EXCEPTION 'leave_request is closed'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER leave_request_guard BEFORE UPDATE OR DELETE ON "leave_request" FOR EACH ROW EXECUTE FUNCTION leave_request_guard();
-- ใบเตือน: แก้ได้อย่างเดียวคือยกเลิก (ครั้งเดียว) · ลบไม่ได้
CREATE FUNCTION warning_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'warning_notice cannot be deleted'; END IF;
  IF OLD."voided_at" IS NOT NULL THEN RAISE EXCEPTION 'warning_notice already voided'; END IF;
  IF (NEW."employee_id", NEW."date", NEW."level", NEW."subject", NEW."detail", NEW."issued_by", NEW."created_at")
     IS DISTINCT FROM (OLD."employee_id", OLD."date", OLD."level", OLD."subject", OLD."detail", OLD."issued_by", OLD."created_at") THEN
    RAISE EXCEPTION 'warning_notice is immutable (void instead)';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER warning_notice_guard BEFORE UPDATE OR DELETE ON "warning_notice" FOR EACH ROW EXECUTE FUNCTION warning_guard();

-- ประเภทการลาค่าเริ่ม (แก้ได้ในหน้าตั้งค่า) · พักร้อน 6 วันเมื่อครบ 1 ปี (H-06) · ประเภทอื่นยังไม่ตั้งจำนวนวัน (รอ R15-H10)
INSERT INTO "leave_type" ("id", "code", "name", "paid", "units", "days_per_year", "require_years", "sort") VALUES
  ('00000000-0000-4000-8000-000000000101', 'sick', 'ลาป่วย', true, ARRAY['full', 'half', 'hour'], NULL, 0, 1),
  ('00000000-0000-4000-8000-000000000102', 'personal', 'ลากิจ', true, ARRAY['full', 'half', 'hour'], NULL, 0, 2),
  ('00000000-0000-4000-8000-000000000103', 'vacation', 'พักร้อน', true, ARRAY['full', 'half', 'hour'], 6, 1, 3),
  ('00000000-0000-4000-8000-000000000104', 'maternity', 'ลาคลอด', true, ARRAY['full'], NULL, 0, 4),
  ('00000000-0000-4000-8000-000000000105', 'ordination', 'ลาบวช', true, ARRAY['full'], NULL, 0, 5),
  ('00000000-0000-4000-8000-000000000106', 'unpaid', 'ลาไม่รับค่าจ้าง', false, ARRAY['full', 'half', 'hour'], NULL, 0, 6);
