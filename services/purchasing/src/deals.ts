// ดีล: อ่าน/ตรวจข้อมูล + ใช้ดีลกับบรรทัด PO (ระบบคิดราคาเอง ไม่เชื่อค่าจากหน้าบ้าน)
import { randomUUID } from 'crypto';
import { Tx } from './common/prisma.service';
import { date, n, need, num, str } from './common/http';
import { DealDef, dealInfo } from './deal-calc';

export const dealInclude = { frees: { orderBy: { seq: 'asc' as const } }, discounts: { orderBy: { seq: 'asc' as const } } };

export function toDef(d: any): DealDef {
  return {
    id: d.id,
    name: d.name,
    unitName: d.unitName,
    unitNum: d.unitNum,
    minQty: n(d.minQty),
    listPrice: d.listPrice === null ? null : n(d.listPrice),
    cashDiscPct: n(d.cashDiscPct),
    frees: (d.frees || []).map((f: any) => ({ proId: f.proId, qty: n(f.qty), unitName: f.unitName, unitNum: f.unitNum })),
    discounts: (d.discounts || []).map((x: any) => n(x.pct)),
    validFrom: d.validFrom ? new Date(d.validFrom).toISOString().slice(0, 10) : null,
    validTo: d.validTo ? new Date(d.validTo).toISOString().slice(0, 10) : null,
    active: d.active,
  };
}

// ตรวจฟอร์มดีล (ใช้ทั้งร้านและผู้แทน)
export function parseDeal(b: any) {
  const name = str(b.name, 'ชื่อดีล', 120);
  const frees = (Array.isArray(b.frees) ? b.frees : []).map((f: any, i: number) => ({
    seq: i + 1,
    proId: str(f.proId, `ของแถม ${i + 1} สินค้า`, 100),
    qty: num(f.qty, `ของแถม ${i + 1} จำนวน`, { min: 0 }),
    unitName: str(f.unitName, `ของแถม ${i + 1} หน่วย`, 100),
    unitNum: Math.max(1, Math.floor(num(f.unitNum ?? 1, `ของแถม ${i + 1} ตัวคูณ`, { min: 1 }))),
  }));
  const discounts = (Array.isArray(b.discounts) ? b.discounts : [])
    .map((p: any, i: number) => ({ seq: i + 1, pct: num(p, `ส่วนลดช่อง ${i + 1}`, { min: 0 }) }))
    .filter((d: any) => d.pct > 0);
  need(discounts.every((d: any) => d.pct < 100), 'ส่วนลดแต่ละช่องต้องน้อยกว่า 100%');
  const cashDiscPct = b.cashDiscPct === undefined || b.cashDiscPct === null || b.cashDiscPct === '' ? 0 : num(b.cashDiscPct, 'ส่วนลดเงินสด', { min: 0 });
  need(cashDiscPct < 100, 'ส่วนลดเงินสดต้องน้อยกว่า 100%');
  const validFrom = b.validFrom ? date(b.validFrom, 'วันเริ่ม') : null;
  const validTo = b.validTo ? date(b.validTo, 'วันสิ้นสุด') : null;
  need(!validFrom || !validTo || validFrom <= validTo, 'วันเริ่มต้องไม่หลังวันสิ้นสุด');
  return {
    deal: {
      name,
      unitName: str(b.unitName, 'หน่วยของดีล', 100),
      unitNum: Math.max(1, Math.floor(num(b.unitNum ?? 1, 'ตัวคูณหน่วย', { min: 1 }))),
      minQty: num(b.minQty, 'ซื้อครบ', { min: 0.001 }),
      listPrice: b.listPrice === undefined || b.listPrice === null || b.listPrice === '' ? null : num(b.listPrice, 'ราคาตั้ง', { min: 0 }),
      cashDiscPct,
      freeGoodsMode: b.freeGoodsMode === 'merge_cost' ? 'merge_cost' : 'separate',
      validFrom,
      validTo,
    },
    frees,
    discounts,
  };
}

// ใช้ดีลกับบรรทัดที่ parse แล้ว: บรรทัดที่มี dealSel → คิดราคาสุทธิ/ของแถม; ของแถมสินค้าอื่น → บรรทัดราคา 0 ผูกบรรทัดหลัก
export async function applyDeals(tx: Tx, lines: any[]): Promise<any[]> {
  const ids = Array.from(new Set(lines.map((l) => l.proId)));
  const rows = await (tx as any).deal.findMany({ where: { proId: { in: ids } }, include: dealInclude });
  const byPro: Record<string, DealDef[]> = {};
  for (const d of rows) (byPro[d.proId] = byPro[d.proId] || []).push(toDef(d));
  const out: any[] = [];
  for (const l of lines.filter((x) => !x.freeOfLineId)) {
    const id = randomUUID();
    const sel = l.dealSel || null;
    const r = sel ? dealInfo(l.proId, byPro[l.proId] || [], n(l.qtyBase), n(l.basePrice), sel) : null;
    const line = { ...l, id, dealSel: sel, dealId: null as string | null, dealSnapshot: undefined as any };
    if (r) {
      line.netPrice = r.netUnit;
      line.freeBase = r.freeBase;
      line.dealId = r.hit?.id || null;
      line.dealSnapshot = r.hit ? { ...r.hit, discPct: r.discPct, times: r.times, listBase: r.listBase } : undefined;
    }
    out.push(line);
    for (const f of r?.freeItems || []) {
      out.push({
        id: randomUUID(), proId: f.proId, unitName: f.unitName, unitNum: f.unitNum, qtyBase: f.qtyBase, freeBase: 0,
        basePrice: 0, netPrice: 0, dealSel: null, dealId: null, freeOfLineId: id, eta: l.eta, note: `ของแถมจากดีล ${r!.hit!.name}`,
      });
    }
  }
  return out.map((l, i) => ({ ...l, lineNo: i + 1 }));
}
