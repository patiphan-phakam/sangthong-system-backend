-- ร้านยา: ชุดยา, แบบฉลากยา, ข้อมูลขายยาควบคุม (ขย.), วิธีใช้/ประเภทยาในรายการบิล
-- AlterTable
ALTER TABLE "sale_line" ADD COLUMN     "label_usage" VARCHAR(500),
ADD COLUMN     "legal_class" VARCHAR(30);

-- CreateTable
CREATE TABLE "drug_set" (
    "id" UUID NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "group_name" VARCHAR(100),
    "note" VARCHAR(500),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "updated_by" VARCHAR(100) NOT NULL,

    CONSTRAINT "drug_set_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "drug_set_item" (
    "id" UUID NOT NULL,
    "set_id" UUID NOT NULL,
    "idx" INTEGER NOT NULL,
    "product_unit_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "product_code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(250) NOT NULL,
    "unit_name" VARCHAR(60) NOT NULL,
    "qty" DECIMAL(12,3) NOT NULL,
    "label_usage" VARCHAR(500),

    CONSTRAINT "drug_set_item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "label_template" (
    "id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "width_mm" DECIMAL(6,1) NOT NULL,
    "height_mm" DECIMAL(6,1) NOT NULL,
    "fields" JSONB NOT NULL,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "updated_by" VARCHAR(100) NOT NULL,

    CONSTRAINT "label_template_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_line_control" (
    "id" UUID NOT NULL,
    "sale_id" UUID NOT NULL,
    "line_idx" INTEGER NOT NULL,
    "doc_no" VARCHAR(40) NOT NULL,
    "legal_class" VARCHAR(30) NOT NULL,
    "product_id" UUID NOT NULL,
    "product_code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(250) NOT NULL,
    "qty" DECIMAL(12,3) NOT NULL,
    "unit_name" VARCHAR(60) NOT NULL,
    "buyer_name" VARCHAR(200),
    "buyer_id_no" VARCHAR(30),
    "pharmacist" VARCHAR(100),
    "reason" VARCHAR(300),
    "by" VARCHAR(100) NOT NULL,
    "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sale_line_control_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "drug_set_item_set_id_idx" ON "drug_set_item"("set_id");

-- CreateIndex
CREATE INDEX "drug_set_item_product_id_idx" ON "drug_set_item"("product_id");

-- CreateIndex
CREATE INDEX "sale_line_control_at_idx" ON "sale_line_control"("at");

-- CreateIndex
CREATE INDEX "sale_line_control_legal_class_at_idx" ON "sale_line_control"("legal_class", "at");

-- CreateIndex
CREATE UNIQUE INDEX "sale_line_control_sale_id_line_idx_key" ON "sale_line_control"("sale_id", "line_idx");

-- AddForeignKey
ALTER TABLE "drug_set_item" ADD CONSTRAINT "drug_set_item_set_id_fkey" FOREIGN KEY ("set_id") REFERENCES "drug_set"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ข้อมูลยาควบคุมแก้/ลบไม่ได้
CREATE TRIGGER sale_line_control_append_only BEFORE UPDATE OR DELETE ON "sale_line_control" FOR EACH ROW EXECUTE FUNCTION forbid_change();

-- ฉลากเริ่มต้น 70 × 50 มม. (แก้/เพิ่มแบบได้ที่ ตั้งค่าหน้าร้าน > ฉลากยา)
INSERT INTO "label_template" ("id", "name", "width_mm", "height_mm", "fields", "is_default", "updated_at", "updated_by") VALUES
(gen_random_uuid(), 'สติกเกอร์ 70×50 มม.', 70, 50, '[
  {"key":"shop","show":true,"size":9,"bold":true},
  {"key":"customer","show":true,"size":9,"bold":false},
  {"key":"name","show":true,"size":11,"bold":true},
  {"key":"strength","show":true,"size":8,"bold":false},
  {"key":"qty","show":true,"size":9,"bold":false},
  {"key":"usage","show":true,"size":11,"bold":true},
  {"key":"indication","show":false,"size":8,"bold":false},
  {"key":"caution","show":true,"size":8,"bold":false},
  {"key":"lot","show":false,"size":7,"bold":false},
  {"key":"date","show":true,"size":7,"bold":false},
  {"key":"docNo","show":false,"size":7,"bold":false}
]', true, now(), 'system');
