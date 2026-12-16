-- หมายเหตุถึงผู้ขายทั้งใบ (กรอกตอนสร้าง PO จากหน้าจุดสั่งซื้อ / หน้าสร้าง PO — แสดงในใบพิมพ์และลิงก์ผู้แทน)
ALTER TABLE "purchase_order" ADD COLUMN "note" TEXT;
