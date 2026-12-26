// แก้ประเภทการชำระ: ยอดสุทธิต่อช่องทางของบิล = ชำระตอนขาย + รับเพิ่ม/คืนจากการแก้ไขบิล + การแก้ประเภทการชำระที่ผ่านมา
import { r2 } from './rules';

export interface NetRow { method: string; name: string; kind: string; amount: number }

export function netByMethod(
  payments: { methodCode: string; methodName: string; kind: string; amount: any }[],
  settles: { method: string; name?: string; kind?: string; amount: any }[],
  fixes: { fromMethod: string; fromName: string; toMethod: string; toName: string; amount: any }[],
  kinds: Record<string, string> = {},
): NetRow[] {
  const m = new Map<string, NetRow>();
  const add = (method: string, name: string, kind: string | undefined, amount: number) => {
    const x = m.get(method) || { method, name, kind: kind || kinds[method] || 'other', amount: 0 };
    x.amount = r2(x.amount + amount);
    m.set(method, x);
  };
  for (const p of payments) add(p.methodCode, p.methodName, p.kind, Number(p.amount));
  for (const s of settles) add(s.method, s.name || s.method, s.kind, Number(s.amount));
  for (const f of fixes) {
    add(f.fromMethod, f.fromName, undefined, -Number(f.amount));
    add(f.toMethod, f.toName, undefined, Number(f.amount));
  }
  return [...m.values()].filter((x) => Math.abs(x.amount) > 0.005);
}

// ตรวจคำขอแก้ (ไม่แตะ DB) — คืนข้อความผิดพลาด หรือ null
export function checkFix(net: NetRow[], from: string, to: { code: string; kind: string; active: boolean; needsRef: boolean } | null, amount: number, ref: string | null): string | null {
  if (!from) return 'เลือกช่องทางเดิม';
  if (!to) return 'ไม่พบช่องทางใหม่';
  if (from === to.code) return 'ช่องทางใหม่ต้องต่างจากเดิม';
  if (!to.active) return `ช่องทาง ${to.code} ปิดใช้อยู่`;
  if (to.kind === 'credit') return 'เปลี่ยนเป็นลงบัญชี (ขายเชื่อ) ไม่ได้ — ยกเลิกบิลแล้วออกใหม่';
  const src = net.find((x) => x.method === from);
  if (!src || src.amount <= 0) return `บิลนี้ไม่มียอดชำระช่องทาง ${from}`;
  if (src.kind === 'credit') return 'แก้ยอดลงบัญชี (ขายเชื่อ) ไม่ได้ — ยกเลิกบิลแล้วออกใหม่';
  if (!(amount > 0)) return 'ยอดต้องมากกว่า 0';
  if (Math.round(amount * 100) !== amount * 100 && Math.abs(Math.round(amount * 100) - amount * 100) > 1e-6) return 'ยอดทศนิยมได้ 2 ตำแหน่ง';
  if (amount > src.amount + 0.005) return `ยอดเกินที่ชำระด้วย ${src.name} (${src.amount})`;
  if (to.needsRef && !ref) return `ช่องทาง ${to.code} ต้องมีเลขอ้างอิง`;
  return null;
}

// ติด paymentNet (ยอดสุทธิต่อช่องทางหลังแก้การชำระ) + paymentFixCount ให้บิลที่มีการแก้ — บิลที่ไม่เคยแก้ไม่เปลี่ยน (ใช้ payments เดิม)
export async function attachPaymentNet<T extends { id: string; payments?: any[] }>(db: any, sales: T[]): Promise<(T & { paymentNet?: NetRow[]; paymentFixCount?: number })[]> {
  const ids = sales.map((s) => s.id);
  if (!ids.length) return sales;
  const fixes: any[] = await db.salePaymentFix.findMany({ where: { saleId: { in: ids } }, orderBy: { at: 'asc' } });
  if (!fixes.length) return sales;
  const fixed = [...new Set(fixes.map((f) => f.saleId))];
  const [revs, pays, methods] = await Promise.all([
    db.saleRevision.findMany({ where: { saleId: { in: fixed } }, select: { saleId: true, settle: true } }),
    db.salePayment.findMany({ where: { saleId: { in: fixed } } }),
    db.paymentMethod.findMany({ select: { code: true, kind: true } }),
  ]);
  const kinds = Object.fromEntries(methods.map((m: any) => [m.code, m.kind]));
  return sales.map((s) => {
    const fx = fixes.filter((f) => f.saleId === s.id);
    if (!fx.length) return s;
    const net = netByMethod(
      pays.filter((p: any) => p.saleId === s.id),
      revs.filter((r: any) => r.saleId === s.id).flatMap((r: any) => (r.settle as any[]) || []),
      fx,
      kinds,
    );
    return { ...s, paymentNet: net, paymentFixCount: fx.length };
  });
}
