-- ขั้นตอนขอความยินยอมเก็บข้อมูลสุขภาพ (ฉบับข้อความ / วิธี / ถอนความยินยอม)
-- AlterTable
ALTER TABLE "customer_health" ADD COLUMN     "consent_method" VARCHAR(20),
ADD COLUMN     "consent_version" INTEGER,
ADD COLUMN     "withdrawn_at" TIMESTAMPTZ(6),
ADD COLUMN     "withdrawn_by" VARCHAR(100);

ALTER TABLE "customer_health" ADD CONSTRAINT "customer_health_consent_method" CHECK ("consent_method" IS NULL OR "consent_method" IN ('verbal', 'signed'));
