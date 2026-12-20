-- รูปสลิปโอน/หลักฐานการชำระของบิลหน้าร้าน (SRC-0101 P8) — ไม่บังคับ, ห้ามแก้/ลบ (เก็บเป็นหลักฐาน)
CREATE TABLE "sale_attachment" (
  "id" UUID NOT NULL,
  "sale_id" UUID NOT NULL,
  "kind" VARCHAR(20) NOT NULL,
  "storage_key" VARCHAR(300) NOT NULL,
  "content_type" VARCHAR(80) NOT NULL,
  "uploaded_by" VARCHAR(100) NOT NULL,
  "uploaded_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "retain_until" DATE NOT NULL,
  CONSTRAINT "sale_attachment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sale_attachment_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "sale_attachment_kind_check" CHECK ("kind" IN ('slip', 'other'))
);
CREATE INDEX "sale_attachment_sale_id_idx" ON "sale_attachment"("sale_id");
CREATE TRIGGER sale_attachment_append_only BEFORE UPDATE OR DELETE ON "sale_attachment" FOR EACH ROW EXECUTE FUNCTION forbid_change();

-- โอนเงิน: เลิกบังคับเลขอ้างอิง (ใช้รูปสลิปแทน ไม่บังคับ) — ตั้งกลับได้ที่หน้าตั้งค่า POS
UPDATE "payment_method" SET "needs_ref" = false WHERE "kind" = 'transfer';
