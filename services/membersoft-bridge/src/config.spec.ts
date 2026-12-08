import { checkDatabaseUrl, loadConfig } from './config';

describe('loadConfig', () => {
  const key = 'k'.repeat(32);
  const ikey = 'i'.repeat(32);
  const db = 'postgresql://u:p@localhost:5432/app?schema=bridge';

  it('ไม่ยอมเริ่มถ้าไม่มี key หรือ key สั้นเกิน', () => {
    expect(() => loadConfig({ BRIDGE_DATABASE_URL: db, INTERNAL_EVENT_KEY: ikey })).toThrow(
      'BRIDGE_API_KEY',
    );
    expect(() =>
      loadConfig({ BRIDGE_API_KEY: 'short', BRIDGE_DATABASE_URL: db, INTERNAL_EVENT_KEY: ikey }),
    ).toThrow();
  });

  it('อ่านค่าตั้ง', () => {
    expect(
      loadConfig({
        BRIDGE_API_KEY: key,
        INTERNAL_EVENT_KEY: ikey,
        BRIDGE_DATABASE_URL: db,
        PORT: '4200',
        BRIDGE_ALLOWED_IPS: '1.2.3.4, 5.6.7.8',
        TRUST_PROXY: 'true',
      }),
    ).toEqual({
      port: 4200,
      apiKey: key,
      internalKey: ikey,
      allowedIps: ['1.2.3.4', '5.6.7.8'],
      trustProxy: true,
      databaseUrl: db,
    });
    expect(
      loadConfig({ BRIDGE_API_KEY: key, INTERNAL_EVENT_KEY: ikey, BRIDGE_DATABASE_URL: db }).port,
    ).toBe(4100);
  });
});

describe('INTERNAL_EVENT_KEY', () => {
  const key = 'k'.repeat(32);
  const db = 'postgresql://u:p@localhost:5432/app?schema=bridge';
  it('บังคับ ≥ 32 ตัว และต้องไม่ซ้ำกับ BRIDGE_API_KEY', () => {
    expect(() => loadConfig({ BRIDGE_API_KEY: key, BRIDGE_DATABASE_URL: db })).toThrow('INTERNAL_EVENT_KEY');
    expect(() => loadConfig({ BRIDGE_API_KEY: key, INTERNAL_EVENT_KEY: 'short', BRIDGE_DATABASE_URL: db })).toThrow('INTERNAL_EVENT_KEY');
    expect(() => loadConfig({ BRIDGE_API_KEY: key, INTERNAL_EVENT_KEY: key, BRIDGE_DATABASE_URL: db })).toThrow('ไม่ใช่ค่าเดียวกับ');
  });
});

describe('checkDatabaseUrl', () => {
  it('ยอมรับเฉพาะ schema=bridge', () => {
    expect(() => checkDatabaseUrl(undefined)).toThrow('ต้องตั้งค่า');
    expect(() =>
      checkDatabaseUrl('postgresql://u:p@localhost:5432/app'),
    ).toThrow('schema=bridge');
    expect(() =>
      checkDatabaseUrl('postgresql://u:p@localhost:5432/app?schema=public'),
    ).toThrow('schema=bridge');
    expect(() => checkDatabaseUrl('not a url')).toThrow('รูปแบบ');
    expect(
      checkDatabaseUrl('postgresql://u:p@db:5432/app?schema=bridge'),
    ).toContain('schema=bridge');
  });
});
