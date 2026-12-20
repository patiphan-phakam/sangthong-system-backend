// ค่าตั้งของ service อ่านจาก environment ครั้งเดียวตอนเริ่ม — ไม่มีค่า default ของความลับในโค้ด
export abstract class ServiceConfig {
  port: number;
  databaseUrl: string; // ต้องชี้ schema ของ service นี้เท่านั้น
  jwtSecret: string; // ใช้ตรวจ token ที่ core ออกให้ (CORE_JWT_SECRET)
  internalKey: string; // key ของช่องรับเหตุการณ์ระหว่าง service
  roles: Record<string, string[]>; // ค่าตั้งต้นบทบาท → username จาก env (บันทึกจากหน้าตั้งค่าสิทธิ์แล้ว ค่าใน DB ชนะ)
  trustProxy: boolean;
  peers: Record<string, string>; // purchasing → PO/ดีล/ของคืน/ข้อเสนอ (ต้องมี)
  repJwtSecret: string; // PARTNER_JWT_SECRET — เซ็น token ของผู้แทน (คนละตัวกับ core: token ผู้แทนใช้กับ API พนักงานไม่ได้)
  uploadDir: string; // รูปนามบัตร/โปรไฟล์
  cookieSecure: boolean; // cookie ผู้แทน Secure (https) — ปิดได้เฉพาะเครื่อง dev
}

const MIN_SECRET = 16;
const MIN_KEY = 32;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServiceConfig {
  const jwtSecret = (env.CORE_JWT_SECRET || '').trim();
  if (jwtSecret.length < MIN_SECRET) throw new Error('CORE_JWT_SECRET ต้องตั้งค่า');
  const internalKey = (env.INTERNAL_EVENT_KEY || '').trim();
  if (internalKey.length < MIN_KEY)
    throw new Error(`INTERNAL_EVENT_KEY ต้องตั้งค่าและยาวอย่างน้อย ${MIN_KEY} ตัวอักษร`);
  const repJwtSecret = (env.PARTNER_JWT_SECRET || '').trim();
  if (repJwtSecret.length < MIN_KEY) throw new Error(`PARTNER_JWT_SECRET ต้องตั้งค่าและยาวอย่างน้อย ${MIN_KEY} ตัวอักษร`);
  if (repJwtSecret === jwtSecret) throw new Error('PARTNER_JWT_SECRET ต้องไม่ซ้ำกับ CORE_JWT_SECRET');
  return {
    port: Number(env.PORT) || 5200,
    databaseUrl: checkDatabaseUrl(env.PARTNER_DATABASE_URL),
    jwtSecret,
    internalKey,
    roles: parseRoles(env.PARTNER_ROLES || ''),
    trustProxy: env.TRUST_PROXY === 'true',
    peers: parsePeers(env.PEER_URLS || ''),
    repJwtSecret,
    uploadDir: (env.UPLOAD_DIR || './uploads').trim(),
    cookieSecure: env.REP_COOKIE_SECURE !== 'false',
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

// "purchasing=http://127.0.0.1:4200,fleet=http://127.0.0.1:4800"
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
  if (!url) throw new Error('PARTNER_DATABASE_URL ต้องตั้งค่า');
  let schema: string | null;
  try {
    schema = new URL(url).searchParams.get('schema');
  } catch {
    throw new Error('PARTNER_DATABASE_URL รูปแบบไม่ถูกต้อง');
  }
  if (schema !== 'partner') throw new Error('PARTNER_DATABASE_URL ต้องลงท้ายด้วย ?schema=partner');
  return url;
}
