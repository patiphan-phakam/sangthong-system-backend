// ของแถมจากบริษัท: งบ (ชุด) และมูลค่าที่เบิกคืน (spec sales-promo ข้อ 5) — pure, ทดสอบใน claims.spec.ts
const r2 = (x: number) => Math.round(x * 100) / 100;
const q3 = (x: number) => Math.round(x * 1000) / 1000;

export interface Funder { supplierId: string; kind: 'goods' | 'money'; qty: number | null; money: number | null }

// งบของแถมที่บริษัทให้มา (ชุด): ทุกบริษัทใส่จำนวน → รวม; บางรายไม่ใส่ / ไม่มีผู้ออกงบ = ไม่จำกัด (null)
export function budgetSets(funders: Funder[] | null | undefined): number | null {
  const f = funders || [];
  if (!f.length || f.some((x) => x.qty === null || x.qty === undefined)) return null;
  return Math.floor(f.reduce((t, x) => t + Number(x.qty || 0), 0));
}

export interface GiftRow { promotionId: string | null; sets: number | null; qtyBase: number; returnedBase: number; costPerBase: number | null }

// มูลค่าเบิกคืนของบรรทัดของแถม 1 บรรทัด (หักที่ลูกค้าคืนแล้ว):
//  - บริษัทให้เป็นของ → ขอคืนเป็นของ มูลค่า = จำนวน × ทุน ณ ตอนแจก
//  - บริษัทให้เป็นเงิน → ขอคืนเป็นเงิน มูลค่าต่อชุด = เงิน ÷ จำนวนชุด (แบ่งเท่ากันตามรายการของแถมในชุด)
export function giftValue(row: GiftRow, promo: { funders: Funder[]; freeItems: any[]; claimable: boolean } | null, supplierId?: string) {
  const netBase = q3(Math.max(0, row.qtyBase - (row.returnedBase || 0)));
  const f = promo ? (supplierId ? promo.funders.find((x) => x.supplierId === supplierId) : promo.funders[0]) : undefined;
  if (!promo || !f) return { kind: null as null | 'goods' | 'money', netBase, value: 0, supplierId: null as string | null, claimable: false };
  let value = r2(netBase * (row.costPerBase || 0));
  if (f.kind === 'money' && f.qty && f.money !== null) {
    const perSet = Number(f.money) / Number(f.qty);
    const sets = (row.sets || 0) * (row.qtyBase > 0 ? netBase / row.qtyBase : 0);
    value = r2((sets * perSet) / Math.max(1, (promo.freeItems || []).length));
  }
  return { kind: f.kind, netBase, value, supplierId: f.supplierId, claimable: !!promo.claimable };
}

// สถานะใบเบิก: ของต่อสินค้า (ขอ vs รับ) + เงิน (ขอ vs รับ)
export function claimProgress(lines: { proId: string; kind: string; qtyBase: number; value: number }[], receipts: { kind: string; amount: number | null; lines: { proId: string; qtyBase: number }[] }[]) {
  const goods = new Map<string, { proId: string; claimed: number; received: number; value: number }>();
  let money = 0;
  for (const l of lines) {
    if (l.kind === 'money') { money = r2(money + l.value); continue; }
    const g = goods.get(l.proId) || { proId: l.proId, claimed: 0, received: 0, value: 0 };
    g.claimed = q3(g.claimed + l.qtyBase);
    g.value = r2(g.value + l.value);
    goods.set(l.proId, g);
  }
  let moneyReceived = 0;
  for (const r of receipts) {
    if (r.kind === 'money') moneyReceived = r2(moneyReceived + Number(r.amount || 0));
    else for (const x of r.lines || []) { const g = goods.get(x.proId); if (g) g.received = q3(g.received + Number(x.qtyBase)); }
  }
  const items = Array.from(goods.values()).map((g) => ({ ...g, outstanding: q3(Math.max(0, g.claimed - g.received)) }));
  const anyIn = receipts.length > 0;
  const done = items.every((g) => g.outstanding <= 0) && moneyReceived >= money - 0.005;
  return { goods: items, money, moneyReceived, moneyOutstanding: r2(Math.max(0, money - moneyReceived)), status: done ? 'done' : anyIn ? 'partial' : 'sent' };
}
