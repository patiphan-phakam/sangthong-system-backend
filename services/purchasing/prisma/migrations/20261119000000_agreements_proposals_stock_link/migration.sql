-- AlterEnum
ALTER TYPE "RepLinkPurpose" ADD VALUE 'stock';

-- CreateTable
CREATE TABLE "supplier_agreement" (
    "id" UUID NOT NULL,
    "supplier_id" UUID NOT NULL,
    "department_id" UUID,
    "title" VARCHAR(200) NOT NULL,
    "detail" TEXT,
    "start_date" DATE,
    "end_date" DATE,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "supplier_agreement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promo_proposal" (
    "id" UUID NOT NULL,
    "rep_id" UUID NOT NULL,
    "po_id" UUID,
    "kind" VARCHAR(20) NOT NULL DEFAULT 'promotion',
    "title" VARCHAR(200) NOT NULL,
    "detail" TEXT,
    "pro_ids" JSONB NOT NULL DEFAULT '[]',
    "start_date" DATE,
    "end_date" DATE,
    "status" "ReviewStatus" NOT NULL DEFAULT 'pending',
    "decided_by" VARCHAR(100),
    "decided_at" TIMESTAMPTZ(6),
    "reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "promo_proposal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "supplier_agreement_supplier_id_idx" ON "supplier_agreement"("supplier_id");

-- CreateIndex
CREATE INDEX "promo_proposal_status_idx" ON "promo_proposal"("status");

-- CreateIndex
CREATE INDEX "promo_proposal_rep_id_idx" ON "promo_proposal"("rep_id");
