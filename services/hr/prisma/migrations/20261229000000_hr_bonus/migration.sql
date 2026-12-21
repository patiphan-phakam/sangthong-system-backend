-- HR ช่วงที่ 3 โบนัสประจำปี (VAL-0013 H-15/H-16, VAL-0017 R15-H9)
CREATE TABLE "bonus_round" (
    "id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "period_from" DATE NOT NULL,
    "period_to" DATE NOT NULL,
    "pay_date" DATE NOT NULL,
    "daily_rate" DECIMAL(10,2) NOT NULL,
    "full_days" INTEGER NOT NULL,
    "warning_days" INTEGER NOT NULL,
    "status" VARCHAR(10) NOT NULL DEFAULT 'draft',
    "note" VARCHAR(500),
    "calculated_at" TIMESTAMPTZ(6),
    "calculated_by" VARCHAR(100),
    "locked_at" TIMESTAMPTZ(6),
    "locked_by" VARCHAR(100),
    "created_by" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "bonus_round_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "bonus_round_name_key" ON "bonus_round"("name");
ALTER TABLE "bonus_round" ADD CONSTRAINT bonus_round_chk CHECK (
  length(btrim(name)) > 0 AND period_from <= period_to AND period_to - period_from <= 400 AND pay_date >= period_from
  AND daily_rate >= 0 AND full_days BETWEEN 1 AND 366 AND warning_days BETWEEN 0 AND 30 AND status IN ('draft', 'locked')
  AND (status = 'draft' OR (locked_at IS NOT NULL AND locked_by IS NOT NULL AND calculated_at IS NOT NULL))
);

CREATE TABLE "bonus_line" (
    "id" UUID NOT NULL,
    "round_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "display_name" VARCHAR(200) NOT NULL,
    "department" VARCHAR(120),
    "eligible" BOOLEAN NOT NULL,
    "reason" VARCHAR(200),
    "gross" DECIMAL(12,2) NOT NULL,
    "deduct_days" INTEGER NOT NULL,
    "absent_days" INTEGER NOT NULL,
    "leave_days" INTEGER NOT NULL,
    "warning_count" INTEGER NOT NULL,
    "deduction" DECIMAL(12,2) NOT NULL,
    "base" DECIMAL(12,2) NOT NULL,
    "adjust" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "adjust_reason" VARCHAR(300),
    "amount" DECIMAL(12,2) NOT NULL,
    "detail" JSONB NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "bonus_line_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "bonus_line_round_id_employee_id_key" ON "bonus_line"("round_id", "employee_id");
CREATE INDEX "bonus_line_employee_id_idx" ON "bonus_line"("employee_id");
ALTER TABLE "bonus_line" ADD CONSTRAINT "bonus_line_round_id_fkey" FOREIGN KEY ("round_id") REFERENCES "bonus_round"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "bonus_line" ADD CONSTRAINT "bonus_line_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bonus_line" ADD CONSTRAINT bonus_line_chk CHECK (
  amount >= 0 AND gross >= 0 AND deduction >= 0 AND deduct_days >= 0 AND absent_days >= 0 AND leave_days >= 0 AND warning_count >= 0
  AND (adjust = 0 OR length(btrim(coalesce(adjust_reason, ''))) > 0)
);

-- ล็อกรอบแล้ว: แถวโบนัสแก้/เพิ่ม/ลบไม่ได้ · ข้อมูลรอบแก้ไม่ได้ (เปิดกลับเป็น draft ได้อย่างเดียว) · ลบรอบได้เฉพาะ draft
CREATE FUNCTION bonus_line_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE st VARCHAR;
BEGIN
  SELECT status INTO st FROM "bonus_round" WHERE id = COALESCE(NEW."round_id", OLD."round_id");
  IF st = 'locked' THEN RAISE EXCEPTION 'bonus round is locked'; END IF;
  IF TG_OP = 'UPDATE' AND NEW."round_id" IS DISTINCT FROM OLD."round_id" THEN RAISE EXCEPTION 'bonus_line round cannot change'; END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
CREATE TRIGGER bonus_line_guard BEFORE INSERT OR UPDATE OR DELETE ON "bonus_line" FOR EACH ROW EXECUTE FUNCTION bonus_line_guard();

CREATE FUNCTION bonus_round_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."status" = 'locked' THEN RAISE EXCEPTION 'locked bonus round cannot be deleted'; END IF;
    RETURN OLD;
  END IF;
  IF OLD."status" = 'locked' AND (NEW."name", NEW."period_from", NEW."period_to", NEW."pay_date", NEW."daily_rate", NEW."full_days", NEW."warning_days", NEW."calculated_at")
     IS DISTINCT FROM (OLD."name", OLD."period_from", OLD."period_to", OLD."pay_date", OLD."daily_rate", OLD."full_days", OLD."warning_days", OLD."calculated_at") THEN
    RAISE EXCEPTION 'locked bonus round is immutable (reopen first)';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER bonus_round_guard BEFORE UPDATE OR DELETE ON "bonus_round" FOR EACH ROW EXECUTE FUNCTION bonus_round_guard();

-- พักร้อนไม่หักโบนัส (R15-H9) — เปลี่ยนเฉพาะประเภทค่าเริ่มที่ยังเป็นค่าตั้งต้น
UPDATE "leave_type" SET "deduct_bonus" = false WHERE "code" = 'vacation' AND "deduct_bonus" = true;
