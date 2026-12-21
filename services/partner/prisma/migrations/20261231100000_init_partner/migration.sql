-- ระบบผู้แทนบริษัท ช่วงที่ 1 (2026-12-20)
-- CreateTable
CREATE TABLE "rep_account" (
    "id" UUID NOT NULL,
    "username" VARCHAR(60) NOT NULL,
    "display_name" VARCHAR(120) NOT NULL,
    "nickname" VARCHAR(60),
    "phone" VARCHAR(30),
    "line_id" VARCHAR(80),
    "email" VARCHAR(120),
    "territory" VARCHAR(200),
    "note" VARCHAR(1000),
    "status" VARCHAR(10) NOT NULL DEFAULT 'invited',
    "password_hash" VARCHAR(200),
    "password_set_at" TIMESTAMPTZ(6),
    "failed_count" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMPTZ(6),
    "last_login_at" TIMESTAMPTZ(6),
    "session_version" INTEGER NOT NULL DEFAULT 0,
    "disabled_reason" VARCHAR(500),
    "created_by" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "rep_account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rep_account_rep" (
    "account_id" UUID NOT NULL,
    "purchasing_rep_id" UUID NOT NULL,
    "supplier_id" UUID NOT NULL,
    "supplier_name" VARCHAR(200) NOT NULL,
    "department_id" UUID NOT NULL,
    "department_name" VARCHAR(200) NOT NULL,
    "rep_name" VARCHAR(120) NOT NULL,
    "added_by" VARCHAR(100) NOT NULL,
    "added_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rep_account_rep_pkey" PRIMARY KEY ("account_id","purchasing_rep_id")
);

-- CreateTable
CREATE TABLE "rep_invite" (
    "id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "token_hash" VARCHAR(128) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "used_at" TIMESTAMPTZ(6),
    "revoked_at" TIMESTAMPTZ(6),
    "created_by" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rep_invite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "announcement" (
    "id" UUID NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "body" TEXT NOT NULL,
    "supplier_ids" JSONB NOT NULL DEFAULT '[]',
    "pinned" BOOLEAN NOT NULL DEFAULT false,
    "starts_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ends_at" TIMESTAMPTZ(6),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" VARCHAR(100),
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "announcement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "announcement_read" (
    "announcement_id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "read_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "announcement_read_pkey" PRIMARY KEY ("announcement_id","account_id")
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
CREATE UNIQUE INDEX "rep_account_username_key" ON "rep_account"("username");

-- CreateIndex
CREATE UNIQUE INDEX "rep_account_rep_purchasing_rep_id_key" ON "rep_account_rep"("purchasing_rep_id");

-- CreateIndex
CREATE UNIQUE INDEX "rep_invite_token_hash_key" ON "rep_invite"("token_hash");

-- CreateIndex
CREATE INDEX "rep_invite_account_id_idx" ON "rep_invite"("account_id");

-- CreateIndex
CREATE INDEX "audit_log_entity_entity_ref_idx" ON "audit_log"("entity", "entity_ref");

-- AddForeignKey
ALTER TABLE "rep_account_rep" ADD CONSTRAINT "rep_account_rep_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "rep_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rep_invite" ADD CONSTRAINT "rep_invite_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "rep_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "announcement_read" ADD CONSTRAINT "announcement_read_announcement_id_fkey" FOREIGN KEY ("announcement_id") REFERENCES "announcement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- กฎที่ฐานข้อมูลบังคับเอง
ALTER TABLE "rep_account" ADD CONSTRAINT "rep_account_status_check" CHECK ("status" IN ('invited', 'active', 'disabled'));
ALTER TABLE "rep_account" ADD CONSTRAINT "rep_account_username_check" CHECK ("username" ~ '^[a-z0-9._-]{3,60}$');
CREATE FUNCTION forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME; END $$;
CREATE TRIGGER audit_log_append_only BEFORE UPDATE OR DELETE ON "audit_log" FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER announcement_read_append_only BEFORE UPDATE OR DELETE ON "announcement_read" FOR EACH ROW EXECUTE FUNCTION forbid_change();
