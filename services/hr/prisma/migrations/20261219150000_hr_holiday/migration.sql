-- วันหยุดบริษัท (H-14)
CREATE TABLE "holiday" (
    "id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "note" VARCHAR(300),
    "created_by" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" VARCHAR(100),
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "holiday_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "holiday_date_key" ON "holiday"("date");

ALTER TABLE "holiday" ADD CONSTRAINT holiday_name_chk CHECK (length(btrim(name)) > 0);
