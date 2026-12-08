-- สร้าง DB user `returns_app` ที่ใช้ได้เฉพาะ schema `returns` — ให้ returns ใช้แทน user ของ core
-- รันด้วย superuser/เจ้าของ database (ไม่ใช่ returns_app) รันซ้ำได้ — ถ้ามี user แล้วจะเปลี่ยนรหัสผ่านให้
--
--   psql "<URL ของ admin ไม่ใส่ ?schema>" -v ON_ERROR_STOP=1 -v pw="$(openssl rand -hex 24)" \
--        -f scripts/db/create-returns-user.sql
--
-- จดรหัสผ่านที่ส่งเข้า -v pw ไว้ใส่ RETURNS_DATABASE_URL:
--   postgresql://returns_app:<pw>@<host>:<port>/<database>?schema=returns
--
-- สิ่งที่ทำ: สร้าง/อัปเดต user, ให้เป็นเจ้าของ schema returns (จึงรัน prisma migrate deploy เองได้),
-- ตั้ง search_path = returns — ไม่ GRANT อะไรใน schema public ของ core
-- ไม่แตะข้อมูลหรือสิทธิ์ของ user อื่น

\if :{?pw}
\else
  \echo 'ต้องส่งรหัสผ่านด้วย -v pw=...'
  \quit
\endif

BEGIN;

SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'returns_app') AS role_exists \gset
\if :role_exists
  ALTER ROLE returns_app WITH LOGIN PASSWORD :'pw';
\else
  CREATE ROLE returns_app WITH LOGIN PASSWORD :'pw'
    NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
\endif

ALTER ROLE returns_app SET search_path = returns;
ALTER ROLE returns_app CONNECTION LIMIT 20;

DO $$
BEGIN
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO returns_app', current_database());
END $$;

CREATE SCHEMA IF NOT EXISTS returns AUTHORIZATION returns_app;
ALTER SCHEMA returns OWNER TO returns_app;

-- ถ้าเคยสร้างตารางใน returns ด้วย user อื่นไว้แล้ว (เช่น db push บนเครื่อง dev) โอนให้ returns_app
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT tablename FROM pg_tables WHERE schemaname = 'returns' LOOP
    EXECUTE format('ALTER TABLE returns.%I OWNER TO returns_app', r.tablename);
  END LOOP;
  FOR r IN SELECT sequencename FROM pg_sequences WHERE schemaname = 'returns' LOOP
    EXECUTE format('ALTER SEQUENCE returns.%I OWNER TO returns_app', r.sequencename);
  END LOOP;
END $$;

COMMIT;

-- ตรวจผล: ตารางนอก schema returns ที่ returns_app อ่าน/เขียนได้ ควรเป็น 0
-- ถ้าไม่ใช่ 0 แปลว่ามีตารางที่ GRANT ให้ PUBLIC ไว้ — ดูรายชื่อแล้วตัดสินใจก่อน revoke (กระทบ user อื่น)
SELECT count(*) AS readable_tables_outside_returns
FROM pg_tables
WHERE schemaname NOT IN ('returns', 'pg_catalog', 'information_schema')
  AND (has_table_privilege('returns_app', format('%I.%I', schemaname, tablename), 'SELECT')
    OR has_table_privilege('returns_app', format('%I.%I', schemaname, tablename), 'INSERT,UPDATE,DELETE'));
