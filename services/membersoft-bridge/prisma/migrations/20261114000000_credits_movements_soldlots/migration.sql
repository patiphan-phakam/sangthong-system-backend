-- CreateTable
CREATE TABLE "customer_credit" (
    "id" VARCHAR(40) NOT NULL,
    "seq" BIGSERIAL NOT NULL,
    "cn_no" VARCHAR(40) NOT NULL,
    "issued_at" TIMESTAMPTZ(6) NOT NULL,
    "cus_code" VARCHAR(100) NOT NULL,
    "bill_no" VARCHAR(100),
    "settle" VARCHAR(20) NOT NULL,
    "reason" VARCHAR(200) NOT NULL,
    "deduct_pct" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(14,2) NOT NULL,
    "vat_doc" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acked_at" TIMESTAMPTZ(6),
    "membersoft_doc_no" VARCHAR(60),
    "ack_count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "customer_credit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_credit_line" (
    "credit_id" VARCHAR(40) NOT NULL,
    "line_no" INTEGER NOT NULL,
    "pro_id" VARCHAR(40) NOT NULL,
    "unit" VARCHAR(40) NOT NULL,
    "qty" DECIMAL(14,3) NOT NULL,
    "unit_price" DECIMAL(14,4) NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "customer_credit_line_pkey" PRIMARY KEY ("credit_id","line_no")
);

-- CreateTable
CREATE TABLE "stock_movement" (
    "id" VARCHAR(60) NOT NULL,
    "seq" BIGSERIAL NOT NULL,
    "type" VARCHAR(30) NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL,
    "pro_id" VARCHAR(40) NOT NULL,
    "unit" VARCHAR(40) NOT NULL,
    "qty" DECIMAL(14,3) NOT NULL,
    "lot" VARCHAR(60),
    "exp" DATE,
    "ref_no" VARCHAR(40) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acked_at" TIMESTAMPTZ(6),
    "membersoft_doc_no" VARCHAR(60),
    "ack_count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "stock_movement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sold_lot" (
    "bill_no" VARCHAR(100) NOT NULL,
    "line_no" INTEGER NOT NULL,
    "lot" VARCHAR(60) NOT NULL,
    "pro_id" VARCHAR(40) NOT NULL,
    "unit" VARCHAR(40) NOT NULL,
    "qty" DECIMAL(14,3) NOT NULL,
    "exp" DATE,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sold_lot_pkey" PRIMARY KEY ("bill_no","line_no","lot")
);

-- CreateIndex
CREATE UNIQUE INDEX "customer_credit_seq_key" ON "customer_credit"("seq");

-- CreateIndex
CREATE UNIQUE INDEX "customer_credit_cn_no_key" ON "customer_credit"("cn_no");

-- CreateIndex
CREATE INDEX "customer_credit_acked_at_seq_idx" ON "customer_credit"("acked_at", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "stock_movement_seq_key" ON "stock_movement"("seq");

-- CreateIndex
CREATE INDEX "stock_movement_acked_at_seq_idx" ON "stock_movement"("acked_at", "seq");

-- CreateIndex
CREATE INDEX "sold_lot_pro_id_idx" ON "sold_lot"("pro_id");

-- AddForeignKey
ALTER TABLE "customer_credit_line" ADD CONSTRAINT "customer_credit_line_credit_id_fkey" FOREIGN KEY ("credit_id") REFERENCES "customer_credit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

