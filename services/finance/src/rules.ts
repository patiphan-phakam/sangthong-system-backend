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
