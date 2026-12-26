-- ราคาครั้งก่อนต่อลูกค้า × สินค้า ที่ยกมาจาก MemberSoft (price_sa) — VAL-0027 R26-S1 / Q-0404, 2026-12-25
-- หน้าขายโชว์คู่ราคาระดับ (ไม่ใช่ราคาพิเศษ ไม่ใช้เป็นค่าเริ่ม) · บิลในระบบใหม่ของลูกค้ารายนั้นมาก่อนเสมอ
-- อ้างด้วยรหัส MemberSoft (= legacy_code ของลูกค้า/สินค้าใน master-data — ไม่ต้องจับคู่ก่อนนำเข้า) · นำเข้าด้วย dist/tools/import-last-prices.js (แทนทั้งชุดได้)
CREATE TABLE "legacy_last_price" (
  "ms_customer" VARCHAR(30) NOT NULL,
  "ms_product"  VARCHAR(30) NOT NULL,
  "unit_name"     VARCHAR(60) NOT NULL,
  "unit_factor"   DECIMAL(14,4) NOT NULL,
  "price"         DECIMAL(12,2) NOT NULL,
  "net_price"     DECIMAL(12,2),
  "sold_at"       DATE,
  "imported_at"   TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "legacy_last_price_pkey" PRIMARY KEY ("ms_customer", "ms_product"),
  CONSTRAINT "legacy_last_price_factor" CHECK ("unit_factor" > 0),
  CONSTRAINT "legacy_last_price_price" CHECK ("price" >= 0 AND ("net_price" IS NULL OR "net_price" >= 0))
);
