// ค่าเชียร์ (คอมมิชชั่นคนขาย) — กฎที่ไม่แตะฐานข้อมูล (unit test: commission.spec.ts)
// VAL-0021 R20-P8: ตั้งต่อสินค้า × หน่วย × ช่วงวัน · จ่ายรายเดือน · รับคืน = หักคืน
// VAL-0022 R21-P1: ค่าเชียร์ผู้แทนแบ่ง คนขาย/ร้าน ตาม % · รายงานรวมกับค่าเชียร์ร้าน แยกคอลัมน์
// VAL-0017 R15-M3: ผู้ได้ = คนเปิดบิลหน้าร้าน (sale.seller)
import { r2 } from './rules';

export interface RateRow {
  id: string;
  productId: string;
  unitName: string;
  factor: number;
  amount: number;
  kind: 'shop' | 'rep';
  supplierId: string | null;
  sellerPct: number;
  startDate: string; // YYYY-MM-DD
  endDate: string | null; // รวมวันสุดท้าย
}

export interface Share {
  rateId: string;
  kind: 'shop' | 'rep';
  supplierId: string | null;
  unitName: string;
  factor: number;
  qtyInRateUnit: number;
  total: number; // ค่าเชียร์ทั้งก้อน
  seller: number; // ส่วนคนขาย
  shop: number; // ส่วนร้าน (rep เท่านั้น — ร้านเก็บส่วนที่เหลือ)
}

const ymd = /^\d{4}-\d{2}-\d{2}$/;
export const effectiveOn = (r: Pick<RateRow, 'startDate' | 'endDate'>, day: string) => r.startDate <= day && (!r.endDate || day <= r.endDate);

// กลุ่มอัตรา = ชนิด + บริษัท (ร้าน 1 กลุ่ม, ผู้แทนแต่ละบริษัทอีกกลุ่ม) — ได้ทุกกลุ่มพร้อมกัน
const groupKey = (r: Pick<RateRow, 'kind' | 'supplierId'>) => (r.kind === 'shop' ? 'shop' : `rep:${r.supplierId}`);

// อัตราที่ใช้กับบรรทัด: ต่อกลุ่ม ใช้อัตราที่หน่วยตรง (ตัวคูณเท่ากัน) ก่อน · ไม่มี = อัตราหน่วยที่เล็กสุด คิดตามสัดส่วนหน่วยฐาน
export function pickRates(rates: RateRow[], productId: string, factor: number, day: string): RateRow[] {
  const groups = new Map<string, RateRow[]>();
  for (const r of rates) {
    if (r.productId !== productId || !effectiveOn(r, day)) continue;
    const k = groupKey(r);
    groups.set(k, [...(groups.get(k) || []), r]);
  }
  const out: RateRow[] = [];
  for (const list of groups.values()) {
    const exact = list.find((r) => Math.abs(r.factor - factor) < 1e-9);
    out.push(exact || [...list].sort((a, b) => a.factor - b.factor || a.startDate.localeCompare(b.startDate))[0]);
  }
  return out.sort((a, b) => groupKey(a).localeCompare(groupKey(b)));
}

// ค่าเชียร์ของจำนวน (หน่วยฐาน) — sign −1 = หักคืนจากใบรับคืน
export function shareOf(r: RateRow, qtyBase: number, sign: 1 | -1 = 1): Share {
  const qty = qtyBase / r.factor;
  const total = r2(sign * qty * r.amount);
  const seller = r.kind === 'shop' ? total : r2((total * r.sellerPct) / 100);
  return { rateId: r.id, kind: r.kind, supplierId: r.supplierId, unitName: r.unitName, factor: r.factor, qtyInRateUnit: Math.round(sign * qty * 1000) / 1000, total, seller, shop: r2(total - seller) };
}

export function lineShares(rates: RateRow[], line: { productId: string; factor: number; qtyBase: number; day: string }, sign: 1 | -1 = 1): Share[] {
  return pickRates(rates, line.productId, line.factor, line.day).map((r) => shareOf(r, line.qtyBase, sign));
}

// ยอดรวมต่อคน: ร้าน (คนขายได้เต็ม) · ผู้แทน ส่วนคนขาย / ส่วนร้าน · หักคืน (ส่วนคนขาย) · สุทธิที่คนขายได้
export interface Totals { shop: number; repSeller: number; repShop: number; returnSeller: number; net: number }
export const emptyTotals = (): Totals => ({ shop: 0, repSeller: 0, repShop: 0, returnSeller: 0, net: 0 });
export function addShares(t: Totals, shares: Share[], isReturn: boolean) {
  for (const s of shares) {
    if (isReturn) t.returnSeller = r2(t.returnSeller + s.seller);
    else if (s.kind === 'shop') t.shop = r2(t.shop + s.seller);
    else t.repSeller = r2(t.repSeller + s.seller);
    if (s.kind === 'rep') t.repShop = r2(t.repShop + s.shop);
    t.net = r2(t.net + s.seller);
  }
  return t;
}

// ตรวจข้อมูลอัตราที่ส่งมา (ยังไม่ตรวจชนกับอัตราเดิม — ดู overlaps)
export function checkRate(b: any): string | null {
  const amount = Number(b?.amount), factor = Number(b?.factor), pct = b?.sellerPct === undefined || b?.sellerPct === null ? 100 : Number(b.sellerPct);
  if (!b?.productId) return 'เลือกสินค้า';
  if (!String(b?.unitName || '').trim()) return 'เลือกหน่วย';
  if (!(factor > 0)) return 'ตัวคูณหน่วยต้องมากกว่า 0';
  if (!(amount > 0) || amount > 100000) return 'ค่าเชียร์ต้องมากกว่า 0 และไม่เกิน 100,000 บาท';
  if (Math.round(amount * 100) !== amount * 100) return 'ค่าเชียร์ทศนิยมได้ 2 ตำแหน่ง';
  if (!['shop', 'rep'].includes(b?.kind ?? 'shop')) return 'ชนิดต้องเป็น ร้าน หรือ ผู้แทน';
  if ((b?.kind ?? 'shop') === 'rep' && !b?.supplierId) return 'ค่าเชียร์ผู้แทนต้องเลือกบริษัท';
  if (!(pct >= 0 && pct <= 100)) return 'ส่วนคนขายต้องอยู่ระหว่าง 0–100%';
  if (!ymd.test(String(b?.startDate || ''))) return 'วันเริ่มต้องเป็น YYYY-MM-DD';
  if (b?.endDate && (!ymd.test(String(b.endDate)) || b.endDate < b.startDate)) return 'วันสิ้นสุดต้องไม่ก่อนวันเริ่ม';
  return null;
}

// ชนกัน = สินค้า + หน่วย (ตัวคูณ) + กลุ่มเดียวกัน และช่วงวันทับกัน
export function overlaps(a: Pick<RateRow, 'productId' | 'factor' | 'kind' | 'supplierId' | 'startDate' | 'endDate'>, b: typeof a) {
  if (a.productId !== b.productId || Math.abs(a.factor - b.factor) > 1e-9 || groupKey(a) !== groupKey(b)) return false;
  const aEnd = a.endDate || '9999-12-31', bEnd = b.endDate || '9999-12-31';
  return a.startDate <= bEnd && b.startDate <= aEnd;
}
