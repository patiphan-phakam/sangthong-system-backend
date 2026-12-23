// ค่าตั้งของ service อ่านจาก environment ครั้งเดียวตอนเริ่ม — ไม่มีค่า default ของความลับในโค้ด
export abstract class ServiceConfig {
  port: number;
  databaseUrl: string; // ต้องชี้ schema ของ service นี้เท่านั้น
  jwtSecret: string; // ใช้ตรวจ token ที่ core ออกให้ (CORE_JWT_SECRET)
  internalKey: string; // key ของช่องรับเหตุการณ์ระหว่าง service
  roles: Record<string, string[]>; // ค่าตั้งต้นบทบาท → username จาก env (บันทึกจากหน้าตั้งค่าสิทธิ์แล้ว ค่าใน DB ชนะ)
  trustProxy: boolean;
  eventTargets: string[]; // service ที่รับเหตุการณ์การขาย เช่น inventory (ตัดสต๊อก) (SALES_EVENT_TARGETS) — ว่าง = ไม่เขียน outbox
  peers: Record<string, string>; // ชื่อ service → URL ฐาน เช่น inventory → http://127.0.0.1:4300
  arTarget: string; // service ลูกหนี้ที่รับบิลขายเชื่อ (SALES_AR_TARGET ค่าเริ่ม finance) — ต้องมีใน PEER_URLS จึงขายเชื่อได้
  promoCacheMs: number; // อายุ cache โปรที่อนุมัติแล้ว (PROMO_CACHE_SEC ค่าเริ่ม 30)
}

const MIN_SECRET = 16;
const MIN_KEY = 32;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServiceConfig {
  const jwtSecret = (env.CORE_JWT_SECRET || '').trim();
  if (jwtSecret.length < MIN_SECRET) throw new Error('CORE_JWT_SECRET ต้องตั้งค่า');
  const internalKey = (env.INTERNAL_EVENT_KEY || '').trim();
  if (internalKey.length < MIN_KEY)
    throw new Error(`INTERNAL_EVENT_KEY ต้องตั้งค่าและยาวอย่างน้อย ${MIN_KEY} ตัวอักษร`);
  return {
    port: Number(env.PORT) || 4700,
    databaseUrl: checkDatabaseUrl(env.SALES_DATABASE_URL),
    jwtSecret,
    internalKey,
    roles: parseRoles(env.SALES_ROLES || ''),
    trustProxy: env.TRUST_PROXY === 'true',
    eventTargets: (env.SALES_EVENT_TARGETS || '').split(',').map((x) => x.trim()).filter(Boolean),
    peers: parsePeers(env.PEER_URLS || ''),
    arTarget: (env.SALES_AR_TARGET || 'finance').trim(),
    promoCacheMs: Math.max(0, Number(env.PROMO_CACHE_SEC ?? 30) || 0) * 1000,
  };
}

// "approver:jack,su;receiver:ked,jae" → { approver: ['jack','su'], receiver: ['ked','jae'] }
export function parseRoles(s: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  s.split(';').map((x) => x.trim()).filter(Boolean).forEach((part) => {
    const [role, users] = part.split(':');
    if (!role || users === undefined) return;
    out[role.trim()] = users.split(',').map((u) => u.trim()).filter(Boolean);
  });
  return out;
}

// "inventory=http://127.0.0.1:4300,finance=http://127.0.0.1:4400"
export function parsePeers(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  s.split(',').map((x) => x.trim()).filter(Boolean).forEach((part) => {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim().replace(/\/$/, '');
  });
  return out;
}

// กันชี้ schema อื่นโดยไม่ตั้งใจ (โดยเฉพาะ public ของ core)
export function checkDatabaseUrl(url: string | undefined): string {
  if (!url) throw new Error('SALES_DATABASE_URL ต้องตั้งค่า');
  let schema: string | null;
  try {
    schema = new URL(url).searchParams.get('schema');
  } catch {
    throw new Error('SALES_DATABASE_URL รูปแบบไม่ถูกต้อง');
  }
  if (schema !== 'sales') throw new Error('SALES_DATABASE_URL ต้องลงท้ายด้วย ?schema=sales');
  return url;
}
