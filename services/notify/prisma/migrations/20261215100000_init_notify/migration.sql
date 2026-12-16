-- CreateTable
CREATE TABLE "notification" (
    "id" UUID NOT NULL,
    "key" VARCHAR(250) NOT NULL,
    "service" VARCHAR(40) NOT NULL,
    "kind" VARCHAR(40) NOT NULL,
    "level" VARCHAR(10) NOT NULL,
    "title" VARCHAR(300) NOT NULL,
    "detail" VARCHAR(500) NOT NULL DEFAULT '',
    "link" VARCHAR(300) NOT NULL,
    "permission" VARCHAR(80) NOT NULL,
    "rev" VARCHAR(100) NOT NULL DEFAULT '',
    "first_seen_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notified_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMPTZ(6),

    CONSTRAINT "notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_read" (
    "notification_id" UUID NOT NULL,
    "username" VARCHAR(100) NOT NULL,
    "read_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_read_pkey" PRIMARY KEY ("notification_id","username")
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
CREATE UNIQUE INDEX "notification_key_key" ON "notification"("key");

-- CreateIndex
CREATE INDEX "notification_resolved_at_service_idx" ON "notification"("resolved_at", "service");

-- CreateIndex
CREATE INDEX "notification_read_username_idx" ON "notification_read"("username");

-- CreateIndex
CREATE INDEX "audit_log_entity_entity_ref_idx" ON "audit_log"("entity", "entity_ref");

-- AddForeignKey
ALTER TABLE "notification_read" ADD CONSTRAINT "notification_read_notification_id_fkey" FOREIGN KEY ("notification_id") REFERENCES "notification"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- audit_log แก้/ลบไม่ได้
CREATE FUNCTION forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME; END $$;
CREATE TRIGGER audit_log_append_only BEFORE UPDATE OR DELETE ON "audit_log" FOR EACH ROW EXECUTE FUNCTION forbid_change();
