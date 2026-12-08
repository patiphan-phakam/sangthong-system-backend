-- ตัวคูณหน่วยของดีลและของแถม (เก็บไว้คำนวณโดยไม่ต้องถาม core ทุกครั้ง)
ALTER TABLE "deal" ADD COLUMN "unit_num" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "deal_free" ADD COLUMN "unit_num" INTEGER NOT NULL DEFAULT 1;
