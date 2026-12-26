-- ตารางขนส่ง: รอบวิ่งต่อสาย (ทุกกี่สัปดาห์ / คู่-คนเดียว-อัตโนมัติ ต่อวัน / รวมเที่ยวกับสายอื่น) + คนประจำสาย — SRC-0114 (2026-12-23)
ALTER TABLE "transport_line" ADD COLUMN "schedule" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "transport_line" ADD COLUMN "fixed_ids" UUID[] NOT NULL DEFAULT '{}';

-- แปลงของเดิม: วันที่วิ่ง → ทุกสัปดาห์, solo → คนเดียว ไม่งั้นอัตโนมัติ
UPDATE "transport_line" SET "schedule" = COALESCE((
  SELECT jsonb_agg(jsonb_build_object('wd', d, 'every', 1, 'crew', CASE WHEN "solo" THEN 'solo' ELSE 'auto' END) ORDER BY d)
  FROM unnest("weekdays") AS d
), '[]'::jsonb);
