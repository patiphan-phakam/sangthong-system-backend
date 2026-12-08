// คำนวณดีล (spec po-receiving 3.8, SRC-0058/0063/0064, VAL-0008) — ตรงกับ prototype po-store.js dealInfo
// จำนวนทั้งหมดเป็นหน่วยย่อยที่สุด

export interface DealDef {
  id?: string;
  name: string;
  unitName: string;
  unitNum: number; // ตัวคูณของหน่วยดีล
  minQty: number; // ซื้อครบ (หน่วยดีล)
  listPrice: number | null; // ราคาตั้งต่อหน่วยดีล — ไม่ใส่ = ใช้ราคาที่ส่งมา (ต้นทุนซื้อล่าสุด)
  cashDiscPct: number; // ได้เมื่อจ่ายสด ลดทั้งใบ PO (ไม่รวมในราคาบรรทัด)
  frees: { proId: string; qty: number; unitName: string; unitNum: number }[];
  discounts: number[]; // % ลดต่อกันตามลำดับ
  validFrom?: string | null; // YYYY-MM-DD
  validTo?: string | null;
  active?: boolean;
}

export interface DealResult {
  sel: string; // auto | none | ชื่อดีล
  hit: DealDef | null; // ดีลที่จำนวนถึง
  next: DealDef | null; // ดีลถัดไปที่ยังไม่ถึง
  times: number; // ครบขั้นต่ำกี่ครั้ง (ของแถมคูณตามนี้)
  freeBase: number; // แถมสินค้าเดิม (หน่วยย่อย)
  freeItems: { proId: string; qtyBase: number; qty: number; unitName: string; unitNum: number }[]; // แถมสินค้าอื่น
  discPct: number; // ส่วนลดรวมต่อบรรทัด (%)
  cashPct: number;
  listBase: number; // ราคาก่อนลด ต่อหน่วยย่อย
  netUnit: number; // ราคาหลังลด ต่อหน่วยย่อย
  effCost: number; // ต้นทุนจริงต่อหน่วยย่อย = ยอดจ่าย ÷ (จำนวน + แถมสินค้าเดิม)
  needMore: number; // สั่งเพิ่มอีกกี่หน่วย (หน่วยของดีลถัดไป) จะได้ดีลถัดไป
}

const round4 = (v: number) => Math.round(v * 10000) / 10000;

export function dealActive(d: DealDef, today: string): boolean {
  if (d.active === false) return false;
  return (!d.validFrom || d.validFrom <= today) && (!d.validTo || d.validTo >= today);
}

// deals = ดีลของสินค้านี้ทั้งหมด (กรองช่วงวันที่ข้างใน); price = ราคาต่อหน่วยย่อยเมื่อดีลไม่มีราคาตั้ง
export function dealInfo(proId: string, deals: DealDef[], qtyBase: number, price: number, sel = 'auto', today = new Date().toISOString().slice(0, 10)): DealResult | null {
  const tiers = deals.filter((d) => dealActive(d, today)).sort((a, b) => a.minQty * a.unitNum - b.minQty * b.unitNum);
  if (!tiers.length) return null;
  const none: DealResult = { sel: 'none', hit: null, next: null, times: 0, freeBase: 0, freeItems: [], discPct: 0, cashPct: 0, listBase: price, netUnit: price, effCost: price, needMore: 0 };
  if (sel === 'none') return none;

  let hit: DealDef | null = null;
  let next: DealDef | null = null;
  const chosen = sel === 'auto' ? null : tiers.find((t) => t.name === sel) || null;
  if (chosen) {
    if (qtyBase >= chosen.minQty * chosen.unitNum) hit = chosen;
    else next = chosen;
  } else {
    for (const t of tiers) {
      if (qtyBase >= t.minQty * t.unitNum) hit = t;
      else if (!next) next = t;
    }
  }
  const times = hit ? Math.floor(qtyBase / (hit.minQty * hit.unitNum)) : 0;
  const allFree = hit
    ? hit.frees.filter((f) => f.qty > 0).map((f) => ({ proId: f.proId, qty: f.qty * times, qtyBase: f.qty * times * f.unitNum, unitName: f.unitName, unitNum: f.unitNum }))
    : [];
  const freeBase = allFree.filter((f) => f.proId === proId).reduce((s, f) => s + f.qtyBase, 0);
  const listBase = hit && hit.listPrice ? hit.listPrice / hit.unitNum : price;
  const gross = qtyBase * listBase;
  let net = gross;
  if (hit) for (const d of hit.discounts) net *= 1 - (Number(d) || 0) / 100;
  return {
    sel: chosen ? sel : 'auto',
    hit,
    next,
    times,
    freeBase,
    freeItems: allFree.filter((f) => f.proId !== proId),
    discPct: gross > 0 ? round4((1 - net / gross) * 100) : 0,
    cashPct: hit ? Number(hit.cashDiscPct) || 0 : 0,
    listBase: round4(listBase),
    netUnit: round4(qtyBase > 0 ? net / qtyBase : listBase),
    effCost: round4(qtyBase + freeBase > 0 ? net / (qtyBase + freeBase) : 0),
    needMore: next ? Math.ceil((next.minQty * next.unitNum - qtyBase) / next.unitNum) : 0,
  };
}
