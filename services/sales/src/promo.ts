// โปรของแถมอัตโนมัติในบิล (spec sales-promo 4 + 4B) — โปรตั้ง/อนุมัติที่ purchasing (`internal/promotions/active`)
// กฎหลัก:
//  - นับเฉพาะบรรทัดขายปกติ (ของแถมไม่นับเข้าโปรอื่น) ของสินค้าในขอบเขต (pro_id / ทั้งร้าน)
//  - นับจำนวน = รวมหน่วยเล็กสุดทุกหน่วยในบิล เทียบเกณฑ์ minValue × unitNum (ตั้ง "1 กล่อง" = 50 แผง → ซื้อแผงครบ 50 ก็ได้)
//  - นับยอดเงิน = ยอดหลังส่วนลดรายแถว (ก่อนส่วนลดท้ายบิล/แต้ม)
//  - ครบกี่รอบ = ปัดลง; ไม่แถมซ้ำ = สูงสุด 1 รอบ; เพดาน (ชุด) ต่อบิล / ต่อลูกค้าตลอดโปร / รวมทั้งโปร
//  - หลายโปรใช้สินค้าซ้อนกัน = ให้คนเปิดบิลเลือก (ค่าเริ่มเลือกโปรแรกตามเลขโปร)

export interface PromoDef {
  id: string;
  no: string;
  name: string;
  version?: number;
  scope: string[] | 'all';
  countBy: 'qty' | 'amount';
  minValue: number;
  unitName?: string | null;
  unitNum: number;
  repeat: boolean;
  rewardType: 'free' | 'discount';
  discountAmt: number | null;
  freeItems: { proId: string; qty: number; unitName: string; unitNum: number; altProId?: string | null }[];
  capType: 'none' | 'bill' | 'customer' | 'total';
  capValue: number | null;
  budgetSets?: number | null; // ของแถมที่บริษัทให้มา (ชุด) — หมด = โปรไม่ให้ของแถมอีก (null = ร้านออกเอง ไม่จำกัด)
}

export interface BuyLine {
  stockProId: string;
  qtyBase: number;
  net: number; // ยอดหลังส่วนลดรายแถว
}

export interface PromoUsage {
  total: Record<string, number>; // ชุดที่ให้ไปแล้วทั้งโปร (บิลชำระแล้ว)
  customer: Record<string, number>; // ชุดที่ลูกค้านี้ได้ไปแล้ว
}

export interface PromoResult {
  id: string;
  no: string;
  name: string;
  progress: number; // ยอดที่นับได้ (หน่วยเล็กสุด หรือ บาท)
  threshold: number;
  rawSets: number; // ครบกี่รอบก่อนเพดาน
  sets: number; // หลังเพดาน
  reason: string | null; // ทำไมไม่ได้ / ได้ไม่ครบ
  products: string[]; // pro_id ในบิลที่นับเข้าโปรนี้
}

const inScope = (p: PromoDef, proId: string) => p.scope === 'all' || p.scope.includes(proId);

export function evalPromo(p: PromoDef, lines: BuyLine[], usage: PromoUsage, customerId: string | null): PromoResult {
  const hit = lines.filter((l) => inScope(p, l.stockProId));
  const progress = p.countBy === 'amount' ? Math.round(hit.reduce((s, l) => s + l.net, 0) * 100) / 100 : Math.round(hit.reduce((s, l) => s + l.qtyBase, 0) * 1000) / 1000;
  const threshold = p.countBy === 'amount' ? p.minValue : p.minValue * Math.max(1, p.unitNum || 1);
  let rawSets = threshold > 0 ? Math.floor(progress / threshold + 1e-9) : 0;
  if (!p.repeat) rawSets = Math.min(rawSets, 1);
  let sets = rawSets;
  let reason: string | null = rawSets > 0 ? null : 'ยังไม่ครบเงื่อนไข';
  const cap = p.capValue ?? 0;
  if (rawSets > 0 && p.capType === 'bill') sets = Math.min(sets, cap);
  if (rawSets > 0 && p.capType === 'customer') {
    if (!customerId) [sets, reason] = [0, 'โปรนี้จำกัดต่อร้าน — เลือกลูกค้าก่อน'];
    else sets = Math.min(sets, Math.max(0, cap - (usage.customer[p.id] || 0)));
  }
  if (rawSets > 0 && p.capType === 'total') sets = Math.min(sets, Math.max(0, cap - (usage.total[p.id] || 0)));
  if (rawSets > 0 && p.budgetSets !== undefined && p.budgetSets !== null) {
    const left = Math.max(0, p.budgetSets - (usage.total[p.id] || 0));
    if (left < sets) [sets, reason] = [left, left === 0 ? 'ของแถมจากบริษัทหมดแล้ว — จบโปร' : `ของแถมจากบริษัทเหลือ ${left} ชุด`];
  }
  if (rawSets > 0 && sets < rawSets && !reason) reason = sets === 0 ? 'ของแถมโปรนี้ครบจำนวนแล้ว' : `ได้ ${sets} จาก ${rawSets} ชุด (ถึงเพดาน)`;
  return { id: p.id, no: p.no, name: p.name, progress, threshold, rawSets, sets, reason, products: Array.from(new Set(hit.map((l) => l.stockProId))) };
}

// เลือกโปรที่ใช้: chosen = ที่คนเปิดบิลเลือก (undefined = ให้ระบบเลือก) — โปรที่ใช้สินค้าซ้อนกันใช้ได้ทีละโปร
export function choosePromos(results: PromoResult[], chosen?: string[] | null) {
  const ok = results.filter((r) => r.sets > 0);
  const overlaps = (a: PromoResult, b: PromoResult) => a.products.some((x) => b.products.includes(x));
  const applied: PromoResult[] = [];
  // ตามลำดับที่คนเลือก (ตัวแรกได้ก่อน)
  const order = chosen ? (chosen.map((id) => ok.find((r) => r.id === id)).filter(Boolean) as PromoResult[]) : ok;
  for (const r of order) if (!applied.some((a) => overlaps(a, r))) applied.push(r);
  const conflict = ok.filter((r) => ok.some((o) => o !== r && overlaps(o, r)));
  return { applied, conflictIds: conflict.map((r) => r.id) };
}

// หน่วยของแถมจากสินค้าใน master (หน่วยชื่อตรง → ตัวคูณตรง → หน่วยเล็กสุด × ตัวคูณ)
export function rewardUnit(units: { id: string; name: string; uomName?: string; factorToBase: number; isBase?: boolean; status?: string }[], unitName: string, unitNum: number, qty: number) {
  const norm = (s: unknown) => String(s ?? '').replace(/\s+/g, '').toLowerCase();
  const live = units.filter((u) => u.status !== 'inactive');
  const byName = live.find((u) => norm(u.name) === norm(unitName) || norm(u.uomName) === norm(unitName));
  if (byName) return { unitId: byName.id, qty, factor: byName.factorToBase };
  const byFactor = live.find((u) => Math.abs(u.factorToBase - unitNum) < 1e-9);
  if (byFactor) return { unitId: byFactor.id, qty, factor: byFactor.factorToBase };
  const base = live.find((u) => u.isBase) || [...live].sort((a, b) => a.factorToBase - b.factorToBase)[0];
  return base ? { unitId: base.id, qty: Math.round(qty * unitNum * 1000) / 1000, factor: base.factorToBase } : null;
}
