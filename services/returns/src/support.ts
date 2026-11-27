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

const CN_TOPIC_LABEL: Record<string, string> = { return: 'ของคืน', price_fix: 'แก้ราคา (คิดผิด)', retro_discount: 'ส่วนลดย้อนหลัง', special_price: 'ราคาพิเศษที่ตกลงภายหลัง', other: 'อื่น ๆ' };

// ส่ง CN ที่ออกแล้วให้ MemberSoft ดึงไปลดหนี้ (ช่อง D ของ bridge) — outbox: ไม่เปิด bridge = ไม่ทำอะไร
// ลูกค้าเลือก "ส่งของแทน" (settle=goods) ไม่ส่ง CN; รหัสลูกค้าใช้ของ MemberSoft ถ้ามี ไม่มี/หาไม่เจอ = รหัสใน Admin
export async function bridgeCredit(tx: Tx, config: ServiceConfig, c: any) {
  if (!['next_bill', 'collect'].includes(c.settle)) return;
  const t: any = tx;
  const lines: any[] = Array.isArray(c.lines) ? c.lines : [];
  const rtLineIds = lines.map((l) => l.rtLineId).filter(Boolean);
  const rtLines: any[] = rtLineIds.length ? await t.customerReturnLine.findMany({ where: { id: { in: rtLineIds } } }) : [];
  let reason = CN_TOPIC_LABEL[c.topic] || c.topic;
  if (c.topic === 'return' && rtLines.length) {
    const r = await t.returnReason.findUnique({ where: { code: rtLines[0].reason } });
    if (r) reason = r.label;
  }
  let cusCode: string = c.cusId;
  try {
    const cus = await peerGet<any>(config, 'core', `/customer/${encodeURIComponent(c.cusId)}`);
    if (cus?.cusIdMembersoft) cusCode = String(cus.cusIdMembersoft);
  } catch { /* ใช้รหัส Admin แทน */ }
  await enqueue(tx, 'bridge.credit', {
    cnNo: c.no, issuedAt: new Date().toISOString(), cusCode, billNo: c.billId, settle: c.settle, reason,
    deductPct: Number(c.deductPct) || 0, total: Number(c.amount), vatDoc: !!c.vatDoc,
    lines: lines.map((l) => {
      const rl = rtLines.find((x) => x.id === l.rtLineId);
      const unitNum = rl?.unitNum || 1;
      return { proId: l.proId, unit: rl?.unitName || '', qty: Number(l.qtyBase) / unitNum, unitPrice: Number(l.priceBase) * unitNum, amount: Math.round(Math.max(0, Number(l.qtyBase) * Number(l.priceBase) - (Number(l.promoDeduct) || 0)) * 100) / 100 }; // ยอดบรรทัดก่อนหัก % (หัวเอกสารมียอดสุทธิ)
    }),
  });
}

// ยอดที่กลับเข้าสต๊อกขาย → MemberSoft (ช่อง E): หน่วยตามบรรทัดคืน (ไม่มีหน่วย = หน่วยย่อย)
export function bridgeStockMovement(tx: Tx, ref: string, type: 'RETURN_RESTOCK' | 'SUPPLIER_REPLACEMENT', items: { proId: string; qtyBase: number; unitName?: string | null; unitNum?: number | null; lotNo?: string | null; expDate?: string | Date | null }[]) {
  if (!items.length) return Promise.resolve();
  return enqueue(tx, 'bridge.stock_movement', {
    ref, type, at: new Date().toISOString(),
    items: items.map((x) => ({ proId: x.proId, unit: x.unitName || '', qty: Number(x.qtyBase) / (x.unitNum || 1), lot: x.lotNo || null, exp: x.expDate ? new Date(x.expDate).toISOString().slice(0, 10) : null })),
  });
}

// ล็อตที่ขายในบิล (bridge ช่อง F) — ไม่ตั้ง peer / ดึงไม่ได้ = ไม่มีข้อมูล
export async function soldLots(config: ServiceConfig, billId: string | null): Promise<{ proId: string; lot: string }[]> {
  const base = config.peers.bridge;
  if (!base || !billId) return [];
  try {
    const res = await fetch(`${base}/api/bridge/internal/sold-lots?bill=${encodeURIComponent(billId)}`, { headers: { 'x-internal-key': config.internalKey }, signal: AbortSignal.timeout(5000) });
    return res.ok ? ((await res.json()) as any[]) : [];
  } catch {
    return [];
  }
}
