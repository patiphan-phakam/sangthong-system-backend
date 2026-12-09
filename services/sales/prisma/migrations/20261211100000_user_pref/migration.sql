-- ค่าส่วนตัวรายผู้ใช้ (ปุ่มลัดหน้าขาย) — ค่าเริ่มของร้านอยู่ใน app_setting key 'pos.keymap.default'
CREATE TABLE "user_pref" (
    "username" VARCHAR(100) NOT NULL,
    "key" VARCHAR(60) NOT NULL,
    "value" JSONB NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "user_pref_pkey" PRIMARY KEY ("username","key")
);
