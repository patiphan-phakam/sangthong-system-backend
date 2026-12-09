-- ข้อมูลยาสำหรับฉลาก: สรรพคุณ วิธีใช้ ข้อควรระวัง
ALTER TABLE "product_drug" ADD COLUMN "indication" VARCHAR(500),
ADD COLUMN "usage" VARCHAR(500),
ADD COLUMN "caution" VARCHAR(500);
