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

// อายุบิลนับจากวันที่บิล (VAL-0021 R20-A1/B1) — ช่วงตั้งได้ด้วย "ขอบบน" ของแต่ละช่อง
// เช่น [7, 14, 21, 30] → 0–7 / 8–14 / 15–21 / 22–30 / เกิน 30 (วันที่บิล = อายุ 0 อยู่ช่องแรก)
export const daysBetween = (from: Date, to: Date) =>
  Math.floor((Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate()) - Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate())) / 864e5);
export function ageIndex(days: number, edges: number[]) {
  const i = edges.findIndex((e) => days <= e);
  return i < 0 ? edges.length : i;
}
export function ageLabels(edges: number[], unit: 'day' | 'month' = 'day') {
  if (unit === 'month') return [...edges.map((e) => `${e / 30} เดือน`), `เกิน ${edges[edges.length - 1] / 30} เดือน`];
  return [...edges.map((e, i) => `${i === 0 ? 1 : edges[i - 1] + 1}–${e} วัน`), `เกิน ${edges[edges.length - 1]} วัน`];
}
export function checkEdges(v: unknown): number[] | string {
  if (!Array.isArray(v) || v.length < 1 || v.length > 8) return 'ช่วงอายุหนี้ 1–8 ช่อง';
  const e = v.map(Number);
  if (e.some((x) => !Number.isInteger(x) || x < 1 || x > 365)) return 'ขอบช่วงต้องเป็นจำนวนวัน 1–365';
  if (e.some((x, i) => i > 0 && x <= e[i - 1])) return 'ขอบช่วงต้องเรียงจากน้อยไปมาก';
  return e;
}
export const AP_MONTH_EDGES = [30, 60, 90]; // เจ้าหนี้: 1 / 2 / 3 / เกิน 3 เดือน (1 เดือน = 30 วัน)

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

// ---------- ลูกหนี้ (AR-DESIGN-v1 §2–3, VAL-0016 R16-A2/A4) ----------
// ครบกำหนด: รายใบ = วันที่บิล + เครดิต · วางบิลรายเดือน = วันวางบิลของเดือนบิล (null = สิ้นเดือน) + เครดิต
// (วันวางบิลที่เกินจำนวนวันของเดือน = สิ้นเดือน · บิลหลังวันวางบิลของเดือน = รอบเดือนถัดไป)
export function arDueDate(billDate: Date, creditDays: number, cycle: 'per_bill' | 'monthly' = 'per_bill', billingDay: number | null = null): Date {
  const y = billDate.getUTCFullYear(), m = billDate.getUTCMonth(), d = billDate.getUTCDate();
  if (cycle !== 'monthly') return new Date(Date.UTC(y, m, d + creditDays));
  const cut = (yy: number, mm: number) => {
    const last = new Date(Date.UTC(yy, mm + 1, 0)).getUTCDate();
    return Math.min(billingDay ?? last, last);
  };
  let mm = m;
  if (d > cut(y, m)) mm = m + 1;
  const yy = y + Math.floor(mm / 12), m2 = ((mm % 12) + 12) % 12;
  return new Date(Date.UTC(yy, m2, cut(yy, m2) + creditDays));
}

// ตัดบิลเก่าสุดก่อน: ครบกำหนดก่อน → วันที่บิลก่อน → เลขที่ · คืนแผนที่ใช้เงินได้ไม่เกิน amount
export function planOldestFirst(amount: number, invoices: { id: string; remaining: number; dueDate: Date; billDate: Date; docNo: string }[]): { invoiceId: string; amount: number }[] {
  const sorted = [...invoices].filter((x) => x.remaining > 0.005).sort((a, b) => +a.dueDate - +b.dueDate || +a.billDate - +b.billDate || a.docNo.localeCompare(b.docNo));
  const out: { invoiceId: string; amount: number }[] = [];
  let left = round2(amount);
  for (const x of sorted) {
    if (left <= 0.005) break;
    const take = round2(Math.min(left, x.remaining));
    out.push({ invoiceId: x.id, amount: take });
    left = round2(left - take);
  }
  return out;
}

// แผนตัดหนี้ของการรับเงิน: แต่ละใบ > 0 ไม่เกินยอดค้าง, ไม่ซ้ำ, รวม = ยอดตัด (เงินรับ + หัก ณ ที่จ่าย)
// allowExcess (ช่วงที่ 2, R16-A4): รวม ≤ ยอดตัด — ส่วนเกิน = เงินรับล่วงหน้า (แผนว่างได้ = ล่วงหน้าทั้งก้อน)
export function checkArPlan(amount: number, plan: { invoiceId: string; amount: number; remaining: number }[], opt: { allowExcess?: boolean } = {}): string | null {
  if (!plan.length && !opt.allowExcess) return 'เลือกบิลที่ตัดอย่างน้อย 1 ใบ';
  if (new Set(plan.map((p) => p.invoiceId)).size !== plan.length) return 'เลือกบิลซ้ำ';
  for (const p of plan) {
    if (!(p.amount > 0)) return 'ยอดตัดแต่ละบิลต้องมากกว่า 0';
    if (p.amount > p.remaining + 0.005) return 'ยอดตัดเกินยอดค้างของบิล';
  }
  const sum = round2(plan.reduce((s, p) => s + p.amount, 0));
  if (opt.allowExcess) return sum > amount + 0.005 ? `ยอดตัดรวม ${sum} เกินยอดรับ ${amount}` : null;
  if (Math.abs(sum - amount) > 0.005) return `ยอดตัดรวม ${sum} ไม่เท่ากับยอด ${amount}`;
  return null;
}

// เครดิตของร้าน (เงินล่วงหน้า/CN) ใช้หักบิล: เก่าสุดก่อนตามวันที่ → เลขที่ · คืนแผนไม่เกิน amount
export function planCreditsFirst(amount: number, credits: { id: string; remaining: number; billDate: Date; docNo: string }[]): { invoiceId: string; amount: number }[] {
  return planOldestFirst(amount, credits.map((c) => ({ ...c, dueDate: c.billDate })));
}
