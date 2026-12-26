-- ล็อกยอดค่าเชียร์เดือนที่จ่ายแล้ว (append-only)
CREATE TABLE "commission_lock" (
    "id" UUID NOT NULL,
    "month" VARCHAR(7) NOT NULL,
    "action" VARCHAR(10) NOT NULL,
    "snapshot" JSONB,
    "net" DECIMAL(14,2),
    "note" VARCHAR(300),
    "by_user" VARCHAR(100) NOT NULL,
    "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "commission_lock_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "commission_lock_month_chk" CHECK ("month" ~ '^\d{4}-(0[1-9]|1[0-2])$'),
    CONSTRAINT "commission_lock_action_chk" CHECK ("action" IN ('lock', 'unlock')),
    CONSTRAINT "commission_lock_snapshot_chk" CHECK (("action" = 'lock') = ("snapshot" IS NOT NULL)),
    CONSTRAINT "commission_lock_reason_chk" CHECK ("action" = 'lock' OR length(btrim(coalesce("note", ''))) > 0)
);
CREATE INDEX "commission_lock_month_at_idx" ON "commission_lock"("month", "at");
CREATE TRIGGER commission_lock_append_only BEFORE UPDATE OR DELETE ON "commission_lock" FOR EACH ROW EXECUTE FUNCTION forbid_change();
