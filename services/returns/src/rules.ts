// กฎของระบบคืนสินค้า (spec returns-cn v0.5) — ไม่แตะฐานข้อมูล ทดสอบใน rules.spec.ts

export const ROUTES = ['restock', 'supplier', 'customer', 'writeoff'] as const;
export const COMPS = ['cn', 'cn_pct', 'replace', 'wait', 'return_goods', 'none'] as const;
export type Route = (typeof ROUTES)[number];
export type Comp = (typeof COMPS)[number];

export interface Settings {
  cn_deduct_pct: number;
  cn_approval_limit: number;
  wrong_order_days: number;
  damage_report_days: number;
  courier_days: number;
  history_months: number;
  stale_inspect_days: number;
  supplier_cn_stale_days: number;
  lot_check: number; // 1 = ล็อตไม่ตรง/ไม่มีข้อมูลล็อตที่ขาย รับคืนได้เมื่อพี่แจ็คทำเองเท่านั้น, 0 = ปิด
}
export const DEFAULT_SETTINGS: Settings = {
  cn_deduct_pct: 10,
  cn_approval_limit: 2000,
  wrong_order_days: 14,
  damage_report_days: 14,
  courier_days: 7,
  history_months: 6,
  stale_inspect_days: 2,
  supplier_cn_stale_days: 30,
  lot_check: 1,
};

const DAY = 864e5;

// กำหนดเวลาแจ้งคืน (spec 4, BR-RETURNS-005, SRC-0069) — เกินกำหนดรับได้แต่ "นอกเงื่อนไข" ต้องพี่แจ็คอนุมัติ
export function outOfWindow(reason: string, billDate: Date | null, receivedAt: Date, s: Settings): { out: boolean; why: string | null } {
  if (!billDate) return { out: false, why: null };
  const days = Math.floor((receivedAt.getTime() - billDate.getTime()) / DAY);
  if (reason === 'wrong_order' && days > s.wrong_order_days) return { out: true, why: `ร้านสั่งผิด แจ้งหลังบิล ${days} วัน (เกิน ${s.wrong_order_days})` };
  if ((reason === 'damaged' || reason === 'wrong_item' || reason === 'over') && days > s.damage_report_days)
    return { out: true, why: `แจ้งเสียหาย/ส่งผิด หลังบิล ${days} วัน (เกิน ${s.damage_report_days})` };
  return { out: false, why: null };
}

// เส้นทางที่ห้าม: ของหมดอายุห้ามกลับสต๊อกขาย (§12, acceptance 3); ของขายไม่ได้ห้ามกลับสต๊อก
export function routeError(reason: string, route: Route, condition: string | null, ours: boolean | null): string | null {
  if (!ROUTES.includes(route)) return 'เส้นทางไม่ถูกต้อง';
  if (route === 'restock' && reason === 'expired') return 'ของหมดอายุ/ใกล้หมดอายุ กลับสต๊อกขายไม่ได้';
  if (route === 'restock' && condition !== 'sellable') return 'ของสภาพขายไม่ได้ กลับสต๊อกขายไม่ได้';
  if (route === 'restock' && ours === false) return 'ไม่ใช่ของเรา กลับสต๊อกขายไม่ได้';
  return null;
}

// คืนเกินที่ซื้อไม่ได้ (นับรวมการคืนครั้งก่อน) — ยกเว้นตั้งเป็น "ไม่ใช่ของเรา" (acceptance 2)
export function overReturn(purchasedBase: number, returnedBeforeBase: number, thisBase: number, ours: boolean | null): string | null {
  if (ours === false) return null;
  const left = Math.max(0, purchasedBase - returnedBeforeBase);
  if (thisBase > left + 0.0005) return `คืนเกินที่ซื้อ: ซื้อ ${purchasedBase} คืนไปแล้ว ${returnedBeforeBase} เหลือคืนได้ ${left}`;
  return null;
}

// สถานะบรรทัดหลังตรวจ: เส้นทางที่ต้องอนุมัติจะพักไว้ เว้นผู้ทำเป็นผู้อนุมัติเอง
export function statusAfterInspect(route: Route, isApprover: boolean, outOfPolicy: boolean): string {
  if (route === 'restock') return isApprover ? 'restocked' : 'pending_restock';
  if (route === 'writeoff') return isApprover ? 'written_off' : 'pending_writeoff';
  if (route === 'supplier') return 'wait_supplier';
  return 'wait_return_customer';
}

const r2 = (v: number) => Math.round(v * 100) / 100;

export interface CnLineIn {
  qtyBase: number;
  priceBase: number; // ราคาที่ลูกค้าซื้อต่อหน่วยย่อย
  promoDeduct?: number; // มูลค่าของแถมที่ต้องหัก (ราคาทุนของแถม — SRC-0071)
}

// ยอด CN (spec 5.3): Σ (จำนวน × ราคาซื้อ − หักของแถม) แล้วหัก % ถ้า CN ทันทีหัก %
export function cnAmount(lines: CnLineIn[], deductPct = 0) {
  const gross = r2(lines.reduce((s, l) => s + Math.max(0, l.qtyBase * l.priceBase - (l.promoDeduct || 0)), 0));
  const amount = r2(gross * (1 - deductPct / 100));
  return { gross, amount };
}

// เหตุที่ CN ต้องพี่แจ็คอนุมัติ (BR-RETURNS-003, SRC-0071/0072)
export function approvalWhy(o: { topic: string; amount: number; deductPct: number; outOfPolicy?: boolean }, s: Settings): string[] {
  const why: string[] = [];
  if (o.deductPct > 0) why.push('cn_pct');
  if (o.amount > s.cn_approval_limit) why.push('over_limit');
  if (o.topic !== 'return') why.push('no_return');
  if (o.outOfPolicy) why.push('out_of_policy');
  return why;
}
export const WHY_LABEL: Record<string, string> = {
  cn_pct: 'CN ทันทีหัก %',
  over_limit: 'ยอดเกินเพดาน',
  no_return: 'CN ที่ไม่มีของคืน',
  out_of_policy: 'นอกเงื่อนไข',
};

// เลขที่ CN (ข้อเสนอ spec 5.1): ใบลดหนี้ภาษี CNV-2569-00001 / CN ทั่วไป CN-2569-00001 — ปี พ.ศ., 5 หลัก, ขึ้นปีใหม่เริ่ม 1
export function cnNumber(vatDoc: boolean, adYear: number, seq: number): string {
  return `${vatDoc ? 'CNV' : 'CN'}-${adYear + 543}-${String(seq).padStart(5, '0')}`;
}

// ใบส่งคืนบริษัท: หมดสิทธิ์คืนตาม policy = วันหมดอายุ + หลังหมดอายุ (เดือน)
export function claimDeadline(expDate: Date | null, afterExpiryMonths: number): Date | null {
  if (!expDate) return null;
  const d = new Date(expDate);
  d.setUTCMonth(d.getUTCMonth() + afterExpiryMonths);
  return d;
}

// SR เกิน SLA: ส่งแล้วเกิน slaDays ยังไม่มีผลครบ
export function srOverdue(sentAt: Date | null, slaDays: number, decided: boolean, now = new Date()): boolean {
  return !!sentAt && !decided && now.getTime() - sentAt.getTime() > slaDays * DAY;
}

// บรรทัดจบเมื่อ: ของไปถึงปลายทางแล้ว และชดเชยลูกค้าไม่ค้าง (spec 6 *)
const FINAL = ['restocked', 'written_off', 'customer_received', 'supplier_decided'];
export function lineDone(status: string, compStatus: string, srCompDone = true): boolean {
  if (compStatus === 'pending') return false;
  if (status === 'supplier_decided') return srCompDone;
  return FINAL.includes(status);
}

// ล็อตของคืนเทียบล็อตที่เคยขายในบิลนั้น (พี่แจ็ค 2026-11-26)
export type LotCheck = 'match' | 'mismatch' | 'no_data';
const normLot = (v: string) => v.replace(/\s+/g, '').toUpperCase();
export function lotCheck(sold: { proId: string; lot: string }[], proId: string, lotNo: string): LotCheck {
  const lots = sold.filter((x) => x.proId.trim() === proId.trim()).map((x) => normLot(x.lot));
  if (!lots.length) return 'no_data';
  return lots.includes(normLot(lotNo)) ? 'match' : 'mismatch';
}
// ไม่ตรง/ไม่มีข้อมูล: คนอื่นทำได้แค่ "ปฏิเสธ = คืนของให้ลูกค้า"; รับคืนทางอื่นต้องพี่แจ็ค
export function lotNeedsApprover(check: LotCheck, route: Route, comp: Comp): boolean {
  return check !== 'match' && !(route === 'customer' && (comp === 'return_goods' || comp === 'none'));
}
