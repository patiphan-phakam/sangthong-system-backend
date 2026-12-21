-- ตารางนัดผู้แทน (ช่วงที่ 2) — VAL-0020 R19-A1/A2
CREATE TABLE "appt_host" (
    "id" UUID NOT NULL,
    "display_name" VARCHAR(120) NOT NULL,
    "username" VARCHAR(100),
    "default_location" VARCHAR(200),
    "note" VARCHAR(500),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "appt_host_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "appt_window" (
    "id" UUID NOT NULL,
    "host_id" UUID NOT NULL,
    "start_at" TIMESTAMPTZ(6) NOT NULL,
    "end_at" TIMESTAMPTZ(6) NOT NULL,
    "slot_minutes" INTEGER NOT NULL,
    "location" VARCHAR(200) NOT NULL,
    "note" VARCHAR(500),
    "series_id" UUID,
    "cancelled_at" TIMESTAMPTZ(6),
    "cancelled_by" VARCHAR(100),
    "created_by" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "appt_window_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "appointment" (
    "id" UUID NOT NULL,
    "host_id" UUID NOT NULL,
    "window_id" UUID,
    "start_at" TIMESTAMPTZ(6) NOT NULL,
    "end_at" TIMESTAMPTZ(6) NOT NULL,
    "location" VARCHAR(200) NOT NULL,
    "account_id" UUID NOT NULL,
    "account_name" VARCHAR(120) NOT NULL,
    "purchasing_rep_id" UUID NOT NULL,
    "supplier_id" UUID NOT NULL,
    "supplier_name" VARCHAR(200) NOT NULL,
    "department_name" VARCHAR(200) NOT NULL,
    "topic" VARCHAR(200) NOT NULL,
    "note" VARCHAR(1000),
    "status" VARCHAR(10) NOT NULL DEFAULT 'approved',
    "cancelled_by" VARCHAR(100),
    "cancel_reason" VARCHAR(500),
    "cancelled_at" TIMESTAMPTZ(6),
    "result_note" VARCHAR(1000),
    "reschedule_count" INTEGER NOT NULL DEFAULT 0,
    "rep_notice" VARCHAR(12),
    "rep_notice_text" VARCHAR(500),
    "staff_notice" VARCHAR(12),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "appointment_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "appt_host_username_key" ON "appt_host"("username");
CREATE INDEX "appt_window_host_id_start_at_idx" ON "appt_window"("host_id", "start_at");
CREATE INDEX "appointment_host_id_start_at_idx" ON "appointment"("host_id", "start_at");
CREATE INDEX "appointment_account_id_start_at_idx" ON "appointment"("account_id", "start_at");
ALTER TABLE "appt_window" ADD CONSTRAINT "appt_window_host_id_fkey" FOREIGN KEY ("host_id") REFERENCES "appt_host"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "appointment" ADD CONSTRAINT "appointment_host_id_fkey" FOREIGN KEY ("host_id") REFERENCES "appt_host"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "appointment" ADD CONSTRAINT "appointment_window_id_fkey" FOREIGN KEY ("window_id") REFERENCES "appt_window"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- กฎที่ฐานข้อมูลบังคับเอง
ALTER TABLE "appt_window" ADD CONSTRAINT "appt_window_time_check" CHECK ("end_at" > "start_at" AND "slot_minutes" BETWEEN 5 AND 480);
ALTER TABLE "appointment" ADD CONSTRAINT "appointment_time_check" CHECK ("end_at" > "start_at");
ALTER TABLE "appointment" ADD CONSTRAINT "appointment_status_check" CHECK ("status" IN ('approved', 'cancelled', 'done', 'no_show'));
ALTER TABLE "appointment" ADD CONSTRAINT "appointment_notice_check" CHECK (("rep_notice" IS NULL OR "rep_notice" IN ('rescheduled', 'cancelled')) AND ("staff_notice" IS NULL OR "staff_notice" IN ('booked', 'cancelled')));
-- กันจองซ้อน: ผู้รับนัด 1 คน มีนัดที่ยังไม่ยกเลิก เริ่มเวลาเดียวกันได้นัดเดียว (เวลาทับกันแบบอื่น service ตรวจใต้ advisory lock)
CREATE UNIQUE INDEX "appointment_host_slot_key" ON "appointment"("host_id", "start_at") WHERE "status" <> 'cancelled';
