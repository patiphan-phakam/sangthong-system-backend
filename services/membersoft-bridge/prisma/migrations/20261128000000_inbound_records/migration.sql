-- ข้อมูลที่ MemberSoft ส่งผ่าน REST API v1 (พักรอตรวจ/นำเข้า)
CREATE TABLE "inbound_record" (
    "dataset" VARCHAR(40) NOT NULL,
    "key" VARCHAR(400) NOT NULL,
    "data" JSONB NOT NULL,
    "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inbound_record_pkey" PRIMARY KEY ("dataset","key")
);
