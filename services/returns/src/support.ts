// ใช้ร่วมใน service returns: ค่าตั้ง, เรียก service อื่น, timeline, เหตุการณ์สต๊อก
import { createHmac } from 'crypto';
import { Tx } from './common/prisma.service';
import { ServiceConfig } from './config';
import { enqueue } from './outbox';
import { DEFAULT_SETTINGS, Settings } from './rules';

export async function loadSettings(db: any): Promise<Settings> {
  const rows = await db.appSetting.findMany();
  const s: any = { ...DEFAULT_SETTINGS };
  for (const r of rows) if (r.key in s) s[r.key] = Number(r.value);
  return s;
}

// token สั้น ๆ ในนาม service (core/purchasing/inventory ตรวจลายเซ็น HS256 เดียวกัน)
export function serviceToken(secret: string, username = 'svc-returns') {
  const b = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const h = b({ alg: 'HS256', typ: 'JWT' });
  const p = b({ userId: username, username, exp: Math.floor(Date.now() / 1000) + 300 });
  return `${h}.${p}.${createHmac('sha256', secret).update(`${h}.${p}`).digest('base64url')}`;
}

export async function peerGet<T = any>(config: ServiceConfig, peer: 'core' | 'purchasing' | 'inventory', path: string): Promise<T> {
  const base = config.peers[peer];
  if (!base) throw new Error(`ยังไม่ได้ตั้ง PEER_URLS ของ ${peer}`);
  const prefix = peer === 'core' ? '/api' : `/api/${peer}`;
  const res = await fetch(`${base}${prefix}${path}`, { headers: { authorization: `Bearer ${serviceToken(config.jwtSecret)}` } });
  if (!res.ok) throw new Error(`${peer} ${path} HTTP ${res.status}`);
  return res.json() as Promise<T>;
}

// timeline (แก้/ลบไม่ได้ — trigger)
export function timeline(tx: Tx, actor: string, ref: { rtId?: string; srId?: string; creditId?: string; lineId?: string }, action: string, detail?: unknown, fileIds: string[] = []) {
  return (tx as any).returnEvent.create({ data: { actor, ...ref, action, detail: detail === undefined ? undefined : (detail as any), fileIds } });
}

export interface StockOp {
  op: 'in' | 'move' | 'out';
  proId: string;
  qtyBase: number;
  lotNo?: string | null;
  expDate?: string | Date | null;
  from?: string;
  to?: string;
  fromLocation?: string;
  toLocation?: string;
  movementType?: string;
}

// ส่งการย้ายของคืนให้ inventory (outbox — ส่งซ้ำได้ ปลายทางกันทำซ้ำ)
export function stockEvent(tx: Tx, ref: string, refType: 'RT' | 'SR', actor: string, ops: StockOp[]) {
  if (!ops.length) return Promise.resolve();
  const norm = ops.map((o) => ({ ...o, expDate: o.expDate ? new Date(o.expDate).toISOString().slice(0, 10) : null }));
  return enqueue(tx, 'return.stock', { ref, refType, actor, ops: norm });
}

export const iso = (d: Date | null | undefined) => (d ? new Date(d).toISOString().slice(0, 10) : null);
