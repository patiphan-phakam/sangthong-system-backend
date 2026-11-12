-- CreateEnum
CREATE TYPE "PromoStatus" AS ENUM ('draft', 'pending', 'approved', 'rejected', 'ended');

-- CreateTable
CREATE TABLE "stored_file" (
    "id" UUID NOT NULL,
    "mime" VARCHAR(80) NOT NULL,
    "size" INTEGER NOT NULL,
    "path" VARCHAR(300) NOT NULL,
    "name" VARCHAR(200),
    "uploaded_by" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stored_file_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promotion" (
    "id" UUID NOT NULL,
    "no" VARCHAR(30) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "status" "PromoStatus" NOT NULL DEFAULT 'draft',
    "scope_type" VARCHAR(20) NOT NULL,
    "scope_ids" JSONB NOT NULL DEFAULT '[]',
    "count_by" VARCHAR(10) NOT NULL DEFAULT 'qty',
    "min_value" DECIMAL(14,2) NOT NULL,
    "unit_name" VARCHAR(100),
    "unit_num" INTEGER NOT NULL DEFAULT 1,
    "repeat" BOOLEAN NOT NULL DEFAULT true,
    "reward_type" VARCHAR(10) NOT NULL DEFAULT 'free',
    "discount_amt" DECIMAL(14,2),
    "free_items" JSONB NOT NULL DEFAULT '[]',
    "channels" JSONB NOT NULL DEFAULT '[]',
    "cap_type" VARCHAR(10) NOT NULL DEFAULT 'none',
    "cap_value" INTEGER,
    "funders" JSONB NOT NULL DEFAULT '[]',
    "claimable" BOOLEAN NOT NULL DEFAULT false,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "note" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "approved_by" VARCHAR(100),
    "approved_at" TIMESTAMPTZ(6),
    "reject_reason" TEXT,

    CONSTRAINT "promotion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "promotion_no_key" ON "promotion"("no");

-- CreateIndex
CREATE INDEX "promotion_status_idx" ON "promotion"("status");

-- CreateIndex
CREATE INDEX "promotion_start_date_end_date_idx" ON "promotion"("start_date", "end_date");


-- ค่าตั้งเริ่มต้น (แก้ได้ที่หน้าตั้งค่า — พี่แจ็ค)
INSERT INTO "app_setting" ("key", "value", "updated_by", "updated_at") VALUES
  ('po_auto_cancel_days', '30', 'system', now()),
  ('reapprove_on_increase', 'false', 'system', now()),
  ('promo_growth_pct', '10', 'system', now()),
  ('promo_baseline_months', '3', 'system', now())
ON CONFLICT ("key") DO NOTHING;
