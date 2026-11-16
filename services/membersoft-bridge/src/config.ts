// ค่าตั้งของ service อ่านจาก environment ครั้งเดียวตอนเริ่ม
// BRIDGE_API_KEY บังคับ — ไม่มีค่า default ในโค้ด (ช่องเดิมใน core เคยมีค่า default ฝังไว้ ไม่ทำซ้ำ)

export interface BridgeConfig {
  port: number;
  apiKey: string;
  internalKey: string; // key ของช่องรับเหตุการณ์จาก service อื่น (header x-internal-key) — ต้องไม่ใช่ค่าเดียวกับ apiKey
  allowedIps: string[]; // ว่าง = ไม่จำกัด IP
  trustProxy: boolean; // true เมื่ออยู่หลัง nginx เพื่ออ่าน IP จริงจาก X-Forwarded-For
  databaseUrl: string; // ต้องชี้ schema `bridge` เท่านั้น
}

const MIN_KEY_LENGTH = 32;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): BridgeConfig {
  const apiKey = (env.BRIDGE_API_KEY || '').trim();
  if (apiKey.length < MIN_KEY_LENGTH) {
    throw new Error(
      `BRIDGE_API_KEY ต้องตั้งค่าและยาวอย่างน้อย ${MIN_KEY_LENGTH} ตัวอักษร`,
    );
  }
  const internalKey = (env.INTERNAL_EVENT_KEY || '').trim();
  if (internalKey.length < MIN_KEY_LENGTH) {
    throw new Error(`INTERNAL_EVENT_KEY ต้องตั้งค่าและยาวอย่างน้อย ${MIN_KEY_LENGTH} ตัวอักษร`);
  }
  if (internalKey === apiKey) {
    throw new Error('INTERNAL_EVENT_KEY ต้องไม่ใช่ค่าเดียวกับ BRIDGE_API_KEY (MemberSoft เห็น API key ใน URL)');
  }
  return {
    port: Number(env.PORT) || 4100,
    apiKey,
    internalKey,
    allowedIps: (env.BRIDGE_ALLOWED_IPS || '')
      .split(',')
      .map((ip) => ip.trim())
      .filter(Boolean),
    trustProxy: env.TRUST_PROXY === 'true',
    databaseUrl: checkDatabaseUrl(env.BRIDGE_DATABASE_URL),
  };
}

// กันการชี้ไปที่ schema public ของ core โดยไม่ตั้งใจ — service นี้เขียนได้เฉพาะ schema bridge
export function checkDatabaseUrl(url: string | undefined): string {
  if (!url) throw new Error('BRIDGE_DATABASE_URL ต้องตั้งค่า');
  let schema: string | null;
  try {
    schema = new URL(url).searchParams.get('schema');
  } catch {
    throw new Error('BRIDGE_DATABASE_URL รูปแบบไม่ถูกต้อง');
  }
  if (schema !== 'bridge') {
    throw new Error('BRIDGE_DATABASE_URL ต้องลงท้ายด้วย ?schema=bridge');
  }
  return url;
}
