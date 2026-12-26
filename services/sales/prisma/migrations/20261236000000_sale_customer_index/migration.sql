-- ประวัติซื้อของลูกค้าที่หน้าขาย (SRC-0121) + ราคาครั้งก่อน: ค้นบิลตามลูกค้า เรียงวันชำระ
CREATE INDEX IF NOT EXISTS "sale_customer_paid" ON "sale" ("customer_id", "paid_at" DESC) WHERE "customer_id" IS NOT NULL;
