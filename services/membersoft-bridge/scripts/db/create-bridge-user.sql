-- สร้าง DB user `bridge_app` ที่ใช้ได้เฉพาะ schema `bridge` — ให้ membersoft-bridge ใช้แทน user ของ core
-- รันด้วย superuser/เจ้าของ database (ไม่ใช่ bridge_app) รันซ้ำได้ — ถ้ามี user แล้วจะเปลี่ยนรหัสผ่านให้
--
--   psql "<URL ของ admin ไม่ใส่ ?schema>" -v ON_ERROR_STOP=1 -v pw="$(openssl rand -hex 24)" \
--        -f scripts/db/create-bridge-user.sql
--
-- จดรหัสผ่านที่ส่งเข้า -v pw ไว้ใส่ BRIDGE_DATABASE_URL:
--   postgresql://bridge_app:<pw>@<host>:<port>/<database>?schema=bridge
--
-- สิ่งที่ทำ: สร้าง/อัปเดต user, ให้เป็นเจ้าของ schema bridge (จึงรัน prisma migrate deploy เองได้),
-- ตั้ง search_path = bridge — ไม่ GRANT อะไรใน schema public ของ core
-- ไม่แตะข้อมูลหรือสิทธิ์ของ user อื่น

\if :{?pw}
\else
  \echo 'ต้องส่งรหัสผ่านด้วย -v pw=...'
  \quit
\endif

BEGIN;

SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'bridge_app') AS role_exists \gset
\if :role_exists
  ALTER ROLE bridge_app WITH LOGIN PASSWORD :'pw';
\else
  CREATE ROLE bridge_app WITH LOGIN PASSWORD :'pw'
    NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
\endif

ALTER ROLE bridge_app SET search_path = bridge;
ALTER ROLE bridge_app CONNECTION LIMIT 20;

DO $$
BEGIN
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO bridge_app', current_database());
END $$;

CREATE SCHEMA IF NOT EXISTS bridge AUTHORIZATION bridge_app;
ALTER SCHEMA bridge OWNER TO bridge_app;

-- ถ้าเคยสร้างตารางใน bridge ด้วย user อื่นไว้แล้ว (เช่น db push บนเครื่อง dev) โอนให้ bridge_app
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT tablename FROM pg_tables WHERE schemaname = 'bridge' LOOP
    EXECUTE format('ALTER TABLE bridge.%I OWNER TO bridge_app', r.tablename);
  END LOOP;
  FOR r IN SELECT sequencename FROM pg_sequences WHERE schemaname = 'bridge' LOOP
    EXECUTE format('ALTER SEQUENCE bridge.%I OWNER TO bridge_app', r.sequencename);
  END LOOP;
END $$;

COMMIT;

-- ตรวจผล: ตารางนอก schema bridge ที่ bridge_app อ่าน/เขียนได้ ควรเป็น 0
-- ถ้าไม่ใช่ 0 แปลว่ามีตารางที่ GRANT ให้ PUBLIC ไว้ — ดูรายชื่อแล้วตัดสินใจก่อน revoke (กระทบ user อื่น)
SELECT count(*) AS readable_tables_outside_bridge
FROM pg_tables
WHERE schemaname NOT IN ('bridge', 'pg_catalog', 'information_schema')
  AND (has_table_privilege('bridge_app', format('%I.%I', schemaname, tablename), 'SELECT')
    OR has_table_privilege('bridge_app', format('%I.%I', schemaname, tablename), 'INSERT,UPDATE,DELETE'));
