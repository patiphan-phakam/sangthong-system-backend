-- เชื่อมสินค้ากับ pro_id ของ core เดิม (inventory/purchasing ยังอ้างด้วยค่านี้ เช่น ต้นทุนเฉลี่ย)
ALTER TABLE "product" ADD COLUMN "core_pro_id" VARCHAR(30);
CREATE UNIQUE INDEX "product_core_pro_id_key" ON "product"("core_pro_id");

-- outbox: 1 แถวต่อปลายทาง (แบบเดียวกับ purchasing)
ALTER TABLE "outbox" ADD COLUMN "target" VARCHAR(30) NOT NULL;

-- สิทธิ์ตั้ง/reset ราคาพิเศษย้ายไปใช้ระบบสิทธิ์รายขั้นตอน (customer_price.manage) แทนค่าตั้งนี้
DELETE FROM "app_setting" WHERE "key" = 'customer_price_manager_roles';
