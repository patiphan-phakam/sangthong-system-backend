// รับคืนสินค้าบางรายการ: คิดยอดคืนเงิน / VAT / แต้ม จากบิลเดิม (ไม่หาราคาใหม่)
// - ราคาต่อหน่วย = ราคาในบิลหลังลดรายแถว
// - ส่วนลดท้ายบิล + ส่วนลดจากแต้ม แบ่งตามสัดส่วนยอดรายการที่คืน
// - คืนครบทุกรายการแล้ว (ใบสุดท้าย) = ใช้ "ยอดบิล − ยอดที่คืนไปแล้ว" กันเศษสตางค์เพี้ยน
import { computeTotals, r2, VatMode } from './rules';

export interface RetSale {
  vatMode: VatMode;
  itemsTotal: number;
  billDiscount: number;
  pointsDiscount: number;
  promoDiscount?: number; // ส่วนลดจากโปร (แบ่งคืนตามสัดส่วนเหมือนส่วนลดท้ายบิล)
  beforeVat: number;
  vatAmount: number;
  exemptAmount: number;
  total: number;
  pointsEarned: number;
  pointsRedeemed: number;
  lines: { id: string; qty: number; qtyBase: number; unitPrice: number; discountPerUnit: number; lineTotal: number; vatRate: number }[];
}

export interface Prior {
  lines: Record<string, { qty: number; qtyBase: number; lineTotal: number }>; // คืนไปแล้วต่อบรรทัด
  itemsTotal: number;
  discount: number;
  beforeVat: number;
  vatAmount: number;
  exemptAmount: number;
  total: number;
  pointsReversed: number;
  pointsRestored: number;
}

export const emptyPrior = (): Prior => ({ lines: {}, itemsTotal: 0, discount: 0, beforeVat: 0, vatAmount: 0, exemptAmount: 0, total: 0, pointsReversed: 0, pointsRestored: 0 });

export function sumPrior(rets: any[]): Prior {
  const p = emptyPrior();
  for (const r of rets) {
    for (const k of ['itemsTotal', 'discount', 'beforeVat', 'vatAmount', 'exemptAmount', 'total', 'pointsReversed', 'pointsRestored'] as const) p[k] = r2(p[k] + Number(r[k] || 0));
    for (const l of r.lines || []) {
      const x = (p.lines[l.saleLineId] ||= { qty: 0, qtyBase: 0, lineTotal: 0 });
      x.qty = Math.round((x.qty + Number(l.qty)) * 1000) / 1000;
      x.qtyBase = Math.round((x.qtyBase + Number(l.qtyBase)) * 1000) / 1000;
      x.lineTotal = r2(x.lineTotal + Number(l.lineTotal));
    }
  }
  return p;
}

const q3 = (v: number) => Math.round(v * 1000) / 1000;

export function returnTotals(sale: RetSale, req: { saleLineId: string; qty: number }[], prior: Prior) {
  if (!Array.isArray(req) || !req.length) return { error: 'ต้องเลือกรายการที่คืนอย่างน้อย 1 รายการ' };
  const seen = new Set<string>();
  const lines: { saleLineId: string; qty: number; qtyBase: number; netPrice: number; lineTotal: number; vatRate: number }[] = [];
  for (const r of req) {
    const sl = sale.lines.find((x) => x.id === r.saleLineId);
    if (!sl) return { error: 'ไม่พบรายการในบิล' };
    if (seen.has(sl.id)) return { error: 'เลือกรายการซ้ำ' };
    seen.add(sl.id);
    const qty = q3(Number(r.qty));
    const done = prior.lines[sl.id] || { qty: 0, qtyBase: 0, lineTotal: 0 };
    const left = q3(sl.qty - done.qty);
    if (!(qty > 0)) return { error: 'จำนวนที่คืนต้องมากกว่า 0' };
    if (qty > left + 0.0005) return { error: left > 0 ? `คืนได้ไม่เกิน ${left}` : 'รายการนี้คืนครบแล้ว' };
    const net = r2(sl.unitPrice - sl.discountPerUnit);
    const last = Math.abs(qty - left) < 0.0005; // คืนส่วนที่เหลือทั้งหมดของบรรทัด
    lines.push({
      saleLineId: sl.id,
      qty,
      qtyBase: last ? q3(sl.qtyBase - done.qtyBase) : q3((sl.qtyBase / sl.qty) * qty),
      netPrice: net,
      lineTotal: last ? r2(sl.lineTotal - done.lineTotal) : r2(qty * net),
      vatRate: sl.vatRate,
    });
  }
  // ใบนี้ทำให้คืนครบทุกบรรทัดของบิลหรือไม่
  const full = sale.lines.every((sl) => {
    const done = prior.lines[sl.id]?.qty || 0;
    const now = lines.find((x) => x.saleLineId === sl.id)?.qty || 0;
    return Math.abs(sl.qty - done - now) < 0.0005;
  });
  const items = r2(lines.reduce((s, l) => s + l.lineTotal, 0));
  const D = r2(sale.billDiscount + sale.pointsDiscount + (sale.promoDiscount || 0));
  const share = sale.itemsTotal > 0 ? items / sale.itemsTotal : 0;
  const discount = full ? r2(D - prior.discount) : Math.min(r2(D * share), r2(D - prior.discount));
  let t = computeTotals(lines.map((l) => ({ qty: 1, unitPrice: l.lineTotal, discountPerUnit: 0, vatRate: l.vatRate })), sale.vatMode, discount);
  let out = { beforeVat: t.beforeVat, vatAmount: t.vatAmount, exemptAmount: t.exemptAmount, total: t.total };
  if (full)
    out = {
      beforeVat: r2(sale.beforeVat - prior.beforeVat),
      vatAmount: r2(sale.vatAmount - prior.vatAmount),
      exemptAmount: r2(sale.exemptAmount - prior.exemptAmount),
      total: r2(sale.total - prior.total),
    };
  else out.total = Math.min(out.total, r2(sale.total - prior.total));
  const pts = (all: number, before: number) => (full ? r2(all - before) : Math.min(r2(all * share), r2(all - before)));
  return {
    lines,
    full,
    itemsTotal: items,
    discount,
    ...out,
    pointsReversed: pts(sale.pointsEarned, prior.pointsReversed),
    pointsRestored: pts(sale.pointsRedeemed, prior.pointsRestored),
  };
}

// คืนแต้มที่ใช้ไปตามก้อนเดิม (uses ของ ledger redeem) หักส่วนที่คืนไปแล้วในใบก่อน ๆ
export function restoreUses(uses: { lotId: string; points: number }[], restoredBefore: { lotId: string; points: number }[], points: number) {
  const left = new Map<string, number>();
  for (const u of uses || []) left.set(u.lotId, r2((left.get(u.lotId) || 0) + Number(u.points)));
  for (const u of restoredBefore || []) left.set(u.lotId, r2((left.get(u.lotId) || 0) - Number(u.points)));
  const out: { lotId: string; points: number }[] = [];
  let need = r2(points);
  // คืนเข้าก้อนท้ายสุดก่อน (ก้อนหมดอายุช้ากว่า — ตอนใช้ตัดก้อนใกล้หมดอายุก่อน)
  for (const [lotId, avail] of Array.from(left.entries()).reverse()) {
    if (need <= 0) break;
    const take = r2(Math.min(avail, need));
    if (take > 0) {
      out.push({ lotId, points: take });
      need = r2(need - take);
    }
  }
  return { uses: out, unplaced: need };
}
