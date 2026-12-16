// กฎของแจ้งเตือนกลาง (ไม่แตะ DB — ทดสอบใน rules.spec.ts)

export const LEVELS = ['overdue', 'due', 'soon'] as const;
export interface IncomingAlert { key: string; kind: string; level: string; title: string; detail: string; link: string; permission: string; rev: string }
export interface Stored { id: string; key: string; rev: string; level: string; title: string; detail: string; link: string; permission: string; kind: string; resolvedAt: Date | null }

const cut = (v: unknown, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

// ตรวจ/ตัดข้อมูลจาก service — ลิงก์ต้องเป็นหน้าในระบบ (/page/...) เท่านั้น กันลิงก์ออกนอก/javascript:
export function clean(service: string, x: any): IncomingAlert | null {
  if (!x || typeof x !== 'object') return null;
  const key = cut(x.key, 200), title = cut(x.title, 300), link = cut(x.link, 300), permission = cut(x.permission, 80);
  if (!key || !title || !permission || !/^\/page\/[A-Za-z0-9/_\-.?=&%]*$/.test(link)) return null;
  const level = (LEVELS as readonly string[]).includes(x.level) ? x.level : 'soon';
  return { key: `${service}:${key}`, kind: cut(x.kind, 40) || service, level, title, detail: cut(x.detail, 500), link, permission, rev: cut(x.rev, 100) };
}

export interface Plan { create: IncomingAlert[]; update: { id: string; data: IncomingAlert; renotify: boolean }[]; resolve: string[] }

// เทียบรายการปัจจุบันของ service กับที่เก็บไว้ (เฉพาะของ service นั้น)
// ใหม่ = สร้าง · rev เปลี่ยน หรือจบแล้วกลับมาใหม่ = แจ้งใหม่ (ล้างการอ่าน) · เนื้อหาเปลี่ยนเฉย ๆ = แก้ข้อความ · หายไป = จบ
export function plan(stored: Stored[], incoming: IncomingAlert[]): Plan {
  const byKey = new Map(stored.map((s) => [s.key, s]));
  const seen = new Set<string>();
  const out: Plan = { create: [], update: [], resolve: [] };
  for (const a of incoming) {
    if (seen.has(a.key)) continue;
    seen.add(a.key);
    const s = byKey.get(a.key);
    if (!s) {
      out.create.push(a);
      continue;
    }
    const renotify = s.resolvedAt !== null || s.rev !== a.rev;
    const changed = renotify || s.level !== a.level || s.title !== a.title || s.detail !== a.detail || s.link !== a.link || s.permission !== a.permission || s.kind !== a.kind;
    if (changed) out.update.push({ id: s.id, data: a, renotify });
  }
  for (const s of stored) if (s.resolvedAt === null && !seen.has(s.key)) out.resolve.push(s.id);
  return out;
}

// เห็นเฉพาะเรื่องที่มีสิทธิ์ใน service นั้น
// ตั้งค่ารายเรื่อง (หน้าตั้งค่า): off = ไม่แจ้งใคร · users = ให้เห็นเพิ่มแม้ไม่มีสิทธิ์ · exclude = ไม่ให้เห็นแม้มีสิทธิ์
export interface KindRule { off?: boolean; users?: string[]; exclude?: string[] }
export interface NotifySettings { params: Record<string, number>; kinds: Record<string, KindRule> }

export function canSee(n: { service: string; kind?: string; permission: string }, perms: Record<string, string[]>, username?: string, rules?: Record<string, KindRule>): boolean {
  const rule = rules?.[`${n.service}:${n.kind}`];
  if (rule?.off) return false;
  if (username && rule?.exclude?.includes(username)) return false;
  if (username && rule?.users?.includes(username)) return true;
  return (perms[n.service] || []).includes(n.permission);
}

const USER = /^[A-Za-z0-9._@-]{1,100}$/;
// ตรวจ/ตัดค่าที่ส่งมาจากหน้าตั้งค่า
export function cleanSettings(b: any, params: { key: string; def: number; min: number; max: number }[]): NotifySettings {
  const out: NotifySettings = { params: {}, kinds: {} };
  for (const p of params) {
    const v = Number(b?.params?.[p.key]);
    out.params[p.key] = Number.isFinite(v) ? Math.min(p.max, Math.max(p.min, Math.round(v))) : p.def;
  }
  for (const [k, r] of Object.entries<any>(b?.kinds || {})) {
    if (!/^[a-z-]{1,40}:[a-z_]{1,40}$/.test(k)) continue;
    const users = (Array.isArray(r?.users) ? r.users : []).map(String).filter((u: string) => USER.test(u)).slice(0, 100);
    const exclude = (Array.isArray(r?.exclude) ? r.exclude : []).map(String).filter((u: string) => USER.test(u)).slice(0, 100);
    if (r?.off || users.length || exclude.length) out.kinds[k] = { ...(r?.off ? { off: true } : {}), ...(users.length ? { users } : {}), ...(exclude.length ? { exclude } : {}) };
  }
  return out;
}

const RANK: Record<string, number> = { overdue: 0, due: 1, soon: 2 };
// ยังไม่อ่านก่อน → ระดับ (เลยกำหนด → ถึง → ใกล้) → ใหม่ก่อน
export function sortItems<T extends { read: boolean; level: string; notifiedAt: Date }>(xs: T[]): T[] {
  return [...xs].sort((a, b) => Number(a.read) - Number(b.read) || (RANK[a.level] ?? 9) - (RANK[b.level] ?? 9) || b.notifiedAt.getTime() - a.notifiedAt.getTime());
}
