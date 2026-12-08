-- สร้าง DB user `master_app` ที่ใช้ได้เฉพาะ schema `master` — ให้ master-data ใช้แทน user ของ core
-- รันด้วย superuser/เจ้าของ database (ไม่ใช่ master_app) รันซ้ำได้ — ถ้ามี user แล้วจะเปลี่ยนรหัสผ่านให้
--
--   psql "<URL ของ admin ไม่ใส่ ?schema>" -v ON_ERROR_STOP=1 -v pw="$(openssl rand -hex 24)" \
--        -f scripts/db/create-master-user.sql
--
-- จดรหัสผ่านที่ส่งเข้า -v pw ไว้ใส่ MASTER_DATABASE_URL:
--   postgresql://master_app:<pw>@<host>:<port>/<database>?schema=master
--
-- สิ่งที่ทำ: สร้าง/อัปเดต user, ให้เป็นเจ้าของ schema master (จึงรัน prisma migrate deploy เองได้),
-- ตั้ง search_path = master — ไม่ GRANT อะไรใน schema public ของ core
-- ไม่แตะข้อมูลหรือสิทธิ์ของ user อื่น

\if :{?pw}
\else
  \echo 'ต้องส่งรหัสผ่านด้วย -v pw=...'
  \quit
\endif

BEGIN;

SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'master_app') AS role_exists \gset
\if :role_exists
  ALTER ROLE master_app WITH LOGIN PASSWORD :'pw';
\else
  CREATE ROLE master_app WITH LOGIN PASSWORD :'pw'
    NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
\endif

ALTER ROLE master_app SET search_path = master;
ALTER ROLE master_app CONNECTION LIMIT 20;

DO $$
BEGIN
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO master_app', current_database());
END $$;

-- ค้นหาชื่อสินค้าแบบสะกดผิด (master ใช้ public.gin_trgm_ops — ไม่ได้ GRANT ตารางใน public)
CREATE EXTENSION IF NOT EXISTS pg_trgm SCHEMA public;

CREATE SCHEMA IF NOT EXISTS master AUTHORIZATION master_app;
ALTER SCHEMA master OWNER TO master_app;

-- ถ้าเคยสร้างตารางใน master ด้วย user อื่นไว้แล้ว (เช่น db push บนเครื่อง dev) โอนให้ master_app
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT tablename FROM pg_tables WHERE schemaname = 'master' LOOP
    EXECUTE format('ALTER TABLE master.%I OWNER TO master_app', r.tablename);
  END LOOP;
  FOR r IN SELECT sequencename FROM pg_sequences WHERE schemaname = 'master' LOOP
    EXECUTE format('ALTER SEQUENCE master.%I OWNER TO master_app', r.sequencename);
  END LOOP;
END $$;

COMMIT;

-- ตรวจผล: ตารางนอก schema master ที่ master_app อ่าน/เขียนได้ ควรเป็น 0
-- ถ้าไม่ใช่ 0 แปลว่ามีตารางที่ GRANT ให้ PUBLIC ไว้ — ดูรายชื่อแล้วตัดสินใจก่อน revoke (กระทบ user อื่น)
SELECT count(*) AS readable_tables_outside_master
FROM pg_tables
WHERE schemaname NOT IN ('master', 'pg_catalog', 'information_schema')
  AND (has_table_privilege('master_app', format('%I.%I', schemaname, tablename), 'SELECT')
    OR has_table_privilege('master_app', format('%I.%I', schemaname, tablename), 'INSERT,UPDATE,DELETE'));
