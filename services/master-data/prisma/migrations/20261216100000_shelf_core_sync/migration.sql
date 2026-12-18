-- จุดวางขายหน้าร้าน + คิวส่งสินค้ากลับ core (VAL-0011)
CREATE TABLE "shelf_location" (
    "id" UUID NOT NULL,
    "code" VARCHAR(30) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "shelf_location_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "shelf_location_code_key" ON "shelf_location"("code");

ALTER TABLE "product" ADD COLUMN "shelf_location_id" UUID, ADD COLUMN "shelf_slot" INTEGER;
ALTER TABLE "product" ADD CONSTRAINT "product_shelf_location_id_fkey" FOREIGN KEY ("shelf_location_id") REFERENCES "shelf_location"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "core_sync" (
    "product_id" UUID NOT NULL,
    "queued_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "synced_at" TIMESTAMPTZ(6),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "tried_at" TIMESTAMPTZ(6),
    "last_error" TEXT,
    CONSTRAINT "core_sync_pkey" PRIMARY KEY ("product_id")
);
CREATE INDEX "core_sync_synced_at_idx" ON "core_sync"("synced_at");
ALTER TABLE "core_sync" ADD CONSTRAINT "core_sync_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
