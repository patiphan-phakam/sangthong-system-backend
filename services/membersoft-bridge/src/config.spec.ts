import { loadConfig } from './config';

describe('loadConfig', () => {
  const key = 'k'.repeat(32);

  it('ไม่ยอมเริ่มถ้าไม่มี key หรือ key สั้นเกิน', () => {
    expect(() => loadConfig({})).toThrow('BRIDGE_API_KEY');
    expect(() => loadConfig({ BRIDGE_API_KEY: 'short' })).toThrow();
  });

  it('อ่านค่าตั้ง', () => {
    expect(
      loadConfig({
        BRIDGE_API_KEY: key,
        PORT: '4200',
        BRIDGE_ALLOWED_IPS: '1.2.3.4, 5.6.7.8',
        TRUST_PROXY: 'true',
      }),
    ).toEqual({
      port: 4200,
      apiKey: key,
      allowedIps: ['1.2.3.4', '5.6.7.8'],
      trustProxy: true,
    });
    expect(loadConfig({ BRIDGE_API_KEY: key }).port).toBe(4100);
  });
});
