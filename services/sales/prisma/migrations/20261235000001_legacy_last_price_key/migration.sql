-- จับคู่รหัส MemberSoft แบบตัด 0 หน้า (master-data เก็บ legacy_code แบบนี้ — ตรงกับ matchKey ของตัวนำเข้า) — UAT 2026-12-25 พบลูกค้า 418 / สินค้า 66 รายที่ต่างแค่ 0 หน้า
CREATE INDEX "legacy_last_price_key" ON "legacy_last_price" (ltrim("ms_customer", '0'), ltrim("ms_product", '0'));
