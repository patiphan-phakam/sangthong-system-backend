// กฎของ inventory ที่ไม่แตะฐานข้อมูล (rules.spec.ts)

// เครื่องยิงที่ค้างแป้นภาษาไทยพิมพ์ "ๅ/-ภถุึคตจ" แทน 1–0 → แปลงกลับ (spec po-receiving 5.4)
const TH_DIGITS: Record<string, string> = { 'ๅ': '1', '/': '2', '-': '3', 'ภ': '4', 'ถ': '5', 'ุ': '6', 'ึ': '7', 'ค': '8', 'ต': '9', 'จ': '0' };

export function normBarcode(raw: string): string {
  const t = String(raw || '').trim().replace(/\s+/g, '');
  if (/^[0-9ๅ/\-ภถุึคตจ]+$/.test(t) && /[ๅภถุึคตจ]/.test(t)) return t.replace(/[ๅ/\-ภถุึคตจ]/g, (ch) => TH_DIGITS[ch]);
  return t;
}

// ถัวเฉลี่ยเคลื่อนที่: ต้นทุนใหม่หลังรับเข้า (ยอดเดิมติดลบถือเป็น 0)
export function movingAverage(oldQty: number, oldAvg: number, inQty: number, inCost: number): number {
  const q0 = Math.max(0, oldQty);
  const total = q0 + inQty;
  if (total <= 0) return inCost;
  return Math.round(((q0 * oldAvg + inQty * inCost) / total) * 10000) / 10000;
}
