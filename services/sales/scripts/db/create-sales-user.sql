-- สร้าง DB user `sales_app` ที่ใช้ได้เฉพาะ schema `sales` — ให้ sales ใช้แทน user ของ core
-- รันด้วย superuser/เจ้าของ database (ไม่ใช่ sales_app) รันซ้ำได้ — ถ้ามี user แล้วจะเปลี่ยนรหัสผ่านให้
--
--   psql "<URL ของ admin ไม่ใส่ ?schema>" -v ON_ERROR_STOP=1 -v pw="$(openssl rand -hex 24)" \
--        -f scripts/db/create-sales-user.sql
--
-- จดรหัสผ่านที่ส่งเข้า -v pw ไว้ใส่ SALES_DATABASE_URL:
--   postgresql://sales_app:<pw>@<host>:<port>/<database>?schema=sales
--
-- สิ่งที่ทำ: สร้าง/อัปเดต user, ให้เป็นเจ้าของ schema sales (จึงรัน prisma migrate deploy เองได้),
-- ตั้ง search_path = sales — ไม่ GRANT อะไรใน schema public ของ core
-- ไม่แตะข้อมูลหรือสิทธิ์ของ user อื่น

\if :{?pw}
\else
  \echo 'ต้องส่งรหัสผ่านด้วย -v pw=...'
  \quit
\endif

BEGIN;

SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sales_app') AS role_exists \gset
\if :role_exists
  ALTER ROLE sales_app WITH LOGIN PASSWORD :'pw';
\else
  CREATE ROLE sales_app WITH LOGIN PASSWORD :'pw'
    NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
\endif

ALTER ROLE sales_app SET search_path = sales;
ALTER ROLE sales_app CONNECTION LIMIT 20;

DO $$
BEGIN
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO sales_app', current_database());
END $$;

CREATE SCHEMA IF NOT EXISTS sales AUTHORIZATION sales_app;
ALTER SCHEMA sales OWNER TO sales_app;

-- ถ้าเคยสร้างตารางใน sales ด้วย user อื่นไว้แล้ว (เช่น db push บนเครื่อง dev) โอนให้ sales_app
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT tablename FROM pg_tables WHERE schemaname = 'sales' LOOP
    EXECUTE format('ALTER TABLE sales.%I OWNER TO sales_app', r.tablename);
  END LOOP;
  FOR r IN SELECT sequencename FROM pg_sequences WHERE schemaname = 'sales' LOOP
    EXECUTE format('ALTER SEQUENCE sales.%I OWNER TO sales_app', r.sequencename);
  END LOOP;
END $$;

COMMIT;

-- ตรวจผล: ตารางนอก schema sales ที่ sales_app อ่าน/เขียนได้ ควรเป็น 0
-- ถ้าไม่ใช่ 0 แปลว่ามีตารางที่ GRANT ให้ PUBLIC ไว้ — ดูรายชื่อแล้วตัดสินใจก่อน revoke (กระทบ user อื่น)
SELECT count(*) AS readable_tables_outside_sales
FROM pg_tables
WHERE schemaname NOT IN ('sales', 'pg_catalog', 'information_schema')
  AND (has_table_privilege('sales_app', format('%I.%I', schemaname, tablename), 'SELECT')
    OR has_table_privilege('sales_app', format('%I.%I', schemaname, tablename), 'INSERT,UPDATE,DELETE'));
