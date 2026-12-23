// กฎคิดเงินเดือน (HR ช่วงที่ 5) — ไม่ผูก DB · unit test ที่ payroll-rules.spec.ts
// ที่มา: VAL-0015 (จ่าย 2 รอบ), VAL-0017/0018 (เบี้ยขยัน), VAL-0022 R21-S1–S13, VAL-0023 (สิทธิ์ลารวม 6 วัน, 2 แรงวันแรงงาน), VAL-0024 (เบี้ยขยันไม่ย้อนหลัง, คืนวันลา 360, เบี้ยเลี้ยงคนขับ 160 หารตามคน)
// - รอบ: 1–15 จ่ายวันที่ 15 · 16–สิ้นเดือน จ่ายสิ้นเดือน · วันจ่ายตรงวันหยุด/อาทิตย์ = วันทำงานก่อนหน้า
// - รายเดือน: ครึ่งเดือน = เงินเดือน ÷ 2 · ค่าจ้างต่อวัน = เงินเดือน ÷ 30 · ขาด/ลาไม่ได้ค่าจ้าง = หักวันละค่าจ้างต่อวัน (ครึ่งวัน/รายชั่วโมงตามสัดส่วน)
// - รายวัน: ได้ค่าแรงวันที่มาทำงาน + วันหยุดบริษัท + วันลาที่ได้ค่าจ้าง
// - มาทำวันหยุดบริษัท (HR อนุมัติจ่าย) = ค่าจ้างต่อวัน × จำนวนแรงของวันนั้น (วันแรงงาน 2 วันอื่น 1)
// - เบี้ยขยัน 500/รอบ: ต้องอนุมัติครั้งแรกแล้ว (ได้ตั้งแต่รอบที่อนุมัติ) · ขาด / สายเกินช่วงผ่อน / สายในช่วงผ่อนครบ 3 ครั้ง / ลาเกินสิทธิ์รวม = เสียทั้งรอบ · ไม่งั้นหักนาทีละ 10
// - ประกันสังคม: หักรอบสิ้นเดือนครั้งเดียว 5% ของค่าจ้างทั้งเดือน (ฐานต่ำสุด–สูงสุดตั้งได้ ให้บัญชีทวน) · ภาษีหัก ณ ที่จ่าย = ยอดที่บัญชีใส่เอง
// - โบนัสตรุษจีน + เงินคืนวันลาที่เหลือ (วันละอัตราโบนัส) เข้ารอบที่วันจ่ายโบนัสตกอยู่ · เบิกล่วงหน้าหักเต็มรอบถัดไป · เงินกู้หักงวดละที่ตั้ง
import { isoWeekday } from './rules';

export interface PaySettings {
  diligenceAmount: number; // 500
  latePerMinute: number; // 10
  lateMinorMaxCount: number; // สายในช่วงผ่อน (≤ lateBucketMinutes) ครบกี่ครั้งเสียทั้งรอบ = 3
  daysPerMonth: number; // 30
  ssoRate: number; // 0.05
  ssoBaseMin: number; // 1650
  ssoBaseMax: number; // 17500 — ให้บัญชีทวนตามกฎกระทรวงปีนั้น
  driverPerRoute: number; // 160 ต่อสาย หารตามจำนวนคนในรถ (VAL-0024)
  diligenceAlertMonths: number; // 3 — เตือนให้อนุมัติเบี้ยขยันครั้งแรก
  earlyReturnPerMinute: number; // 0.5 บาท/นาที เบี้ยกลับเร็ว (R22-D1 หมายเหตุ)
  earlyReturnUntil: string; // '18:00' นับถึงเวลานี้
  earlyReturnMinTotal: number; // 200000 — ยอดส่งต่อคัน/รอบต้องเกินนี้ (R23-D1)
}
export const DEFAULT_PAY: PaySettings = { diligenceAmount: 500, latePerMinute: 10, lateMinorMaxCount: 3, daysPerMonth: 30, ssoRate: 0.05, ssoBaseMin: 1650, ssoBaseMax: 17500, driverPerRoute: 160, diligenceAlertMonths: 3, earlyReturnPerMinute: 0.5, earlyReturnUntil: '18:00', earlyReturnMinTotal: 200000 };

export const r2 = (x: number) => Math.round((x + Number.EPSILON) * 100) / 100;
const addDays = (date: string, n: number) => new Date(new Date(`${date}T00:00:00Z`).getTime() + n * 86400000).toISOString().slice(0, 10);
export const lastDayOfMonth = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};

// ช่วงนับและวันจ่ายของรอบ (VAL-0023) — วันจ่ายตรงวันหยุดบริษัท/อาทิตย์ = เลื่อนไปวันทำงานก่อนหน้า
export function payPeriod(month: string, half: 1 | 2, holidays: ReadonlySet<string> = new Set()) {
  const from = half === 1 ? `${month}-01` : `${month}-16`;
  const to = half === 1 ? `${month}-15` : lastDayOfMonth(month);
  let pay = to;
  for (let i = 0; i < 10 && (holidays.has(pay) || isoWeekday(pay) === 7); i++) pay = addDays(pay, -1);
  return { from, to, payDate: pay };
}

// ชื่อรอบ เช่น "เงินเดือน ก.พ. 2570 รอบ 1"
const TH_MONTH = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
export const roundName = (month: string, half: 1 | 2) => `เงินเดือน ${TH_MONTH[Number(month.slice(5, 7)) - 1]} ${Number(month.slice(0, 4)) + 543} รอบ ${half}`;

// แบ่งวันลาที่ได้ค่าจ้าง/ไม่ได้: ไล่ตามวันที่ในปีของประเภทนั้น — ใช้รวมเกิน paidDays = ส่วนเกินไม่ได้ค่าจ้าง · ประเภท paid=false ไม่ได้ทั้งหมด
export interface LeaveUse { date: string; typeId: string; use: number; paid: boolean; paidDays: number | null; label: string }
export function splitPaidLeave(uses: LeaveUse[], usedBefore: Record<string, number> = {}) {
  const used: Record<string, number> = { ...usedBefore };
  return [...uses].sort((a, b) => a.date.localeCompare(b.date)).map((u) => {
    if (!u.paid) return { ...u, paidUse: 0, unpaidUse: u.use };
    if (u.paidDays === null) return { ...u, paidUse: u.use, unpaidUse: 0 };
    const before = used[u.typeId] ?? 0;
    used[u.typeId] = r2(before + u.use);
    const paidUse = r2(Math.max(0, Math.min(u.use, u.paidDays - before)));
    return { ...u, paidUse, unpaidUse: r2(u.use - paidUse) };
  });
}

export interface PayDay {
  date: string;
  status: string; // จาก summarizeDay: present | late | absent | leave | leave_pending | holiday | off | incomplete | working | not_yet | before (ก่อนเปิดใช้ลงเวลา)
  workday: boolean; // วันทำงานตามเวลางาน (ไม่ใช่วันหยุด)
  holiday: boolean; // วันหยุดบริษัท
  worked: boolean; // มีลงเข้า
  lateMinutes: number;
}
export interface PayItem { kind: 'earning' | 'deduction'; code: string; label: string; amount: number; ref?: string; note?: string; manual?: boolean; id?: string }

export interface PayInput {
  employmentType: 'monthly' | 'daily';
  salary: number | null; // รายเดือน
  dailyWage: number | null; // รายวัน
  half: 1 | 2;
  periodFrom: string;
  periodTo: string;
  employedFrom: string | null; // วันเริ่มงาน
  employedTo: string | null; // วันสุดท้าย (ลาออก)
  days: PayDay[]; // ทุกวันในช่วงที่เป็นพนักงาน
  leaves: { date: string; paidUse: number; unpaidUse: number; label: string }[]; // ใบอนุมัติแล้ว ต่อวัน
  leavePenaltyDates: string[]; // วันที่ลาเกินสิทธิ์รวม/ไม่มีสิทธิ์ (เสียเบี้ยขยัน — VAL-0023)
  lateBucketMinutes: number; // 5 (07:40–07:45)
  diligence: { approvedOn: string | null }; // วันที่อนุมัติเบี้ยขยันครั้งแรก
  driverDays: { date: string; amount: number; detail: string }[]; // เบี้ยเลี้ยงคนขับต่อวัน (คิดแล้ว)
  earlyReturnDays?: { date: string; amount: number; minutes: number; detail: string }[]; // เบี้ยกลับเร็วต่อวัน (คิดแล้ว — transport-rules earlyReturnDaily)
  bonus: { amount: number; payback: number; paybackDays: number; round: string } | null;
  advances: { id: string; kind: 'advance' | 'loan'; remaining: number; installment: number | null; label: string }[];
  ssoEnrolled: boolean;
  ssoOtherHalfWage: number | null; // ค่าจ้างรอบ 1 ของเดือนเดียวกัน (ใช้รอบ 2) · null = ยังไม่มีรอบ 1 → ถือว่าเท่ารอบนี้
  manual: PayItem[]; // รายการที่ HR/บัญชีใส่เอง (ภาษี, วันหยุดที่มาทำ, อื่น ๆ)
}

export function computePay(s: PaySettings, p: PayInput) {
  const items: PayItem[] = [];
  const warnings: string[] = [];
  const monthly = p.employmentType === 'monthly';
  const rate = monthly ? r2((p.salary ?? 0) / s.daysPerMonth) : r2(p.dailyWage ?? 0);
  if (monthly ? !p.salary : !p.dailyWage) warnings.push(monthly ? 'ยังไม่ได้ตั้งเงินเดือน' : 'ยังไม่ได้ตั้งค่าแรงรายวัน');
  const inPeriod = (d: string) => d >= p.periodFrom && d <= p.periodTo;
  const fullPeriod = (!p.employedFrom || p.employedFrom <= p.periodFrom) && (!p.employedTo || p.employedTo >= p.periodTo);
  const days = p.days.filter((d) => inPeriod(d.date));
  const leaveBy = new Map<string, { paid: number; unpaid: number; labels: string[] }>();
  for (const l of p.leaves.filter((x) => inPeriod(x.date))) {
    const x = leaveBy.get(l.date) ?? leaveBy.set(l.date, { paid: 0, unpaid: 0, labels: [] }).get(l.date)!;
    x.paid = r2(x.paid + l.paidUse);
    x.unpaid = r2(x.unpaid + l.unpaidUse);
    if (!x.labels.includes(l.label)) x.labels.push(l.label);
  }
  const absent = days.filter((d) => d.status === 'absent');
  const unpaidLeave = [...leaveBy.entries()].filter(([, x]) => x.unpaid > 0);
  const unpaidDays = r2(unpaidLeave.reduce((a, [, x]) => a + Math.min(1, x.unpaid), 0));

  let wage = 0;
  if (monthly) {
    // เข้า/ออกกลางรอบ = ค่าจ้างต่อวัน × จำนวนวันตามปฏิทินที่เป็นพนักงาน (ไม่เกินครึ่งเดือน)
    const half = r2((p.salary ?? 0) / 2);
    const base = fullPeriod ? half : r2(Math.min(half, rate * days.length));
    if (base) items.push({ kind: 'earning', code: 'salary', label: fullPeriod ? 'เงินเดือน (ครึ่งเดือน)' : `เงินเดือน ${days.length} วัน (เข้า/ออกกลางรอบ)`, amount: base });
    wage = base;
    if (absent.length) items.push({ kind: 'deduction', code: 'absent', label: `ขาดงาน ${absent.length} วัน × ${rate}`, amount: r2(absent.length * rate), note: absent.map((d) => d.date).join(', ') });
    if (unpaidDays > 0) items.push({ kind: 'deduction', code: 'unpaid_leave', label: `ลาไม่ได้ค่าจ้าง ${unpaidDays} วัน × ${rate}`, amount: r2(unpaidDays * rate), note: unpaidLeave.map(([d, x]) => `${d} ${x.labels.join('+')} ${x.unpaid}`).join(', ') });
    wage = r2(wage - absent.length * rate - unpaidDays * rate);
  } else {
    // รายวัน: วันที่มาทำงาน (วันทำงาน) + วันหยุดบริษัท + ส่วนที่ได้ค่าจ้างของวันลา · ก่อนเปิดใช้ลงเวลา (before) = นับว่ามา (ข้อมูลอยู่ระบบเดิม)
    let n = 0;
    const before: string[] = [];
    for (const d of days) {
      const lv = leaveBy.get(d.date);
      if (d.holiday) { n += 1; continue; }
      if (!d.workday) continue;
      if (d.status === 'before') { n += 1; before.push(d.date); continue; }
      if (d.worked) { n += lv ? Math.max(0, 1 - lv.paid - lv.unpaid) + lv.paid : 1; continue; }
      if (lv) n += Math.min(1, lv.paid);
    }
    n = r2(n);
    if (before.length) warnings.push(`${before.length} วันก่อนเปิดใช้ลงเวลา นับว่ามาทำงาน — ตรวจกับสมุดเดิม`);
    if (n) items.push({ kind: 'earning', code: 'wage', label: `ค่าแรง ${n} วัน × ${rate}`, amount: r2(n * rate) });
    wage = r2(n * rate);
  }

  // เบี้ยขยัน
  const diligence = (() => {
    const appr = p.diligence.approvedOn;
    if (!appr || appr > p.periodTo) return { amount: 0, reason: 'ยังไม่อนุมัติเบี้ยขยันครั้งแรก' };
    if (!fullPeriod) return { amount: 0, reason: 'เข้า/ออกกลางรอบ' };
    if (absent.length) return { amount: 0, reason: `ขาด ${absent.length} วัน` };
    const lates = days.filter((d) => d.lateMinutes > 0);
    const big = lates.filter((d) => d.lateMinutes > p.lateBucketMinutes);
    if (big.length) return { amount: 0, reason: `สายเกิน ${p.lateBucketMinutes} นาที ${big.length} ครั้ง` };
    if (lates.length >= s.lateMinorMaxCount) return { amount: 0, reason: `สาย ${lates.length} ครั้ง (ครบ ${s.lateMinorMaxCount})` };
    const pen = p.leavePenaltyDates.filter(inPeriod);
    if (pen.length) return { amount: 0, reason: `ลาเกินสิทธิ์รวม ${pen.length} วัน` };
    const mins = lates.reduce((a, d) => a + d.lateMinutes, 0);
    return { amount: Math.max(0, s.diligenceAmount - mins * s.latePerMinute), reason: mins ? `สาย ${mins} นาที × ${s.latePerMinute}` : null };
  })();
  if (diligence.amount > 0) items.push({ kind: 'earning', code: 'diligence', label: 'เบี้ยขยัน', amount: diligence.amount, note: diligence.reason ?? undefined });

  const drv = p.driverDays.filter((d) => inPeriod(d.date));
  const drvSum = r2(drv.reduce((a, d) => a + d.amount, 0));
  if (drvSum) items.push({ kind: 'earning', code: 'driver', label: `เบี้ยเลี้ยงส่งของ ${drv.length} วัน`, amount: drvSum, note: drv.map((d) => `${d.date} ${d.detail}`).join(', ') });

  const er = (p.earlyReturnDays || []).filter((d) => inPeriod(d.date));
  const erSum = r2(er.reduce((a, d) => a + d.amount, 0));
  if (erSum) items.push({ kind: 'earning', code: 'early_return', label: `เบี้ยกลับเร็ว ${er.length} วัน (${er.reduce((a, d) => a + d.minutes, 0)} นาที)`, amount: erSum, note: er.map((d) => `${d.date} ${d.detail}`).join(', ') });

  if (p.bonus && p.bonus.amount > 0) items.push({ kind: 'earning', code: 'bonus', label: `โบนัส ${p.bonus.round}`, amount: r2(p.bonus.amount) });
  if (p.bonus && p.bonus.payback > 0) items.push({ kind: 'earning', code: 'leave_payback', label: `คืนวันลาที่ไม่ได้ใช้ ${p.bonus.paybackDays} วัน`, amount: r2(p.bonus.payback) });

  for (const m of p.manual) items.push({ ...m, amount: r2(m.amount), manual: true });
  const manualWage = r2(p.manual.filter((m) => m.kind === 'earning' && m.code === 'holiday_work').reduce((a, m) => a + m.amount, 0));

  // ประกันสังคม (รอบสิ้นเดือน): ค่าจ้างทั้งเดือน = รอบ 1 + รอบนี้ (ไม่รวมเบี้ยขยัน/เบี้ยเลี้ยง/โบนัส)
  if (p.half === 2 && p.ssoEnrolled) {
    const thisWage = Math.max(0, wage + manualWage);
    if (p.ssoOtherHalfWage === null) warnings.push('ยังไม่มีรอบ 1 ของเดือนนี้ — ฐานประกันสังคมถือว่ารอบ 1 เท่ารอบนี้');
    const month = r2(thisWage + (p.ssoOtherHalfWage ?? thisWage));
    const base = Math.min(s.ssoBaseMax, Math.max(s.ssoBaseMin, month));
    const amt = Math.round(base * s.ssoRate);
    if (amt > 0) items.push({ kind: 'deduction', code: 'sso', label: `ประกันสังคม ${s.ssoRate * 100}% (ฐาน ${base})`, amount: amt, note: `ค่าจ้างทั้งเดือน ${month}` });
  }

  // เบิกล่วงหน้า/เงินกู้ — หักจากยอดคงเหลือหลังรายการอื่น (ไม่ให้ติดลบ ส่วนที่หักไม่ได้ค้างไว้รอบถัดไป)
  let room = r2(items.reduce((a, i) => a + (i.kind === 'earning' ? i.amount : -i.amount), 0));
  for (const a of p.advances) {
    const want = r2(a.kind === 'advance' ? a.remaining : Math.min(a.remaining, a.installment ?? a.remaining));
    const take = r2(Math.max(0, Math.min(want, room)));
    if (take < want) warnings.push(`${a.label}: หักได้ ${take} จาก ${want} (ยอดไม่พอ ค้างรอบถัดไป)`);
    if (take > 0) {
      items.push({ kind: 'deduction', code: a.kind, label: a.label, amount: take, ref: a.id });
      room = r2(room - take);
    }
  }

  const earnings = r2(items.filter((i) => i.kind === 'earning').reduce((a, i) => a + i.amount, 0));
  const deductions = r2(items.filter((i) => i.kind === 'deduction').reduce((a, i) => a + i.amount, 0));
  const net = r2(earnings - deductions);
  if (net < 0) warnings.push('ยอดสุทธิติดลบ — ตรวจรายการหัก');
  return { rate, wage: r2(Math.max(0, wage + manualWage)), items, earnings, deductions, net, diligence, warnings, absentDays: absent.length, unpaidLeaveDays: unpaidDays, fullPeriod };
}

// เบี้ยเลี้ยงคนขับต่อวัน (VAL-0024): ต่อเที่ยว = ต่อสาย ÷ จำนวนคนในรถ · วันเดียวหลายเที่ยว = ได้เที่ยวที่มากที่สุดครั้งเดียว
export function driverDaily(perRoute: number, trips: { date: string; people: number; label: string }[]) {
  const best = new Map<string, { amount: number; detail: string }>();
  for (const t of trips) {
    const amount = r2(perRoute / Math.max(1, t.people));
    const cur = best.get(t.date);
    if (!cur || amount > cur.amount) best.set(t.date, { amount, detail: `${t.label} ${t.people} คน` });
  }
  return [...best.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, x]) => ({ date, ...x }));
}
