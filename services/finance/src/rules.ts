// กฎของ finance ที่ไม่แตะฐานข้อมูล (rules.spec.ts)

// วันครบกำหนด (spec po-receiving 3.6): รายใบ = วันรับ + เครดิต; รวมจ่ายรายเดือน = สิ้นเดือนของ (วันรับ + เครดิต)
export function dueDate(received: Date, creditDays: number, payMode: 'per_invoice' | 'monthly'): Date {
  const d = new Date(Date.UTC(received.getUTCFullYear(), received.getUTCMonth(), received.getUTCDate() + creditDays));
  if (payMode === 'monthly') return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0));
  return d;
}

// ช่วงของรอบงบที่มีวันที่ d (สัปดาห์เริ่มวันจันทร์)
export function periodRange(d: Date, period: 'day' | 'week' | 'month'): { from: Date; to: Date } {
  const y = d.getUTCFullYear(), m = d.getUTCMonth(), day = d.getUTCDate();
  if (period === 'day') return { from: new Date(Date.UTC(y, m, day)), to: new Date(Date.UTC(y, m, day)) };
  if (period === 'month') return { from: new Date(Date.UTC(y, m, 1)), to: new Date(Date.UTC(y, m + 1, 0)) };
  const dow = (d.getUTCDay() + 6) % 7; // จันทร์ = 0
  return { from: new Date(Date.UTC(y, m, day - dow)), to: new Date(Date.UTC(y, m, day - dow + 6)) };
}

// จ่าย/หัก CN ได้ไม่เกินยอดค้างของแต่ละใบ และผลรวมต้องเท่ากับยอดจ่าย
export function checkAllocations(amount: number, allocs: { payableId: string; amount: number; remaining: number }[]): string | null {
  if (!allocs.length) return 'เลือกใบที่จ่ายอย่างน้อย 1 ใบ';
  for (const a of allocs) {
    if (!(a.amount > 0)) return 'ยอดตัดแต่ละใบต้องมากกว่า 0';
    if (a.amount > a.remaining + 0.005) return 'ยอดตัดเกินยอดค้างของใบ';
  }
  const sum = Math.round(allocs.reduce((s, a) => s + a.amount, 0) * 100) / 100;
  if (Math.abs(sum - amount) > 0.005) return `ยอดตัดรวม ${sum} ไม่เท่ากับยอดจ่าย ${amount}`;
  return null;
}

export const round2 = (v: number) => Math.round(v * 100) / 100;

// อายุหนี้ ณ วันที่ asOf (UTC date) — ยังไม่ถึงกำหนด / เกิน 1–30 / 31–60 / 61–90 / เกิน 90 วัน
export type AgingBucket = 'notDue' | 'd1_30' | 'd31_60' | 'd61_90' | 'd90p';
export const AGING_BUCKETS: AgingBucket[] = ['notDue', 'd1_30', 'd31_60', 'd61_90', 'd90p'];
export function agingBucket(due: Date, asOf: Date): AgingBucket {
  const days = Math.floor((Date.UTC(asOf.getUTCFullYear(), asOf.getUTCMonth(), asOf.getUTCDate()) - Date.UTC(due.getUTCFullYear(), due.getUTCMonth(), due.getUTCDate())) / 864e5);
  if (days <= 0) return 'notDue';
  if (days <= 30) return 'd1_30';
  if (days <= 60) return 'd31_60';
  if (days <= 90) return 'd61_90';
  return 'd90p';
}

// เทียบบรรทัดใบวางบิลกับเจ้าหนี้ในระบบ (ระบบเป็นตัวตัดสิน — REQ-FINANCE-004)
export type NoteMatch = 'match' | 'diff' | 'paid' | 'not_found';
export function noteMatch(claimed: number, sys: { remaining: number; status: string } | null): NoteMatch {
  if (!sys || sys.status === 'void') return 'not_found';
  if (sys.remaining <= 0.005) return 'paid';
  return Math.abs(claimed - sys.remaining) <= 0.01 ? 'match' : 'diff';
}

// หนี้ที่คาดว่าจะเกิดจาก PO ค้างรับ: ก่อน VAT − ส่วนลดเงินสด + VAT
export function forecastAmount(openSubtotal: number, vat: boolean, payCash: boolean, cashDiscPct: number | null): number {
  const disc = payCash && cashDiscPct ? round2((openSubtotal * cashDiscPct) / 100) : 0;
  const v = vat ? round2((openSubtotal - disc) * 0.07) : 0;
  return round2(openSubtotal - disc + v);
}
