import { ServiceConfig } from './config';

export interface PendingReturn {
  lineId: string; rtNo: string; receivedAt: string; shopName: string; proId: string; lotNo: string | null; expDate: string | null;
  qtyBase: number; unitName: string | null; unitNum: number; reason: string; status: string; srNo: string | null; photoIds: string[];
}

// ของคืนค้างของบริษัทผู้แทน เฉพาะสินค้าในแผนกตัวเอง (สินค้าที่ยังไม่ผูกแผนกในบริษัทนี้ เห็นทุกแผนก)
// null = ดึงไม่ได้ / ไม่ได้ตั้ง PEER returns
export async function repReturns(prisma: any, config: ServiceConfig, link: any): Promise<PendingReturn[] | null> {
  const base = config.peers.returns;
  if (!base) return null;
  const supplierId = link.rep.department.supplierId;
  let rows: PendingReturn[];
  try {
    const res = await fetch(`${base}/api/returns/internal/supplier-pending?supplierId=${supplierId}`, { headers: { 'x-internal-key': config.internalKey }, signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    rows = (await res.json()) as PendingReturn[];
  } catch {
    return null;
  }
  const settings = await prisma.productPurchaseSetting.findMany({ where: { proId: { in: rows.map((r) => r.proId) } }, select: { proId: true, departmentId: true } });
  return rows.filter((r) => {
    const d = settings.find((s: any) => s.proId === r.proId)?.departmentId;
    return !d || (link.deptIds || [link.rep.departmentId]).includes(d);
  });
}

// ยืนยันครั้งล่าสุดครอบคลุมรายการค้างทั้งหมดหรือไม่ (มีรายการใหม่ = ต้องยืนยันใหม่)
export async function ackCovers(prisma: any, repId: string, lineIds: string[]): Promise<boolean> {
  if (!lineIds.length) return true;
  const last = await prisma.auditLog.findFirst({ where: { entity: 'REP_RETURNS_ACK', entityRef: repId }, orderBy: { id: 'desc' } });
  const seen: string[] = (last?.detail as any)?.lineIds || [];
  return lineIds.every((x) => seen.includes(x));
}
