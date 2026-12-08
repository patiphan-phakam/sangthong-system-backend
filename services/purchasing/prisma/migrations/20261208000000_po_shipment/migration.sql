-- ผู้แทนแจ้งจัดส่ง (เลขบิล / ขนส่ง / วันถึง) ผ่านลิงก์ผู้แทน — หน้ารับสินค้าเติมเลขบิลให้ (พี่แจ็ค 2026-12-08)
CREATE TABLE "po_shipment" (
    "id" UUID NOT NULL,
    "po_id" UUID NOT NULL,
    "invoice_no" VARCHAR(60) NOT NULL,
    "carrier" VARCHAR(120),
    "tracking_no" VARCHAR(120),
    "shipped_date" DATE,
    "eta_date" DATE,
    "note" TEXT,
    "by" VARCHAR(160) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "po_shipment_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "po_shipment_po_id_fkey" FOREIGN KEY ("po_id") REFERENCES "purchase_order"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "po_shipment_po_id_idx" ON "po_shipment"("po_id");
