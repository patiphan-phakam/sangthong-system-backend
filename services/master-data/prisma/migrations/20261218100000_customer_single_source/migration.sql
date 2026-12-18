-- ลูกค้าที่เดียว (VAL-0014 / VAL-0015): สถานะอนุมัติ, ผูกแถว core, บัญชี ecommerce, เอกสาร, คำขอ, คิวส่ง core
CREATE TYPE "CustomerApproval" AS ENUM ('pending', 'approved', 'rejected');
ALTER TABLE "customer" ADD COLUMN "approval" "CustomerApproval" NOT NULL DEFAULT 'approved', ADD COLUMN "core_cus_id" VARCHAR(60);
CREATE UNIQUE INDEX "customer_core_cus_id_key" ON "customer"("core_cus_id");

CREATE TABLE "customer_account" (
    "customer_id" UUID NOT NULL,
    "username" VARCHAR(100),
    "reference" VARCHAR(200),
    "coin" DECIMAL(14,2),
    "coin_at" TIMESTAMPTZ(6),
    "signed_up_at" TIMESTAMPTZ(6),
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "customer_account_pkey" PRIMARY KEY ("customer_id")
);
ALTER TABLE "customer_account" ADD CONSTRAINT "customer_account_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "customer_document" (
    "id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "kind" VARCHAR(30) NOT NULL,
    "url" VARCHAR(500) NOT NULL,
    "submitted_by" VARCHAR(100) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "customer_document_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "customer_document_customer_id_kind_idx" ON "customer_document"("customer_id", "kind");
ALTER TABLE "customer_document" ADD CONSTRAINT "customer_document_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "customer_request" (
    "id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "kind" VARCHAR(10) NOT NULL,
    "source" VARCHAR(30) NOT NULL,
    "payload" JSONB NOT NULL,
    "diff" JSONB NOT NULL,
    "duplicates" JSONB,
    "status" VARCHAR(12) NOT NULL DEFAULT 'pending',
    "decided_by" VARCHAR(100),
    "decided_at" TIMESTAMPTZ(6),
    "decision" JSONB,
    "reason" VARCHAR(500),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "customer_request_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "customer_request_status_created_at_idx" ON "customer_request"("status", "created_at");
CREATE INDEX "customer_request_customer_id_idx" ON "customer_request"("customer_id");
ALTER TABLE "customer_request" ADD CONSTRAINT "customer_request_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "customer_core_sync" (
    "customer_id" UUID NOT NULL,
    "queued_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "synced_at" TIMESTAMPTZ(6),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "tried_at" TIMESTAMPTZ(6),
    "last_error" TEXT,
    CONSTRAINT "customer_core_sync_pkey" PRIMARY KEY ("customer_id")
);
CREATE INDEX "customer_core_sync_synced_at_idx" ON "customer_core_sync"("synced_at");
ALTER TABLE "customer_core_sync" ADD CONSTRAINT "customer_core_sync_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ---------- กฎที่ฐานข้อมูลบังคับ ----------
ALTER TABLE "customer_request" ADD CONSTRAINT "customer_request_kind_chk" CHECK ("kind" IN ('signup', 'update'));
ALTER TABLE "customer_request" ADD CONSTRAINT "customer_request_status_chk" CHECK ("status" IN ('pending', 'approved', 'rejected', 'superseded'));
ALTER TABLE "customer_request" ADD CONSTRAINT "customer_request_reject_reason_chk" CHECK ("status" <> 'rejected' OR coalesce(btrim("reason"), '') <> '');
ALTER TABLE "customer_document" ADD CONSTRAINT "customer_document_kind_chk" CHECK ("kind" IN ('business_license', 'storefront_photo'));
-- ลูกค้ารอสมัครได้ 1 คำขอ signup; คำขอแก้ pending ได้ทีละ 1 ต่อลูกค้า (ใหม่มา = เก่า superseded)
CREATE UNIQUE INDEX "customer_request_one_pending_kind" ON "customer_request"("customer_id", "kind") WHERE "status" = 'pending';

-- คำขอ: ห้ามลบ · ห้ามแก้เนื้อคำขอ · ตัดสินได้ครั้งเดียว (pending → อื่น)
CREATE FUNCTION customer_request_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'customer_request ห้ามลบ'; END IF;
  IF NEW.customer_id <> OLD.customer_id OR NEW.kind <> OLD.kind OR NEW.source <> OLD.source OR NEW.payload <> OLD.payload OR NEW.diff <> OLD.diff OR NEW.created_at <> OLD.created_at
     OR NEW.duplicates IS DISTINCT FROM OLD.duplicates THEN
    RAISE EXCEPTION 'customer_request แก้เนื้อคำขอไม่ได้';
  END IF;
  IF OLD.status <> 'pending' THEN RAISE EXCEPTION 'customer_request ตัดสินแล้ว (%)', OLD.status; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER customer_request_guard BEFORE UPDATE OR DELETE ON "customer_request" FOR EACH ROW EXECUTE FUNCTION customer_request_guard();
