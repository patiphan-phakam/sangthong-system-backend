-- ตารางขนส่ง + เบี้ยกลับเร็ว (VAL-0025 R23-R1–R4, R23-D1 · SRC-0111 Q-0386)
CREATE TABLE "transport_member" (
    "employee_id" UUID NOT NULL,
    "role" VARCHAR(10) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "updated_by" VARCHAR(100) NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "transport_member_pkey" PRIMARY KEY ("employee_id"),
    CONSTRAINT transport_member_role_chk CHECK (role IN ('driver', 'helper'))
);

CREATE TABLE "transport_line" (
    "tptl_id" VARCHAR(100) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "tier" VARCHAR(5) NOT NULL,
    "weekdays" INTEGER[],
    "solo" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "updated_by" VARCHAR(100) NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "transport_line_pkey" PRIMARY KEY ("tptl_id"),
    CONSTRAINT transport_line_tier_chk CHECK (tier IN ('near', 'mid', 'far')),
    CONSTRAINT transport_line_weekdays_chk CHECK (weekdays <@ ARRAY[1,2,3,4,5,6,7])
);

CREATE TABLE "transport_knows" (
    "employee_id" UUID NOT NULL,
    "tptl_id" VARCHAR(100) NOT NULL,
    "set_by" VARCHAR(100) NOT NULL,
    "set_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "transport_knows_pkey" PRIMARY KEY ("employee_id", "tptl_id")
);

CREATE TABLE "transport_roster" (
    "id" UUID NOT NULL,
    "month" VARCHAR(7) NOT NULL,
    "status" VARCHAR(10) NOT NULL DEFAULT 'draft',
    "pairs" JSONB NOT NULL DEFAULT '[]',
    "note" VARCHAR(500),
    "created_by" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" VARCHAR(100),
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "published_by" VARCHAR(100),
    "published_at" TIMESTAMPTZ(6),
    CONSTRAINT "transport_roster_pkey" PRIMARY KEY ("id"),
    CONSTRAINT transport_roster_month_chk CHECK (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
    CONSTRAINT transport_roster_status_chk CHECK (status IN ('draft', 'published'))
);
CREATE UNIQUE INDEX "transport_roster_month_key" ON "transport_roster"("month");

CREATE TABLE "transport_assignment" (
    "id" UUID NOT NULL,
    "roster_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "tptl_id" VARCHAR(100) NOT NULL,
    "employee_ids" UUID[],
    "note" VARCHAR(300),
    "updated_by" VARCHAR(100) NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "transport_assignment_pkey" PRIMARY KEY ("id"),
    CONSTRAINT transport_assignment_people_chk CHECK (cardinality(employee_ids) BETWEEN 1 AND 3)
);
CREATE UNIQUE INDEX "transport_assignment_roster_id_date_tptl_id_key" ON "transport_assignment"("roster_id", "date", "tptl_id");
CREATE INDEX "transport_assignment_date_idx" ON "transport_assignment"("date");

CREATE TABLE "return_checkin" (
    "id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "work_date" DATE NOT NULL,
    "at" TIMESTAMPTZ(6) NOT NULL,
    "source" VARCHAR(10) NOT NULL,
    "lat" DECIMAL(9,6),
    "lng" DECIMAL(9,6),
    "distance_m" INTEGER,
    "by" VARCHAR(100) NOT NULL,
    "note" VARCHAR(300),
    "checks" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "return_checkin_pkey" PRIMARY KEY ("id"),
    CONSTRAINT return_checkin_source_chk CHECK (source IN ('self', 'manual', 'cancel')),
    -- คนจัดคีย์/ยกเลิกต้องมีเหตุผล
    CONSTRAINT return_checkin_note_chk CHECK (source = 'self' OR length(btrim(coalesce(note, ''))) > 0)
);
CREATE INDEX "return_checkin_employee_id_work_date_idx" ON "return_checkin"("employee_id", "work_date");
CREATE INDEX "return_checkin_work_date_idx" ON "return_checkin"("work_date");

ALTER TABLE "transport_member" ADD CONSTRAINT "transport_member_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "transport_knows" ADD CONSTRAINT "transport_knows_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "transport_assignment" ADD CONSTRAINT "transport_assignment_roster_id_fkey" FOREIGN KEY ("roster_id") REFERENCES "transport_roster"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "return_checkin" ADD CONSTRAINT "return_checkin_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- เช็กอินแก้/ลบไม่ได้ — แก้ = เพิ่มรายการ manual, ยกเลิก = รายการ cancel
CREATE TRIGGER return_checkin_append_only BEFORE UPDATE OR DELETE ON "return_checkin" FOR EACH ROW EXECUTE FUNCTION forbid_change();
