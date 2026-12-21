-- ระบบผู้แทนช่วงที่ 3: ไฟล์ · เสนอสินค้าใหม่ (R19-P1) · เอกสาร/สัญญา (R19-C1)
CREATE TABLE "stored_file" (
    "id" UUID NOT NULL,
    "owner_type" VARCHAR(20),
    "owner_id" UUID,
    "filename" VARCHAR(200) NOT NULL,
    "content_type" VARCHAR(40) NOT NULL,
    "size" INTEGER NOT NULL,
    "storage_key" VARCHAR(200) NOT NULL,
    "uploaded_by" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "stored_file_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "stored_file_owner_check" CHECK ("owner_type" IS NULL OR "owner_type" IN ('product_proposal', 'document')),
    CONSTRAINT "stored_file_owner_pair" CHECK (("owner_type" IS NULL) = ("owner_id" IS NULL)),
    CONSTRAINT "stored_file_type_check" CHECK ("content_type" IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
    CONSTRAINT "stored_file_size_check" CHECK ("size" > 0 AND "size" <= 10485760)
);
CREATE INDEX "stored_file_owner_type_owner_id_idx" ON "stored_file"("owner_type", "owner_id");
CREATE INDEX "stored_file_uploaded_by_created_at_idx" ON "stored_file"("uploaded_by", "created_at");

CREATE TABLE "product_proposal" (
    "id" UUID NOT NULL,
    "no" SERIAL NOT NULL,
    "account_id" UUID NOT NULL,
    "purchasing_rep_id" UUID NOT NULL,
    "supplier_id" UUID NOT NULL,
    "supplier_name" VARCHAR(200) NOT NULL,
    "department_name" VARCHAR(200) NOT NULL,
    "rep_name" VARCHAR(120) NOT NULL,
    "name_th" VARCHAR(250) NOT NULL,
    "data" JSONB NOT NULL,
    "status" VARCHAR(15) NOT NULL DEFAULT 'submitted',
    "staff_note" VARCHAR(1000),
    "reviewed_by" VARCHAR(100),
    "reviewed_at" TIMESTAMPTZ(6),
    "master_product_id" UUID,
    "master_product_code" VARCHAR(40),
    "rep_notice" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "product_proposal_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "product_proposal_status_check" CHECK ("status" IN ('submitted', 'needs_change', 'approved', 'rejected', 'withdrawn')),
    CONSTRAINT "product_proposal_approved_check" CHECK ("status" <> 'approved' OR "master_product_id" IS NOT NULL),
    CONSTRAINT "product_proposal_account_fkey" FOREIGN KEY ("account_id") REFERENCES "rep_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "product_proposal_no_key" ON "product_proposal"("no");
CREATE INDEX "product_proposal_status_idx" ON "product_proposal"("status");
CREATE INDEX "product_proposal_account_id_idx" ON "product_proposal"("account_id");
CREATE INDEX "product_proposal_supplier_id_idx" ON "product_proposal"("supplier_id");

CREATE TABLE "partner_document" (
    "id" UUID NOT NULL,
    "supplier_id" UUID NOT NULL,
    "supplier_name" VARCHAR(200) NOT NULL,
    "kind" VARCHAR(30) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "doc_no" VARCHAR(80),
    "start_date" DATE,
    "end_date" DATE,
    "note" VARCHAR(1000),
    "source" VARCHAR(5) NOT NULL,
    "created_by" VARCHAR(100) NOT NULL,
    "staff_seen" BOOLEAN NOT NULL DEFAULT true,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "partner_document_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "partner_document_kind_check" CHECK ("kind" IN ('volume_contract', 'distributor_contract', 'license', 'quotation', 'price_list', 'other')),
    CONSTRAINT "partner_document_source_check" CHECK ("source" IN ('rep', 'staff')),
    CONSTRAINT "partner_document_dates_check" CHECK ("end_date" IS NULL OR "start_date" IS NULL OR "end_date" >= "start_date")
);
CREATE INDEX "partner_document_supplier_id_idx" ON "partner_document"("supplier_id");
