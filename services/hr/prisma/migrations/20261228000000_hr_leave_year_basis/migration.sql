-- VAL-0017: ปีพักร้อนนับรอบวันเริ่มงาน (R15-H11) + ค่าเริ่มประเภทการลาตามกฎหมายแรงงาน (R15-H10 — ให้บัญชีทวน แก้ได้ในหน้าตั้งค่า)
ALTER TABLE "leave_type" ADD COLUMN "year_basis" VARCHAR(20) NOT NULL DEFAULT 'calendar';
ALTER TABLE "leave_type" ADD COLUMN "paid_days_per_year" DECIMAL(6,2);
ALTER TABLE "leave_type" ADD CONSTRAINT "leave_type_year_basis_chk" CHECK ("year_basis" IN ('calendar', 'anniversary'));
ALTER TABLE "leave_type" ADD CONSTRAINT "leave_type_paid_days_chk" CHECK ("paid_days_per_year" IS NULL OR "paid_days_per_year" >= 0);

-- พักร้อน (ประเภทค่าเริ่ม) → นับรอบวันเริ่มงาน
UPDATE "leave_type" SET "year_basis" = 'anniversary' WHERE "id" = '00000000-0000-4000-8000-000000000103';

-- ค่าเริ่มตามกฎหมาย — เปลี่ยนเฉพาะที่ยังเป็นค่าตั้งต้นเดิม (ไม่ทับที่ HR แก้แล้ว)
-- ลาป่วย: ลาได้ตามจริง (ไม่จำกัด) ได้ค่าจ้างไม่เกิน 30 วันทำงาน/ปี
UPDATE "leave_type" SET "paid_days_per_year" = 30 WHERE "id" = '00000000-0000-4000-8000-000000000101' AND "days_per_year" IS NULL AND "paid_days_per_year" IS NULL;
-- ลากิจ: ได้ค่าจ้างอย่างน้อย 3 วันทำงาน/ปี
UPDATE "leave_type" SET "days_per_year" = 3 WHERE "id" = '00000000-0000-4000-8000-000000000102' AND "days_per_year" IS NULL;
-- ลาคลอด: 98 วัน (นายจ้างจ่าย 45 วัน — ส่วนที่เหลือประกันสังคม)
UPDATE "leave_type" SET "days_per_year" = 98, "paid_days_per_year" = 45 WHERE "id" = '00000000-0000-4000-8000-000000000104' AND "days_per_year" IS NULL;
-- ลารับราชการทหาร: ได้ค่าจ้างไม่เกิน 60 วัน/ปี
INSERT INTO "leave_type" ("id", "code", "name", "paid", "units", "days_per_year", "paid_days_per_year", "require_years", "sort")
VALUES ('00000000-0000-4000-8000-000000000107', 'military', 'ลารับราชการทหาร', true, ARRAY['full'], NULL, 60, 0, 7)
ON CONFLICT DO NOTHING;

-- ใบลาพักร้อนเดิม: ปีหักสิทธิ์ = ปีที่เริ่มรอบวันเริ่มงานของวันเริ่มลา (คนที่มีวันเริ่มงาน) — ปิด guard ชั่วคราวเฉพาะคอลัมน์ year
ALTER TABLE "leave_request" DISABLE TRIGGER "leave_request_guard";
ALTER TABLE "leave_request" DISABLE TRIGGER "leave_request_no_overlap";
UPDATE "leave_request" r SET "year" = CASE
    WHEN r."start_date" >= make_date(EXTRACT(YEAR FROM r."start_date")::int, EXTRACT(MONTH FROM e."start_date")::int, LEAST(EXTRACT(DAY FROM e."start_date")::int, CASE WHEN EXTRACT(MONTH FROM e."start_date") = 2 AND EXTRACT(DAY FROM e."start_date") = 29 THEN 28 ELSE 31 END))
      THEN EXTRACT(YEAR FROM r."start_date")::int
    ELSE EXTRACT(YEAR FROM r."start_date")::int - 1 END
  FROM "employee" e, "leave_type" t
  WHERE r."employee_id" = e."id" AND r."leave_type_id" = t."id" AND t."year_basis" = 'anniversary' AND e."start_date" IS NOT NULL;
ALTER TABLE "leave_request" ENABLE TRIGGER "leave_request_no_overlap";
ALTER TABLE "leave_request" ENABLE TRIGGER "leave_request_guard";
