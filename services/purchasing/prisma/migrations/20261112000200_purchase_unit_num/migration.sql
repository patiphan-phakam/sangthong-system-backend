-- ตัวคูณหน่วยซื้อของสินค้า (ใช้ปัดจำนวนแนะนำ)
ALTER TABLE "product_purchase_setting" ADD COLUMN "purchase_unit_num" INTEGER NOT NULL DEFAULT 1;
