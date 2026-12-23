-- VAL-0025 R23-S2: ใบส่งสินค้าขายส่ง VAT/ไม่ VAT ตั้งต่อลูกค้า
ALTER TABLE "customer_credit" ADD COLUMN "delivery_vat" BOOLEAN NOT NULL DEFAULT true;
