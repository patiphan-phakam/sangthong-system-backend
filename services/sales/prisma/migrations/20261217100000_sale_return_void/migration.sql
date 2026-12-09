-- ยกเลิกใบรับคืน: แถวแยก append-only (ใบคืนเดิมยังห้ามแก้)
CREATE TABLE "sale_return_void" (
    "id" UUID NOT NULL,
    "return_id" UUID NOT NULL,
    "terminal_id" UUID NOT NULL,
    "shift_id" UUID,
    "reason" VARCHAR(300) NOT NULL,
    "voided_by" VARCHAR(100) NOT NULL,
    "voided_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sale_return_void_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "sale_return_void_return_id_key" ON "sale_return_void"("return_id");
ALTER TABLE "sale_return_void" ADD CONSTRAINT "sale_return_void_return_id_fkey" FOREIGN KEY ("return_id") REFERENCES "sale_return"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TRIGGER sale_return_void_append_only BEFORE UPDATE OR DELETE ON "sale_return_void" FOR EACH ROW EXECUTE FUNCTION forbid_change();

-- บิลที่มีใบคืน "ที่ยังไม่ยกเลิก" ห้ามยกเลิกทั้งบิล (ใบคืนถูกยกเลิกหมดแล้ว = ยกเลิกบิลได้)
CREATE OR REPLACE FUNCTION sale_void_after_return_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."status" = 'voided' AND OLD."status" = 'paid' AND EXISTS (
    SELECT 1 FROM "sale_return" r WHERE r."sale_id" = OLD."id" AND NOT EXISTS (SELECT 1 FROM "sale_return_void" v WHERE v."return_id" = r."id")
  ) THEN
    RAISE EXCEPTION 'sale % has returns — cannot void', OLD."doc_no";
  END IF;
  RETURN NEW;
END $$;
