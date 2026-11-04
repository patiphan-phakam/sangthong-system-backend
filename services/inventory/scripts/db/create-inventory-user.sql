-- สร้าง DB user `inventory_app` ที่ใช้ได้เฉพาะ schema `inventory` — ให้ inventory ใช้แทน user ของ core
-- รันด้วย superuser/เจ้าของ database (ไม่ใช่ inventory_app) รันซ้ำได้ — ถ้ามี user แล้วจะเปลี่ยนรหัสผ่านให้
--
--   psql "<URL ของ admin ไม่ใส่ ?schema>" -v ON_ERROR_STOP=1 -v pw="$(openssl rand -hex 24)" \
--        -f scripts/db/create-inventory-user.sql
--
-- จดรหัสผ่านที่ส่งเข้า -v pw ไว้ใส่ INVENTORY_DATABASE_URL:
--   postgresql://inventory_app:<pw>@<host>:<port>/<database>?schema=inventory
--
-- สิ่งที่ทำ: สร้าง/อัปเดต user, ให้เป็นเจ้าของ schema inventory (จึงรัน prisma migrate deploy เองได้),
-- ตั้ง search_path = inventory — ไม่ GRANT อะไรใน schema public ของ core
-- ไม่แตะข้อมูลหรือสิทธิ์ของ user อื่น

\if :{?pw}
\else
  \echo 'ต้องส่งรหัสผ่านด้วย -v pw=...'
  \quit
\endif

BEGIN;

SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'inventory_app') AS role_exists \gset
\if :role_exists
  ALTER ROLE inventory_app WITH LOGIN PASSWORD :'pw';
\else
  CREATE ROLE inventory_app WITH LOGIN PASSWORD :'pw'
    NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
\endif

ALTER ROLE inventory_app SET search_path = inventory;
ALTER ROLE inventory_app CONNECTION LIMIT 20;

DO $$
BEGIN
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO inventory_app', current_database());
END $$;

CREATE SCHEMA IF NOT EXISTS inventory AUTHORIZATION inventory_app;
ALTER SCHEMA inventory OWNER TO inventory_app;

-- ถ้าเคยสร้างตารางใน inventory ด้วย user อื่นไว้แล้ว (เช่น db push บนเครื่อง dev) โอนให้ inventory_app
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT tablename FROM pg_tables WHERE schemaname = 'inventory' LOOP
    EXECUTE format('ALTER TABLE inventory.%I OWNER TO inventory_app', r.tablename);
  END LOOP;
  FOR r IN SELECT sequencename FROM pg_sequences WHERE schemaname = 'inventory' LOOP
    EXECUTE format('ALTER SEQUENCE inventory.%I OWNER TO inventory_app', r.sequencename);
  END LOOP;
END $$;

COMMIT;

-- ตรวจผล: ตารางนอก schema inventory ที่ inventory_app อ่าน/เขียนได้ ควรเป็น 0
-- ถ้าไม่ใช่ 0 แปลว่ามีตารางที่ GRANT ให้ PUBLIC ไว้ — ดูรายชื่อแล้วตัดสินใจก่อน revoke (กระทบ user อื่น)
SELECT count(*) AS readable_tables_outside_inventory
FROM pg_tables
WHERE schemaname NOT IN ('inventory', 'pg_catalog', 'information_schema')
  AND (has_table_privilege('inventory_app', format('%I.%I', schemaname, tablename), 'SELECT')
    OR has_table_privilege('inventory_app', format('%I.%I', schemaname, tablename), 'INSERT,UPDATE,DELETE'));
