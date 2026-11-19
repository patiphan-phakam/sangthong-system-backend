// กฎธุรกิจของจัดซื้อที่ไม่แตะฐานข้อมูล — ทดสอบได้ตรง ๆ (rules.spec.ts)
// อ้างอิง spec/po-receiving v0.7 ข้อ 4–5

export type PoStatus =
  | 'draft'
  | 'pending_approval'
  | 'approved'
  | 'sent'
  | 'replied'
  | 'agreed'
  | 'partially_received'
  | 'fully_received'
  | 'closed'
  | 'cancelled';

// การเปลี่ยนสถานะที่อนุญาต (spec ข้อ 4)
const TRANSITIONS: Record<string, PoStatus[]> = {
  draft: ['pending_approval', 'cancelled'],
  pending_approval: ['approved', 'draft', 'cancelled'],
  approved: ['sent', 'cancelled'],
  sent: ['replied', 'agreed', 'partially_received', 'fully_received', 'cancelled'],
  replied: ['sent', 'agreed', 'cancelled'],
  agreed: ['partially_received', 'fully_received', 'cancelled'],
  partially_received: ['fully_received', 'closed'],
  fully_received: ['closed'],
  closed: [],
  cancelled: [],
};

export function canTransition(from: PoStatus, to: PoStatus): boolean {
  return (TRANSITIONS[from] || []).includes(to);
}

export const RECEIVABLE: PoStatus[] = ['sent', 'replied', 'agreed', 'partially_received'];
export const EDITABLE: PoStatus[] = ['draft', 'pending_approval'];

// ---- รูปแบบการอนุมัติ/ส่งต่อ (ตั้งได้ที่หน้าตั้งค่า — ขอจากพี่แจ็คตอนทดสอบ UAT 2026-11-19) ----
// always = ทุกใบต้องรออนุมัติ · self = ผู้อนุมัติส่งเอง = อนุมัติในตัว · limit = เหมือน self + ใบที่ยอดไม่เกินวงเงิน อนุมัติอัตโนมัติ · none = ไม่ต้องอนุมัติ
export type ApprovalMode = 'always' | 'self' | 'limit' | 'none';
export const APPROVAL_MODES: ApprovalMode[] = ['always', 'self', 'limit', 'none'];
// full = ส่งผู้แทน กับ ยืนยันข้อตกลง แยกปุ่ม · merged = ปุ่มเดียว · skip = ข้ามทั้งคู่ (อนุมัติแล้วรับของได้เลย)
export type RepFlow = 'full' | 'merged' | 'skip';
export const REP_FLOWS: RepFlow[] = ['full', 'merged', 'skip'];

export function autoApproval(mode: ApprovalMode, limit: number | null, actorIsApprover: boolean, total: number): { auto: boolean; reason: string | null } {
  if (mode === 'none') return { auto: true, reason: 'ตั้งค่าให้ไม่ต้องอนุมัติ' };
  if ((mode === 'self' || mode === 'limit') && actorIsApprover) return { auto: true, reason: 'ผู้อนุมัติสร้างเอง' };
  if (mode === 'limit' && limit !== null && limit > 0 && total <= limit) return { auto: true, reason: `ยอดไม่เกินวงเงินอนุมัติอัตโนมัติ ${limit}` };
  return { auto: false, reason: null };
}

// สถานะที่รับของได้ — โหมด skip รับได้ตั้งแต่ "อนุมัติแล้ว"
export function receivableStatuses(flow: RepFlow): PoStatus[] {
  return flow === 'skip' ? ['approved', ...RECEIVABLE] : RECEIVABLE;
}

export interface LineForCalc {
  qtyBase: number;
  freeBase: number;
  netPrice: number;
  receivedBase: number;
  closed: boolean;
}

export function remainingBase(l: LineForCalc): number {
  return l.closed ? 0 : Math.max(0, l.qtyBase + l.freeBase - l.receivedBase);
}

// ยอดก่อนส่วนลดเงินสด: บรรทัดที่ปิดยอดค้างแล้ว นับเฉพาะส่วนที่ซื้อจริงของที่รับมา (ไม่นับของแถม) — ปิดโดยไม่ได้รับเลย = 0
export function poGross(lines: LineForCalc[]): number {
  return round2(
    lines.reduce((s, l) => {
      if (!l.closed) return s + l.qtyBase * l.netPrice;
      const total = l.qtyBase + l.freeBase;
      const paidReceived = total > 0 ? Math.min(l.qtyBase, (l.receivedBase * l.qtyBase) / total) : 0;
      return s + paidReceived * l.netPrice;
    }, 0)
  );
}

// ส่วนลดเงินสดทั้งใบ — ได้เฉพาะเมื่อเลือกจ่ายสด/จ่ายเร็ว (VAL-0008 X-02)
export function poCashDisc(gross: number, payCash: boolean, pct: number): number {
  return payCash ? round2((gross * pct) / 100) : 0;
}

export interface ExceptionResult {
  type: string;
  self: boolean; // true = ผู้รับบันทึกเองได้พร้อมเหตุผล; false = ต้องผู้อนุมัติ
}

// ความต่างของการรับ 1 บรรทัด (spec ข้อ 5 ตาราง + 5.3)
export function receiptExceptions(input: {
  remaining: number;
  qty: number;
  poPrice: number;
  invoicePrice: number;
  expDate?: Date | null;
  minExpiryMonths: number;
  isRetro: boolean;
  closeRest?: boolean;
  now?: Date;
}): ExceptionResult[] {
  const ex: ExceptionResult[] = [];
  const eps = 1e-6;
  if (input.isRetro && input.qty > 0) ex.push({ type: 'รับไม่มี PO', self: false });
  if (input.qty < input.remaining) ex.push({ type: input.closeRest ? 'ของขาด (ปิดยอดค้าง)' : 'ของขาด', self: true });
  if (input.qty > input.remaining) ex.push({ type: 'ของเกิน', self: false });
  if (input.invoicePrice < input.poPrice - eps) ex.push({ type: 'ราคาต่ำกว่า PO', self: true });
  if (input.invoicePrice > input.poPrice + eps) ex.push({ type: 'ราคาสูงกว่า PO', self: false });
  if (input.qty > 0 && input.expDate) {
    const now = input.now || new Date();
    const months = (input.expDate.getTime() - now.getTime()) / (30.4 * 86400000);
    if (months < input.minExpiryMonths) ex.push({ type: `วันหมดอายุสั้นกว่า ${input.minExpiryMonths} เดือน`, self: false });
  }
  return ex;
}

export function needsApproval(ex: ExceptionResult[]): boolean {
  return ex.some((e) => !e.self);
}

// สถานะหลังรับ: ทุกบรรทัดจบ (รับครบหรือปิดยอด) = รับครบ, ไม่งั้นรับบางส่วน
export function statusAfterReceipt(lines: LineForCalc[]): PoStatus {
  return lines.every((l) => remainingBase(l) === 0) ? 'fully_received' : 'partially_received';
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
