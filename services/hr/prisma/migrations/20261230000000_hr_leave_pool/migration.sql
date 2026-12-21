-- สิทธิ์ลารวม 6 วันต่อรอบโบนัส (VAL-0023) + ค่าจ้างวันหยุด "2 แรง" ตั้งได้ต่อวันหยุด (VAL-0023 Q-0374)
-- leave_type.in_pool: ใบลาประเภทนี้ใช้สิทธิ์รวมต่อรอบโบนัส (ค่าเริ่มทุกประเภท — ข้อ B ตั้งรายประเภทได้)
ALTER TABLE "leave_type" ADD COLUMN "in_pool" BOOLEAN NOT NULL DEFAULT true;
-- bonus_round.pool_days: จำนวนวันสิทธิ์รวม (0 = ไม่มีสิทธิ์รวม ลาวันไหนก็หักตาม deduct_bonus) · pool_require_years: ต้องทำงานครบกี่ปี ณ วันลา
ALTER TABLE "bonus_round" ADD COLUMN "pool_days" DECIMAL(5,2) NOT NULL DEFAULT 6;
ALTER TABLE "bonus_round" ADD COLUMN "pool_require_years" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "bonus_round" ADD CONSTRAINT "bonus_round_pool_chk" CHECK ("pool_days" >= 0 AND "pool_days" <= 60 AND "pool_require_years" >= 0 AND "pool_require_years" <= 10);
-- holiday.pay_multiplier: มาทำงานวันนี้ได้กี่แรง (1 = ปกติ · วันแรงงาน 1 พ.ค. = 2) — ใช้ช่วงเงินเดือน
ALTER TABLE "holiday" ADD COLUMN "pay_multiplier" DECIMAL(3,1) NOT NULL DEFAULT 1;
ALTER TABLE "holiday" ADD CONSTRAINT "holiday_pay_multiplier_chk" CHECK ("pay_multiplier" >= 1 AND "pay_multiplier" <= 3);
UPDATE "holiday" SET "pay_multiplier" = 2 WHERE to_char("date", 'MM-DD') = '05-01';
