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

export function returnTotals(sale: RetSale, req: { saleLineId: string; qty: number }[], prior: Prior, promo?: PromoCtx) {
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
  // บิลไม่ถึงเกณฑ์โปรหลังคืน และลูกค้าไม่คืนของแถม → หักมูลค่าของแถมตามทุน (คืนครบทั้งบิล = ไม่หัก — ยอดคืน = ยอดบิล − ที่คืนไปแล้ว)
  const fd = !full && promo ? freeDeduct(promo, prior, lines) : { value: 0, detail: [] as FreeDeductRow[] };
  const tl = lines.map((l) => ({ qty: 1, unitPrice: l.lineTotal, discountPerUnit: 0, vatRate: l.vatRate }));
  let t = computeTotals(tl, sale.vatMode, r2(discount + fd.value));
  const deductApplied = r2(Math.max(0, t.billDiscount - discount));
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
    freeDeduct: deductApplied,
    freeDeductDetail: scaleDetail(fd.detail, fd.value, deductApplied),
    ...out,
    pointsReversed: pts(sale.pointsEarned, prior.pointsReversed),
    pointsRestored: pts(sale.pointsRedeemed, prior.pointsRestored),
  };
}

// ---------- หักมูลค่าของแถมตอนรับคืน (spec sales-promo 4B ขั้นที่ 3) ----------
export interface PromoRule { countBy: 'qty' | 'amount'; threshold: number; repeat: boolean; products: string[] }
export interface PromoCtx {
  promos: { promotionId: string; promoNo: string; sets: number; rule: PromoRule | null }[];
  lines: { id: string; lineType: string; promotionId: string | null; stockProId: string; qtyBase: number; lineTotal: number; costPerBase: number | null }[];
  priorDeduct: Record<string, number>; // หักไปแล้วต่อโปร (ใบคืนก่อนหน้าที่ยังไม่ยกเลิก)
}
export interface FreeDeductRow { promotionId: string; promoNo: string; keepSets: number; lostSets: number; owedBase: number; returnedBase: number; value: number; noCost?: boolean }

// ต่อโปร: เหลือของที่ซื้อ (ทั้งก่อนหน้า + ใบนี้) ได้กี่ชุด → ชุดที่เสีย × ของแถมต่อชุด − ของแถมที่คืนแล้ว = ของแถมที่ต้องชดใช้ × ทุน
// ยอดสะสมทั้งบิล − ที่หักไปแล้วในใบก่อน = หักใบนี้ (ไม่หักซ้ำ; ลูกค้าคืนของแถมทีหลังได้คืนตอนคืนครบทั้งบิล)
export function freeDeduct(ctx: PromoCtx, prior: Prior, now: { saleLineId: string; qtyBase: number; lineTotal: number }[]) {
  const back = (id: string) => {
    const p = prior.lines[id] || { qtyBase: 0, lineTotal: 0 };
    const x = now.find((l) => l.saleLineId === id);
    return { qtyBase: q3(p.qtyBase + (x?.qtyBase || 0)), lineTotal: r2(p.lineTotal + (x?.lineTotal || 0)) };
  };
  const detail: FreeDeductRow[] = [];
  let value = 0;
  for (const p of ctx.promos) {
    if (!p.rule || !(p.sets > 0) || !(p.rule.threshold > 0)) continue;
    const buy = ctx.lines.filter((l) => l.lineType === 'normal' && p.rule!.products.includes(l.stockProId));
    const left = buy.reduce((s, l) => s + (p.rule!.countBy === 'amount' ? l.lineTotal - back(l.id).lineTotal : l.qtyBase - back(l.id).qtyBase), 0);
    let raw = Math.floor(left / p.rule.threshold + 1e-9);
    if (!p.rule.repeat) raw = Math.min(raw, 1);
    const keep = Math.max(0, Math.min(p.sets, raw));
    const lost = p.sets - keep;
    if (!lost) continue;
    let owed = 0, returned = 0, v = 0, noCost = false;
    for (const f of ctx.lines.filter((l) => l.lineType === 'free_gift' && l.promotionId === p.promotionId)) {
      const o = q3((f.qtyBase / p.sets) * lost);
      const r = back(f.id).qtyBase;
      owed = q3(owed + o);
      returned = q3(returned + Math.min(r, f.qtyBase));
      const unpaid = Math.max(0, o - r);
      if (unpaid > 0 && f.costPerBase === null) noCost = true;
      v += unpaid * (f.costPerBase || 0);
    }
    const cum = r2(v);
    const due = r2(Math.max(0, cum - (ctx.priorDeduct[p.promotionId] || 0)));
    detail.push({ promotionId: p.promotionId, promoNo: p.promoNo, keepSets: keep, lostSets: lost, owedBase: owed, returnedBase: returned, value: due, ...(noCost ? { noCost } : {}) });
    value = r2(value + due);
  }
  return { value, detail: detail.filter((d) => d.value > 0 || d.noCost) };
}

// ยอดคืนไม่พอให้หักเต็ม → แบ่งยอดที่หักจริงตามสัดส่วน (ใบถัดไปหักส่วนที่เหลือต่อได้)
function scaleDetail(d: FreeDeductRow[], want: number, got: number) {
  if (!(got > 0)) return d.filter((x) => x.noCost).map((x) => ({ ...x, value: 0 }));
  if (got >= want) return d;
  let left = got;
  return d.map((x, i) => {
    const v = i === d.length - 1 ? left : r2((x.value * got) / want);
    left = r2(left - v);
    return { ...x, value: v };
  });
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
