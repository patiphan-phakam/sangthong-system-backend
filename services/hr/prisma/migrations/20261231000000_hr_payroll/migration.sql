-- CreateTable
CREATE TABLE "pay_profile" (
    "employee_id" UUID NOT NULL,
    "salary" DECIMAL(12,2),
    "daily_wage" DECIMAL(10,2),
    "pay_method" VARCHAR(10) NOT NULL DEFAULT 'transfer',
    "bank_code" VARCHAR(10),
    "bank_account_no" VARCHAR(20),
    "bank_account_name" VARCHAR(200),
    "sso_enrolled" BOOLEAN NOT NULL DEFAULT true,
    "diligence_approved_on" DATE,
    "diligence_approved_by" VARCHAR(100),
    "diligence_snooze" DATE,
    "updated_by" VARCHAR(100) NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "pay_profile_pkey" PRIMARY KEY ("employee_id")
);

-- CreateTable
CREATE TABLE "pay_bank_change" (
    "id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "pay_method" VARCHAR(10) NOT NULL,
    "bank_code" VARCHAR(10),
    "bank_account_no" VARCHAR(20),
    "bank_account_name" VARCHAR(200),
    "reason" VARCHAR(300) NOT NULL,
    "status" VARCHAR(10) NOT NULL DEFAULT 'pending',
    "requested_by" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_by" VARCHAR(100),
    "decided_at" TIMESTAMPTZ(6),
    "decision_note" VARCHAR(300),

    CONSTRAINT "pay_bank_change_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pay_advance" (
    "id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "kind" VARCHAR(10) NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "installment" DECIMAL(12,2),
    "reason" VARCHAR(500) NOT NULL,
    "status" VARCHAR(10) NOT NULL DEFAULT 'pending',
    "requested_by" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_by" VARCHAR(100),
    "decided_at" TIMESTAMPTZ(6),
    "decision_note" VARCHAR(500),

    CONSTRAINT "pay_advance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pay_round" (
    "id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "month" VARCHAR(7) NOT NULL,
    "half" INTEGER NOT NULL,
    "period_from" DATE NOT NULL,
    "period_to" DATE NOT NULL,
    "pay_date" DATE NOT NULL,
    "status" VARCHAR(10) NOT NULL DEFAULT 'draft',
    "note" VARCHAR(500),
    "warnings" JSONB NOT NULL DEFAULT '[]',
    "calculated_at" TIMESTAMPTZ(6),
    "calculated_by" VARCHAR(100),
    "approved_at" TIMESTAMPTZ(6),
    "approved_by" VARCHAR(100),
    "paid_at" TIMESTAMPTZ(6),
    "paid_by" VARCHAR(100),
    "created_by" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pay_round_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pay_line" (
    "id" UUID NOT NULL,
    "round_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "display_name" VARCHAR(200) NOT NULL,
    "department" VARCHAR(120),
    "employment_type" VARCHAR(10) NOT NULL,
    "pay_method" VARCHAR(10) NOT NULL,
    "bank" JSONB,
    "wage" DECIMAL(12,2) NOT NULL,
    "earnings" DECIMAL(12,2) NOT NULL,
    "deductions" DECIMAL(12,2) NOT NULL,
    "net" DECIMAL(12,2) NOT NULL,
    "items" JSONB NOT NULL,
    "detail" JSONB NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "pay_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pay_manual_item" (
    "id" UUID NOT NULL,
    "line_id" UUID NOT NULL,
    "kind" VARCHAR(10) NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "label" VARCHAR(200) NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "reason" VARCHAR(300) NOT NULL,
    "by" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pay_manual_item_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "pay_bank_change_status_idx" ON "pay_bank_change"("status");

-- CreateIndex
CREATE INDEX "pay_advance_employee_id_status_idx" ON "pay_advance"("employee_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "pay_round_name_key" ON "pay_round"("name");

-- CreateIndex
CREATE UNIQUE INDEX "pay_round_month_half_key" ON "pay_round"("month", "half");

-- CreateIndex
CREATE INDEX "pay_line_employee_id_idx" ON "pay_line"("employee_id");

-- CreateIndex
CREATE UNIQUE INDEX "pay_line_round_id_employee_id_key" ON "pay_line"("round_id", "employee_id");

-- CreateIndex
CREATE INDEX "pay_manual_item_line_id_idx" ON "pay_manual_item"("line_id");

-- AddForeignKey
ALTER TABLE "pay_profile" ADD CONSTRAINT "pay_profile_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pay_bank_change" ADD CONSTRAINT "pay_bank_change_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pay_advance" ADD CONSTRAINT "pay_advance_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pay_line" ADD CONSTRAINT "pay_line_round_id_fkey" FOREIGN KEY ("round_id") REFERENCES "pay_round"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pay_line" ADD CONSTRAINT "pay_line_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pay_manual_item" ADD CONSTRAINT "pay_manual_item_line_id_fkey" FOREIGN KEY ("line_id") REFERENCES "pay_line"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- กฎใน DB (HR ช่วงที่ 5)
ALTER TABLE "pay_profile" ADD CONSTRAINT pay_profile_chk CHECK (
  pay_method IN ('transfer', 'cash') AND (salary IS NULL OR salary >= 0) AND (daily_wage IS NULL OR daily_wage >= 0)
  AND (pay_method = 'cash' OR bank_account_no IS NULL OR length(btrim(bank_account_no)) > 0)
);
ALTER TABLE "pay_bank_change" ADD CONSTRAINT pay_bank_change_chk CHECK (
  pay_method IN ('transfer', 'cash') AND status IN ('pending', 'approved', 'rejected', 'cancelled')
  AND (pay_method = 'cash' OR (bank_code IS NOT NULL AND bank_account_no ~ '^[0-9]{6,20}$' AND length(btrim(coalesce(bank_account_name, ''))) > 0))
  AND (status NOT IN ('approved', 'rejected') OR (decided_by IS NOT NULL AND decided_by <> requested_by))
);
ALTER TABLE "pay_advance" ADD CONSTRAINT pay_advance_chk CHECK (
  kind IN ('advance', 'loan') AND status IN ('pending', 'approved', 'rejected', 'cancelled') AND amount > 0
  AND (kind = 'advance' OR (installment IS NOT NULL AND installment > 0 AND installment <= amount))
  AND (status NOT IN ('approved', 'rejected') OR decided_by IS NOT NULL)
);
ALTER TABLE "pay_round" ADD CONSTRAINT pay_round_chk CHECK (
  half IN (1, 2) AND status IN ('draft', 'approved', 'paid') AND period_from <= period_to AND month ~ '^[0-9]{4}-[0-9]{2}$'
  AND (status = 'draft' OR (approved_by IS NOT NULL AND calculated_at IS NOT NULL)) AND (status <> 'paid' OR paid_by IS NOT NULL)
);
ALTER TABLE "pay_manual_item" ADD CONSTRAINT pay_manual_item_chk CHECK (
  kind IN ('earning', 'deduction') AND amount > 0 AND length(btrim(reason)) > 0
);

-- รอบที่อนุมัติ/จ่ายแล้ว: แถวเงินเดือนและรายการที่ใส่เองแก้/เพิ่ม/ลบไม่ได้ · จ่ายแล้วแก้รอบไม่ได้ ลบไม่ได้ · อนุมัติแล้วกลับเป็น draft ได้ (เปิดแก้) ไปจ่ายแล้วได้
CREATE FUNCTION pay_line_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE st VARCHAR;
BEGIN
  SELECT status INTO st FROM "pay_round" WHERE id = COALESCE(NEW."round_id", OLD."round_id");
  IF st IS NOT NULL AND st <> 'draft' THEN RAISE EXCEPTION 'pay round is not draft'; END IF;
  IF TG_OP = 'UPDATE' AND NEW."round_id" IS DISTINCT FROM OLD."round_id" THEN RAISE EXCEPTION 'pay_line round cannot change'; END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
CREATE TRIGGER pay_line_guard BEFORE INSERT OR UPDATE OR DELETE ON "pay_line" FOR EACH ROW EXECUTE FUNCTION pay_line_guard();

CREATE FUNCTION pay_manual_item_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE st VARCHAR;
BEGIN
  SELECT r.status INTO st FROM "pay_line" l JOIN "pay_round" r ON r.id = l.round_id WHERE l.id = COALESCE(NEW."line_id", OLD."line_id");
  IF st IS NOT NULL AND st <> 'draft' THEN RAISE EXCEPTION 'pay round is not draft'; END IF;
  IF TG_OP = 'UPDATE' THEN RAISE EXCEPTION 'pay_manual_item is immutable (delete and add again)'; END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
CREATE TRIGGER pay_manual_item_guard BEFORE INSERT OR UPDATE OR DELETE ON "pay_manual_item" FOR EACH ROW EXECUTE FUNCTION pay_manual_item_guard();

CREATE FUNCTION pay_round_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."status" <> 'draft' THEN RAISE EXCEPTION 'only draft pay round can be deleted'; END IF;
    RETURN OLD;
  END IF;
  IF OLD."status" = 'paid' THEN RAISE EXCEPTION 'paid pay round is immutable'; END IF;
  IF OLD."status" = 'approved' AND NEW."status" NOT IN ('draft', 'paid', 'approved') THEN RAISE EXCEPTION 'bad pay round status'; END IF;
  IF OLD."status" = 'approved' AND (NEW."name", NEW."month", NEW."half", NEW."period_from", NEW."period_to", NEW."pay_date", NEW."calculated_at")
     IS DISTINCT FROM (OLD."name", OLD."month", OLD."half", OLD."period_from", OLD."period_to", OLD."pay_date", OLD."calculated_at") THEN
    RAISE EXCEPTION 'approved pay round is immutable (reopen first)';
  END IF;
  IF OLD."status" = 'draft' AND NEW."status" = 'paid' THEN RAISE EXCEPTION 'pay round must be approved before paid'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER pay_round_guard BEFORE UPDATE OR DELETE ON "pay_round" FOR EACH ROW EXECUTE FUNCTION pay_round_guard();

-- เปลี่ยนบัญชี/คำขอเบิก: แถวที่ตัดสินแล้วแก้ไม่ได้ · ลบไม่ได้
CREATE FUNCTION pay_request_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION '% rows cannot be deleted', TG_TABLE_NAME; END IF;
  IF OLD."status" <> 'pending' THEN RAISE EXCEPTION '% closed row is immutable', TG_TABLE_NAME; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER pay_bank_change_guard BEFORE UPDATE OR DELETE ON "pay_bank_change" FOR EACH ROW EXECUTE FUNCTION pay_request_guard();
CREATE TRIGGER pay_advance_guard BEFORE UPDATE OR DELETE ON "pay_advance" FOR EACH ROW EXECUTE FUNCTION pay_request_guard();
