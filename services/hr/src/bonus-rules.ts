// กฎคิดโบนัสประจำปี (HR ช่วงที่ 3 — VAL-0013 H-15/H-16, VAL-0017 R15-H9)
// เต็ม = อัตราต่อวัน × จำนวนวัน (360 × 30 = 10,800) · นับตรุษจีนถึงตรุษจีน (รอบตั้งเอง)
// หัก 1 วัน (360) ต่อวันที่ขาด หรือวันที่มีใบลาที่ "หักโบนัส" (พักร้อนไม่หัก) — ลาครึ่งวัน/รายชั่วโมง = หักเต็มวัน · วันเดียวกันหักครั้งเดียว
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
}

export interface BonusPerson {
  startDate: string | null;
  resignedOn: string | null;
  absentDates: string[];
  leaveDates: { date: string; label: string }[]; // เฉพาะใบอนุมัติที่ประเภท "หักโบนัส"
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
  for (const l of p.leaveDates) add(l.date, l.label);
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
  return { eligible, reason, gross, deductDates, absentDays: deductDates.filter((d) => d.reasons.includes('ขาด')).length, leaveDays: deductDates.filter((d) => d.reasons.some((x) => x !== 'ขาด')).length, warningCount: warnings.length, deductDays, deduction, base, adjust, amount };
}
