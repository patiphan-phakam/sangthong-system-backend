-- สร้างคิวใบรับสินค้า (ช่อง receipts) — มีแต่ CREATE ใน schema bridge ไม่แตะ schema อื่น

-- CreateTable
CREATE TABLE "receipt" (
    "id" VARCHAR(40) NOT NULL,
    "seq" BIGSERIAL NOT NULL,
    "grn_no" VARCHAR(40) NOT NULL,
    "po_no" VARCHAR(40),
    "received_at" TIMESTAMPTZ(6) NOT NULL,
    "supplier_code" VARCHAR(40) NOT NULL,
    "invoice_no" VARCHAR(60),
    "vat" BOOLEAN NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acked_at" TIMESTAMPTZ(6),
    "membersoft_doc_no" VARCHAR(60),
    "ack_count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "receipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "receipt_line" (
    "receipt_id" VARCHAR(40) NOT NULL,
    "line_no" INTEGER NOT NULL,
    "pro_id" VARCHAR(40) NOT NULL,
    "unit" VARCHAR(40) NOT NULL,
    "qty" DECIMAL(14,3) NOT NULL,
    "unit_price" DECIMAL(14,4) NOT NULL,
    "discount" DECIMAL(14,4) NOT NULL DEFAULT 0,
    "lot" VARCHAR(40),
    "exp" DATE,

    CONSTRAINT "receipt_line_pkey" PRIMARY KEY ("receipt_id","line_no")
);

-- CreateIndex
CREATE UNIQUE INDEX "receipt_seq_key" ON "receipt"("seq");

-- CreateIndex
CREATE UNIQUE INDEX "receipt_grn_no_key" ON "receipt"("grn_no");

-- CreateIndex
CREATE INDEX "receipt_acked_at_seq_idx" ON "receipt"("acked_at", "seq");

-- AddForeignKey
ALTER TABLE "receipt_line" ADD CONSTRAINT "receipt_line_receipt_id_fkey" FOREIGN KEY ("receipt_id") REFERENCES "receipt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

