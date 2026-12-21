// กฎคิดโบนัสประจำปี (HR ช่วงที่ 3 — VAL-0013 H-15/H-16, VAL-0017 R15-H9)
// เต็ม = อัตราต่อวัน × จำนวนวัน (360 × 30 = 10,800) · นับตรุษจีนถึงตรุษจีน (รอบตั้งเอง)
// หัก 1 วัน (360) ต่อวันที่ขาด · ลา: สิทธิ์รวม poolDays (6) วันต่อรอบ ทุกประเภทที่ inPool (VAL-0023) — ใช้สิทธิ์ตามจริง (ครึ่งวัน 0.5)
//   วันที่ทำให้ใช้เกินสิทธิ์ = หักเต็ม 1 วัน (ลาครึ่งวันก็หักเต็มวัน) · ยังไม่ครบ poolRequireYears ปี ณ วันลา = ไม่มีสิทธิ์ ลาวันไหนก็หัก
//   ประเภทที่ไม่อยู่ในสิทธิ์รวม = หักถ้า deductBonus · สิทธิ์ที่เหลือ (poolLeft) จ่ายคืนเป็นเงินตอนตรุษจีน · วันเดียวกันหักครั้งเดียว
// ใบเตือน (ไม่ถูกยกเลิก) ในรอบ = หักใบละ warningDays วัน · ต้องทำงานครบ 1 ปี ณ วันจ่าย · ลาออกก่อนวันจ่าย = ไม่ได้
import { anniversary } from './rules';

export interface BonusRule {
  periodFrom: string; // YYYY-MM-DD
  periodTo: string;
  payDate: string;
  dailyRate: number;
  fullDays: number;
  warningDays: number;
  requireYears?: number; // ค่าเริ่ม 1
  poolDays?: number; // สิทธิ์ลารวมต่อรอบ ค่าเริ่ม 6 (0 = ไม่มีสิทธิ์รวม)
  poolRequireYears?: number; // ต้องทำงานครบกี่ปี ณ วันลา ถึงมีสิทธิ์รวม ค่าเริ่ม 1
}

// วันลาในรอบ: use = วันที่ใช้ (เต็มวัน 1 ต่อวันทำงาน · ครึ่งวัน 0.5 · ชั่วโมง ÷ ชม./วัน) · pool = ประเภทอยู่ในสิทธิ์รวม · deduct = ประเภทนอกสิทธิ์ที่หักโบนัส
export interface LeaveDay { date: string; label: string; use: number; pool: boolean; deduct?: boolean }

export interface BonusPerson {
  startDate: string | null;
  resignedOn: string | null;
  absentDates: string[];
  leaveDates: LeaveDay[]; // ใบอนุมัติที่ inPool หรือ deductBonus
  warnings: { date: string; subject: string }[]; // ไม่รวมที่ยกเลิก
  adjust?: number; // ปรับเพิ่ม/ลดโดย HR (มีเหตุผล)
}

const round2 = (x: number) => Math.round(x * 100) / 100;

export function computeBonus(r: BonusRule, p: BonusPerson) {
  const inPeriod = (d: string) => d >= r.periodFrom && d <= r.periodTo;
  const days = new Map<string, string[]>();
  const add = (d: string, why: string) => {
    if (!inPeriod(d)) return;
    if (!days.has(d)) days.set(d, []);
    const w = days.get(d)!;
    if (!w.includes(why)) w.push(why);
  };
  for (const d of p.absentDates) add(d, 'ขาด');
  // สิทธิ์รวม: ไล่ตามวันที่ ใช้สิทธิ์ต่อวัน (รวมใบในวันเดียวกัน) — วันที่ยอดใช้เกินสิทธิ์ = หัก
  const poolDays = r.poolDays ?? 6;
  const poolYears = r.poolRequireYears ?? 1;
  const hasPool = (d: string) => poolDays > 0 && !!p.startDate && anniversary(p.startDate, poolYears) <= d;
  const poolByDate = new Map<string, { use: number; labels: string[] }>();
  for (const l of p.leaveDates) {
    if (!inPeriod(l.date)) continue;
    if (!l.pool) { if (l.deduct) add(l.date, l.label); continue; }
    const x = poolByDate.get(l.date) ?? poolByDate.set(l.date, { use: 0, labels: [] }).get(l.date)!;
    x.use += l.use;
    if (!x.labels.includes(l.label)) x.labels.push(l.label);
  }
  let poolUsed = 0, poolOver = 0;
  for (const [d, x] of [...poolByDate.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (!hasPool(d)) { for (const lb of x.labels) add(d, `${lb} (ยังไม่มีสิทธิ์ลา)`); poolOver += x.use; continue; }
    poolUsed = round2(poolUsed + x.use);
    if (poolUsed > poolDays + 1e-9) { for (const lb of x.labels) add(d, `${lb} (เกินสิทธิ์ ${poolDays} วัน)`); poolOver += Math.min(x.use, poolUsed - poolDays); }
  }
  const poolEligible = hasPool(r.periodTo);
  const poolLeft = poolEligible ? round2(Math.max(0, poolDays - poolUsed)) : 0;
  const deductDates = [...days.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, reasons]) => ({ date, reasons }));
  const warnings = p.warnings.filter((w) => inPeriod(w.date));
  const deductDays = deductDates.length + warnings.length * r.warningDays;

  const years = r.requireYears ?? 1;
  let reason: string | null = null;
  if (!p.startDate) reason = 'ยังไม่ได้ตั้งวันเริ่มงาน';
  else if (anniversary(p.startDate, years) > r.payDate) reason = `ทำงานยังไม่ครบ ${years} ปี ณ วันจ่าย (ครบ ${anniversary(p.startDate, years)})`;
  if (p.resignedOn && p.resignedOn < r.payDate) reason = 'ลาออกก่อนวันจ่าย';
  const eligible = reason === null;

  const gross = round2(r.dailyRate * r.fullDays);
  const deduction = round2(Math.min(gross, r.dailyRate * deductDays));
  const base = eligible ? round2(gross - deduction) : 0;
  const adjust = round2(p.adjust ?? 0);
  const amount = Math.max(0, round2(base + adjust));
  return { eligible, reason, gross, deductDates, absentDays: deductDates.filter((d) => d.reasons.includes('ขาด')).length, leaveDays: deductDates.filter((d) => d.reasons.some((x) => x !== 'ขาด')).length, warningCount: warnings.length, deductDays, deduction, base, adjust, amount, pool: { days: poolDays, used: poolUsed, over: round2(poolOver), left: poolLeft, eligible: poolEligible } };
}
