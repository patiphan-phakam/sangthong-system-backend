-- ข้อความ/รูปโต้ตอบกับผู้แทนต่อ PO + บันทึกการตาม PO (ผู้ใช้ 2026-12-11)
CREATE TABLE "po_message" (
    "id" UUID NOT NULL,
    "po_id" UUID NOT NULL,
    "by" "RoundBy" NOT NULL,
    "kind" VARCHAR(20) NOT NULL DEFAULT 'message',
    "internal" BOOLEAN NOT NULL DEFAULT false,
    "text" TEXT,
    "actor" VARCHAR(160) NOT NULL,
    "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "po_message_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "po_message_po_id_at_idx" ON "po_message"("po_id", "at");
ALTER TABLE "po_message" ADD CONSTRAINT "po_message_po_id_fkey" FOREIGN KEY ("po_id") REFERENCES "purchase_order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
