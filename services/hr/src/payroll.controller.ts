// HR ช่วงที่ 5 เงินเดือน (VAL-0022 R21-S1–S13, VAL-0023, VAL-0024) — แบบ: workspace docs/design/HR-DESIGN-v1.md §11
// ข้อมูลเงินเดือนรายคน (pay_profile) + เปลี่ยนบัญชีรับเงินต้องให้อีกคนอนุมัติ · เบิกล่วงหน้า/เงินกู้ (พนักงานขอเอง พี่แจ็คอนุมัติ)
// รอบเงินเดือน: สร้าง (เดือน + รอบ 1/2) → คำนวณ (คิดใหม่ได้ รายการที่ใส่เองคงอยู่) → อนุมัติ (แก้ไม่ได้) → จ่ายแล้ว (ถาวร)
// ไฟล์: สรุป CSV, รายชื่อโอน (TTB หลายคน — รูปแบบชั่วคราวจนได้ไฟล์ตัวอย่าง), รายชื่อรับเงินสด, ประกันสังคม (รอบ 2) · พนักงานดูสลิปตัวเอง
import { Body, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Put, Query, Res } from '@nestjs/common';
import { Actor, can, Can, CurrentActor } from './common/auth';
import { audit } from './common/audit';
import { need, optStr, str } from './common/http';
import { PrismaService } from './common/prisma.service';
import { Prisma } from '../generated/prisma';
import { ServiceConfig } from './config';
import { attendanceRows } from './attendance.controller';
import { computeRound as computeBonusRound } from './bonus.controller';
import { leaveLabel } from './leave.controller';
import { bkkDate, bkkTime, eachDate, isoWeekday, leaveYear } from './rules';
import { computePay, DEFAULT_PAY, driverDaily, LeaveUse, PayDay, PayItem, PaySettings, payPeriod, r2, roundName, splitPaidLeave } from './payroll-rules';
import { dateOnly, settingsOf, svcToken } from './setup.controller';
import { earlyReturnDaily } from './transport-rules';
import { latestCheckins } from './transport.controller';

const isUuid = (s: unknown) => typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
const dstr = (d: Date) => d.toISOString().slice(0, 10);
const D = (s: string) => new Date(`${s}T00:00:00Z`);
const n = (v: any) => (v === null || v === undefined ? 0 : Number(v));
const found = <T>(x: T | null | undefined, what: string): T => {
  if (!x) throw new NotFoundException(`ไม่พบ${what}`);
  return x;
};
const addMonths = (date: string, m: number) => {
  const [y, mo, d] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, mo - 1 + m, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  return `${t.toISOString().slice(0, 7)}-${String(Math.min(d, last)).padStart(2, '0')}`;
};

// ธนาคาร → รหัส 3 หลัก + ชื่อตามรายการธนาคารในไฟล์ ttb Excel Convert (ชีต Transaction ช่อง Payee Bank = "011: ttb Bank")
export const BANKS: Record<string, { code: string; name: string; ttb: string }> = {
  TTB: { code: '011', name: 'ทีทีบี', ttb: '011: ttb Bank' }, BBL: { code: '002', name: 'กรุงเทพ', ttb: '002: Bangkok Bank' }, KBANK: { code: '004', name: 'กสิกรไทย', ttb: '004: KASIKORNBANK' },
  KTB: { code: '006', name: 'กรุงไทย', ttb: '006: KRUNG THAI BANK' }, SCB: { code: '014', name: 'ไทยพาณิชย์', ttb: '014: Siam Commercial Bank' }, BAY: { code: '025', name: 'กรุงศรีอยุธยา', ttb: '025: Bank of Ayuthaya' },
  CIMB: { code: '022', name: 'ซีไอเอ็มบี', ttb: '022: CIMB THAI' }, UOB: { code: '024', name: 'ยูโอบี', ttb: '024: UOB (Thailand)' }, GSB: { code: '030', name: 'ออมสิน', ttb: '030: Government Saving Bank' },
  GHB: { code: '033', name: 'อาคารสงเคราะห์', ttb: '033: Government Housing Bank' }, BAAC: { code: '034', name: 'ธ.ก.ส.', ttb: '034: BANK FOR AGRICULTURE AND AGRICULTURAL' }, TISCO: { code: '067', name: 'ทิสโก้', ttb: '067: TISCO BANK' },
  KKP: { code: '069', name: 'เกียรตินาคินภัทร', ttb: '069: KIATNAKIN BANK' }, ICBC: { code: '070', name: 'ไอซีบีซี', ttb: '070: ICBC Industrial and Commercial Bank of China' }, LHB: { code: '073', name: 'แลนด์ แอนด์ เฮ้าส์', ttb: '073: Land and House' },
};

// แยกคำนำหน้า/ชื่อ/สกุล จากชื่อที่แสดง (ไฟล์ประกันสังคมแยก 3 ช่อง) — ไม่มีคำนำหน้า = ว่าง (เตือน)
const TITLES = ['นางสาว', 'นาง', 'นาย', 'น.ส.', 'Miss', 'Mrs.', 'Mr.', 'Ms.'];
export function splitThaiName(full: string) {
  let s = String(full || '').trim().replace(/\s+/g, ' ');
  let title = '';
  for (const t of TITLES) if (s.startsWith(t)) { title = t === 'น.ส.' ? 'นางสาว' : t; s = s.slice(t.length).trim(); break; }
  const i = s.indexOf(' ');
  return { title, first: i < 0 ? s : s.slice(0, i), last: i < 0 ? '' : s.slice(i + 1) };
}

export async function paySettingsOf(db: any): Promise<PaySettings> {
  const row = await db.appSetting.findUnique({ where: { key: 'hr_pay' } });
  return { ...DEFAULT_PAY, ...((row?.value as any) || {}) };
}

const roundOut = (r: any) => ({ ...r, periodFrom: dstr(r.periodFrom), periodTo: dstr(r.periodTo), payDate: dstr(r.payDate) });
const lineOut = (l: any) => ({ ...l, wage: n(l.wage), earnings: n(l.earnings), deductions: n(l.deductions), net: n(l.net), manual: (l.manual || []).map((m: any) => ({ ...m, amount: n(m.amount) })) });
const profileOut = (p: any) => (p ? { ...p, salary: p.salary === null ? null : n(p.salary), dailyWage: p.dailyWage === null ? null : n(p.dailyWage), diligenceApprovedOn: p.diligenceApprovedOn ? dstr(p.diligenceApprovedOn) : null, diligenceSnooze: p.diligenceSnooze ? dstr(p.diligenceSnooze) : null } : null);
const advOut = (a: any) => ({ ...a, amount: n(a.amount), installment: a.installment === null ? null : n(a.installment) });

// ยอดที่หักไปแล้วต่อคำขอเบิก/กู้ (จากรอบที่อนุมัติ/จ่ายแล้ว ยกเว้นรอบ exceptRound)
async function advanceTaken(db: any, employeeIds: string[], exceptRound?: string) {
  const lines = await db.payLine.findMany({ where: { employeeId: { in: employeeIds }, round: { status: { in: ['approved', 'paid'] }, ...(exceptRound ? { id: { not: exceptRound } } : {}) } }, select: { items: true } });
  const taken = new Map<string, number>();
  for (const l of lines) for (const i of (l.items as any[]) || []) if ((i.code === 'advance' || i.code === 'loan') && i.ref) taken.set(i.ref, r2((taken.get(i.ref) ?? 0) + n(i.amount)));
  return taken;
}

// งานคนขับจากระบบเดิม (core fleet-feed trips) — คนในรถ = driver_users
async function coreTrips(config: ServiceConfig, from: string, to: string) {
  if (!config.peers.core) return { trips: null as any[] | null, error: 'ไม่ได้ตั้ง core ใน PEER_URLS — ไม่คิดเบี้ยเลี้ยงคนขับ' };
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 15000);
    const r = await fetch(`${config.peers.core}/api/report/fleet-feed?part=trips&from=${from}&to=${to}`, { headers: { authorization: `Bearer ${svcToken(config.jwtSecret)}` }, signal: ctl.signal }).finally(() => clearTimeout(t));
    if (!r.ok) return { trips: null, error: `อ่านงานคนขับจากระบบเดิมไม่ได้ (${r.status}) — ไม่คิดเบี้ยเลี้ยงคนขับ` };
    const j = await r.json();
    return { trips: Array.isArray(j) ? j : [], error: null };
  } catch {
    return { trips: null, error: 'ต่อระบบเดิมไม่ได้ — ไม่คิดเบี้ยเลี้ยงคนขับ' };
  }
}

// คิดเงินเดือนของรอบ (ไม่บันทึก)
export async function computePayRound(db: PrismaService, config: ServiceConfig, round: any, employeeIds?: string[]) {
  const from = dstr(round.periodFrom), to = dstr(round.periodTo);
  const today = bkkDate(new Date());
  const upto = to < today ? to : today;
  const roundWarnings: string[] = [];
  if (upto < to) roundWarnings.push(`ยังไม่สิ้นรอบ — นับขาด/มาทำงานถึง ${upto}`);
  const emps = await db.employee.findMany({
    where: {
      ...(employeeIds ? { id: { in: employeeIds } } : {}),
      OR: [{ startDate: null }, { startDate: { lte: D(to) } }],
      AND: [{ OR: [{ resignedOn: null }, { resignedOn: { gte: D(from) } }] }],
    },
    include: { department: true, position: { include: { schedule: true } }, schedule: true, payProfile: true },
    orderBy: { displayName: 'asc' },
  });
  if (!emps.length) return { rows: [] as any[], warnings: roundWarnings };
  const ids = emps.map((e) => e.id);
  const hr = await settingsOf(db);
  const ps = await paySettingsOf(db);
  const defSchedule = hr.defaultScheduleId ? await db.workSchedule.findUnique({ where: { id: hr.defaultScheduleId } }) : null;
  const holidayRows = await db.holiday.findMany({ where: { date: { gte: D(from), lte: D(to) } } });
  const holidays = new Map(holidayRows.map((h) => [dstr(h.date), { name: h.name, mult: n(h.payMultiplier) }]));
  const att = upto >= from ? await attendanceRows(db, emps, from, upto) : [];
  const attBy = new Map<string, any>(att.map((r: any) => [`${r.employee.id}|${r.date}`, r]));

  // ใบลาอนุมัติที่ทับรอบ + ใช้ไปก่อนรอบในปีของประเภทนั้น (แบ่งได้/ไม่ได้ค่าจ้าง)
  const leaves = await db.leaveRequest.findMany({
    where: { employeeId: { in: ids }, status: 'approved', startDate: { lte: D(to) }, endDate: { gte: D(from) } },
    include: { leaveType: true },
  });
  const typeIds = [...new Set(leaves.map((l) => l.leaveTypeId))];
  const prior = typeIds.length ? await db.leaveRequest.findMany({ where: { employeeId: { in: ids }, leaveTypeId: { in: typeIds }, status: 'approved', startDate: { lt: D(from) } }, select: { employeeId: true, leaveTypeId: true, startDate: true, days: true } }) : [];

  // สิทธิ์ลารวม (VAL-0023) จากรอบโบนัสที่ทับรอบเงินเดือน — วันลาเกินสิทธิ์ = เสียเบี้ยขยัน
  const bonusRounds = await db.bonusRound.findMany({ where: { periodFrom: { lte: D(to) }, periodTo: { gte: D(from) } } });
  const penalty = new Map<string, string[]>();
  if (!bonusRounds.length) roundWarnings.push('ไม่มีรอบโบนัสครอบช่วงนี้ — ยังไม่ตรวจลาเกินสิทธิ์รวม 6 วันสำหรับเบี้ยขยัน');
  for (const br of bonusRounds) {
    for (const x of await computeBonusRound(db, br, ids)) {
      const ds = x.calc.deductDates.filter((d: any) => d.reasons.some((r: string) => r !== 'ขาด')).map((d: any) => d.date);
      penalty.set(x.employee.id, [...(penalty.get(x.employee.id) || []), ...ds]);
    }
  }
  // โบนัส + เงินคืนวันลา: รอบโบนัสที่ล็อกแล้วและวันจ่ายอยู่ในรอบนี้
  const bonusPay = await db.bonusRound.findMany({ where: { payDate: { gte: D(from), lte: D(to) } }, include: { lines: { where: { employeeId: { in: ids } } } } });
  for (const b of bonusPay.filter((x) => x.status !== 'locked')) roundWarnings.push(`รอบโบนัส "${b.name}" วันจ่ายอยู่ในรอบนี้แต่ยังไม่ล็อก — ยังไม่รวมโบนัส`);

  // เบี้ยเลี้ยงคนขับ
  const { trips, error } = await coreTrips(config, from, to);
  if (error) roundWarnings.push(error);
  const tripsBy = new Map<string, { date: string; people: number; label: string }[]>();
  for (const t of trips || []) {
    const people = Array.isArray(t.drivers) ? t.drivers.filter((d: any) => d && d.userId) : [];
    const at = t.startDate || t.createdAt;
    if (!at || !people.length) continue;
    const date = bkkDate(new Date(at));
    for (const d of people) {
      const emp = emps.find((e) => e.coreUserId === String(d.userId));
      if (!emp) continue;
      (tripsBy.get(emp.id) ?? tripsBy.set(emp.id, []).get(emp.id)!).push({ date, people: people.length, label: 'ออกส่ง' });
    }
  }
  // เบี้ยกลับเร็ว (R23-D1): เที่ยวต่อคน (ยอดต่อคัน/รอบ + สาย) + เช็กอินกลับถึงร้านล่าสุดของวัน — ไปสองคนได้คนละเต็ม
  const erTrips = new Map<string, { date: string; total: number; label: string }[]>();
  for (const t of trips || []) {
    const at = t.startDate || t.createdAt;
    if (!at) continue;
    const date = bkkDate(new Date(at));
    const label = (Array.isArray(t.lines) ? t.lines.map((l: any) => l?.name).filter(Boolean) : []).join(', ') || 'ออกส่ง';
    for (const d of Array.isArray(t.drivers) ? t.drivers : []) {
      const emp = d && emps.find((e) => e.coreUserId === String(d.userId));
      if (emp) (erTrips.get(emp.id) ?? erTrips.set(emp.id, []).get(emp.id)!).push({ date, total: Number(t.totalPrice) || 0, label });
    }
  }
  const checkinsBy = new Map<string, { date: string; time: string }[]>();
  for (const c of await latestCheckins(db, ids, from, to)) (checkinsBy.get(c.employeeId) ?? checkinsBy.set(c.employeeId, []).get(c.employeeId)!).push({ date: dstr(c.workDate), time: bkkTime(c.at) });
  const erSettings = { perMinute: ps.earlyReturnPerMinute, until: ps.earlyReturnUntil, minTotal: ps.earlyReturnMinTotal };

  const advances = await db.payAdvance.findMany({ where: { employeeId: { in: ids }, status: 'approved' }, orderBy: { decidedAt: 'asc' } });
  const taken = await advanceTaken(db, ids, round.id);
  const otherHalf = round.half === 2 ? await db.payLine.findMany({ where: { employeeId: { in: ids }, round: { month: round.month, half: 1 } }, select: { employeeId: true, wage: true } }) : [];
  const existing = await db.payLine.findMany({ where: { roundId: round.id, employeeId: { in: ids } }, include: { manual: { orderBy: { createdAt: 'asc' } } } });

  const rows: any[] = [];
  for (const e of emps) {
    const sch: any = e.schedule || e.position?.schedule || defSchedule;
    const empFirst = e.startDate ? dstr(e.startDate) : bkkDate(e.createdAt);
    const empLast = e.resignedOn ? dstr(e.resignedOn) : null;
    const lo = empFirst > from ? empFirst : from;
    const hi = empLast && empLast < to ? empLast : to;
    const days: PayDay[] = [];
    for (const date of lo <= hi ? eachDate(lo, hi) : []) {
      const h = holidays.get(date);
      const workday = !h && !!sch && sch.workDays.includes(isoWeekday(date));
      const r = attBy.get(`${e.id}|${date}`);
      if (r) days.push({ date, status: r.status, workday: r.workday, holiday: !!r.holiday, worked: !!r.firstIn, lateMinutes: r.lateMinutes || 0 });
      else if (date <= upto) days.push({ date, status: hr.attendanceStart && date < hr.attendanceStart ? 'before' : 'off', workday, holiday: !!h, worked: false, lateMinutes: 0 });
      else days.push({ date, status: 'future', workday, holiday: !!h, worked: false, lateMinutes: 0 });
    }
    // วันลาต่อวัน
    const uses: LeaveUse[] = [];
    const before: Record<string, number> = {};
    for (const l of leaves.filter((x) => x.employeeId === e.id)) {
      const yp = leaveYear(l.leaveType.yearBasis, e.startDate ? dstr(e.startDate) : null, from);
      if (before[l.leaveTypeId] === undefined)
        before[l.leaveTypeId] = r2(prior.filter((p) => p.employeeId === e.id && p.leaveTypeId === l.leaveTypeId && dstr(p.startDate) >= yp.from).reduce((a, p) => a + n(p.days), 0));
      const s = dstr(l.startDate), t = dstr(l.endDate);
      const base = { typeId: l.leaveTypeId, paid: l.leaveType.paid, paidDays: l.leaveType.paidDaysPerYear === null ? null : n(l.leaveType.paidDaysPerYear), label: leaveLabel(l as any) };
      if (l.unit !== 'full') uses.push({ ...base, date: s, use: n(l.days) });
      else for (const d of eachDate(s, t)) if (!holidays.has(d) && (!sch || sch.workDays.includes(isoWeekday(d)))) uses.push({ ...base, date: d, use: 1 });
    }
    const split = splitPaidLeave(uses, before).filter((u) => u.date >= from && u.date <= to);
    const prof = e.payProfile;
    const bl = bonusPay.filter((b) => b.status === 'locked').map((b) => ({ b, l: b.lines.find((x) => x.employeeId === e.id) })).find((x) => x.l);
    const bonus = bl ? (() => {
      const left = n((bl.l!.detail as any)?.pool?.left);
      const payback = bl.l!.eligible && left > 0 ? r2(left * n(bl.b.dailyRate)) : 0;
      return { amount: n(bl.l!.amount), payback, paybackDays: payback ? left : 0, round: bl.b.name };
    })() : null;
    const advs = advances.filter((a) => a.employeeId === e.id).map((a) => ({ id: a.id, kind: a.kind as 'advance' | 'loan', remaining: r2(n(a.amount) - (taken.get(a.id) ?? 0)), installment: a.installment === null ? null : n(a.installment), label: `${a.kind === 'loan' ? 'ผ่อนเงินกู้' : 'หักเงินเบิกล่วงหน้า'} (${n(a.amount).toLocaleString('th-TH')})` })).filter((a) => a.remaining > 0);
    const ex = existing.find((x) => x.employeeId === e.id);
    const manual: PayItem[] = (ex?.manual || []).map((m) => ({ kind: m.kind as any, code: m.code, label: m.label, amount: n(m.amount), id: m.id, note: m.reason }));
    const oh = otherHalf.find((x) => x.employeeId === e.id);
    const c = computePay(ps, {
      employmentType: e.employmentType === 'daily' ? 'daily' : 'monthly',
      salary: prof?.salary === null || prof?.salary === undefined ? null : n(prof.salary),
      dailyWage: prof?.dailyWage === null || prof?.dailyWage === undefined ? null : n(prof.dailyWage),
      half: round.half,
      periodFrom: from,
      periodTo: to,
      employedFrom: e.startDate ? dstr(e.startDate) : null,
      employedTo: empLast,
      days,
      leaves: split.map((u) => ({ date: u.date, paidUse: u.paidUse, unpaidUse: u.unpaidUse, label: u.label })),
      leavePenaltyDates: penalty.get(e.id) || [],
      lateBucketMinutes: hr.lateBucketMinutes,
      diligence: { approvedOn: prof?.diligenceApprovedOn ? dstr(prof.diligenceApprovedOn) : null },
      driverDays: driverDaily(ps.driverPerRoute, tripsBy.get(e.id) || []),
      earlyReturnDays: earlyReturnDaily(erSettings, checkinsBy.get(e.id) || [], erTrips.get(e.id) || [], new Map(att.filter((r: any) => r.employee.id === e.id && r.lastOut).map((r: any) => [r.date, bkkTime(r.lastOut)]))),
      bonus,
      advances: advs,
      ssoEnrolled: prof ? prof.ssoEnrolled : true,
      ssoOtherHalfWage: oh ? n(oh.wage) : null,
      manual,
    });
    const warnings = [...c.warnings];
    const payMethod = prof?.payMethod || 'cash';
    if (payMethod === 'transfer' && !prof?.bankAccountNo) warnings.push('ไม่มีบัญชีรับเงิน');
    const holidayWork = days.filter((d) => d.holiday && d.worked).map((d) => ({ date: d.date, name: holidays.get(d.date)?.name, multiplier: holidays.get(d.date)?.mult ?? 1, suggest: r2(c.rate * (holidays.get(d.date)?.mult ?? 1)) }));
    if (holidayWork.length) warnings.push(`มาทำวันหยุดบริษัท ${holidayWork.length} วัน — ถ้าอนุมัติแล้ว ใส่รายการ "มาทำวันหยุด"`);
    rows.push({
      employee: e,
      payMethod,
      bank: payMethod === 'transfer' && prof?.bankAccountNo ? { code: prof.bankCode, accountNo: prof.bankAccountNo, accountName: prof.bankAccountName } : null,
      calc: c,
      detail: {
        rate: c.rate,
        diligence: c.diligence,
        absentDays: c.absentDays,
        unpaidLeaveDays: c.unpaidLeaveDays,
        late: days.filter((d) => d.lateMinutes > 0).map((d) => ({ date: d.date, minutes: d.lateMinutes })),
        leaves: split.map((u) => ({ date: u.date, label: u.label, paid: u.paidUse, unpaid: u.unpaidUse })),
        leavePenaltyDates: (penalty.get(e.id) || []).filter((d) => d >= from && d <= to),
        holidayWork,
        warnings,
        countedTo: upto,
      },
    });
  }
  return { rows, warnings: roundWarnings };
}

@Controller()
export class PayrollController {
  constructor(private prisma: PrismaService, private config: ServiceConfig) {}

  // ---------- ค่าตั้ง ----------
  @Get('pay/settings')
  @Can('hr.pay.view')
  async settings() {
    return { ...(await paySettingsOf(this.prisma)), banks: BANKS };
  }

  @Put('pay/settings')
  @Can('hr.pay.manage')
  async putSettings(@Body() b: any, @CurrentActor() a: Actor) {
    const cur = await paySettingsOf(this.prisma);
    const next: any = { ...cur };
    const rules: [keyof PaySettings, number, number, boolean][] = [
      ['diligenceAmount', 0, 100000, false], ['latePerMinute', 0, 1000, false], ['lateMinorMaxCount', 1, 31, true], ['daysPerMonth', 1, 31, true],
      ['ssoRate', 0, 0.2, false], ['ssoBaseMin', 0, 1000000, false], ['ssoBaseMax', 0, 1000000, false], ['driverPerRoute', 0, 100000, false], ['diligenceAlertMonths', 0, 24, true],
      ['earlyReturnPerMinute', 0, 100, false], ['earlyReturnMinTotal', 0, 100000000, false],
    ];
    for (const [k, min, max, int] of rules) {
      if (b?.[k] === undefined) continue;
      const v = Number(b[k]);
      need(Number.isFinite(v) && v >= min && v <= max && (!int || Number.isInteger(v)), `${k} ไม่ถูกต้อง`);
      next[k] = v;
    }
    if (b?.earlyReturnUntil !== undefined) {
      need(typeof b.earlyReturnUntil === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(b.earlyReturnUntil), 'earlyReturnUntil ต้องเป็น HH:mm');
      next.earlyReturnUntil = b.earlyReturnUntil;
    }
    need(next.ssoBaseMin <= next.ssoBaseMax, 'ฐานประกันสังคมต่ำสุดต้องไม่เกินสูงสุด');
    await this.prisma.$transaction(async (tx) => {
      await tx.appSetting.upsert({ where: { key: 'hr_pay' }, create: { key: 'hr_pay', value: next, updatedBy: a.username }, update: { value: next, updatedBy: a.username } });
      await audit(tx, a.username, 'PAY_SETTING', 'hr_pay', 'แก้ค่าตั้งเงินเดือน', { before: cur, after: next });
    });
    return next;
  }

  // ---------- ข้อมูลเงินเดือนรายคน ----------
  @Get('pay/profiles')
  @Can('hr.pay.view')
  async profiles(@CurrentActor() a: Actor) {
    const emps = await this.prisma.employee.findMany({ where: { status: 'active' }, include: { department: true, payProfile: true }, orderBy: { displayName: 'asc' } });
    const pending = await this.prisma.payBankChange.findMany({ where: { status: 'pending' }, orderBy: { createdAt: 'asc' } });
    await this.prisma.$transaction((tx) => audit(tx, a.username, 'PAY_VIEW', 'profiles', 'เปิดดูข้อมูลเงินเดือนพนักงาน'));
    const ps = await paySettingsOf(this.prisma);
    const today = bkkDate(new Date());
    return emps.map((e) => ({
      employee: { id: e.id, username: e.username, displayName: e.displayName, nickname: e.nickname, department: e.department?.name ?? null, employmentType: e.employmentType, startDate: e.startDate ? dstr(e.startDate) : null, socialSecurityNo: e.socialSecurityNo },
      profile: profileOut(e.payProfile),
      diligenceDue: !e.payProfile?.diligenceApprovedOn && !!e.startDate && addMonths(dstr(e.startDate), ps.diligenceAlertMonths) <= today && (!e.payProfile?.diligenceSnooze || dstr(e.payProfile.diligenceSnooze) < today),
      pendingBankChange: pending.find((p) => p.employeeId === e.id) ?? null,
    }));
  }

  private async emp(id: string) {
    need(isUuid(id), 'พนักงานไม่ถูกต้อง');
    return found(await this.prisma.employee.findUnique({ where: { id }, include: { payProfile: true } }), 'พนักงาน');
  }

  @Put('pay/profiles/:employeeId')
  @Can('hr.pay.manage')
  async putProfile(@Param('employeeId') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const e = await this.emp(id);
    const d: any = {};
    for (const [k, label] of [['salary', 'เงินเดือน'], ['dailyWage', 'ค่าแรงรายวัน']] as const) {
      if (b?.[k] === undefined) continue;
      if (b[k] === null || b[k] === '') { d[k] = null; continue; }
      const v = Number(b[k]);
      need(Number.isFinite(v) && v >= 0 && v <= 10000000 && Math.round(v * 100) === v * 100, `${label} ไม่ถูกต้อง`);
      d[k] = v;
    }
    if (b?.ssoEnrolled !== undefined) d.ssoEnrolled = b.ssoEnrolled !== false;
    need(Object.keys(d).length, 'ไม่มีข้อมูลที่แก้');
    const reason = str(b?.reason, 'เหตุผล', 300);
    return this.prisma.$transaction(async (tx) => {
      const before = e.payProfile ? profileOut(e.payProfile) : null;
      const p = await tx.payProfile.upsert({ where: { employeeId: id }, create: { employeeId: id, payMethod: 'cash', ...d, updatedBy: a.username }, update: { ...d, updatedBy: a.username } });
      await audit(tx, a.username, 'PAY_PROFILE', id, `แก้ข้อมูลเงินเดือน ${e.displayName}`, { before: before && { salary: before.salary, dailyWage: before.dailyWage, ssoEnrolled: before.ssoEnrolled }, after: d, reason });
      return profileOut(p);
    });
  }

  // เปลี่ยนบัญชีรับเงิน / วิธีรับเงิน — ต้องให้อีกคนอนุมัติ (HR-DESIGN §2)
  @Post('pay/bank-changes')
  @Can('hr.pay.manage')
  async requestBank(@Body() b: any, @CurrentActor() a: Actor) {
    const e = await this.emp(String(b?.employeeId || ''));
    const payMethod = b?.payMethod === 'cash' ? 'cash' : 'transfer';
    const d: any = { payMethod, bankCode: null, bankAccountNo: null, bankAccountName: null };
    if (payMethod === 'transfer') {
      need(BANKS[String(b?.bankCode)], 'เลือกธนาคาร');
      d.bankCode = String(b.bankCode);
      d.bankAccountNo = String(b?.bankAccountNo ?? '').replace(/[\s-]/g, '');
      need(/^\d{6,20}$/.test(d.bankAccountNo), 'เลขที่บัญชีเป็นตัวเลข 6–20 หลัก');
      d.bankAccountName = str(b?.bankAccountName, 'ชื่อบัญชี', 200);
    }
    const reason = str(b?.reason, 'เหตุผล', 300);
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(hashtext('hr_bank_' || $1))`, e.id);
      need(!(await tx.payBankChange.findFirst({ where: { employeeId: e.id, status: 'pending' } })), 'มีคำขอเปลี่ยนบัญชีที่รออนุมัติอยู่แล้ว — ยกเลิกก่อน');
      const r = await tx.payBankChange.create({ data: { employeeId: e.id, ...d, reason, requestedBy: a.username } });
      await audit(tx, a.username, 'PAY_BANK', r.id, `ขอเปลี่ยนบัญชีรับเงิน ${e.displayName}`, { payMethod, bankCode: d.bankCode, last4: d.bankAccountNo?.slice(-4) ?? null, reason });
      return r;
    });
  }

  private async bankChange(id: string) {
    need(isUuid(id), 'คำขอไม่ถูกต้อง');
    const r = found(await this.prisma.payBankChange.findUnique({ where: { id }, include: { employee: true } }), 'คำขอ');
    need(r.status === 'pending', 'คำขอนี้ปิดแล้ว');
    return r;
  }

  @Post('pay/bank-changes/:id/approve')
  @Can('hr.pay.approve')
  async approveBank(@Param('id') id: string, @CurrentActor() a: Actor) {
    const r = await this.bankChange(id);
    need(r.requestedBy !== a.username, 'อนุมัติคำขอของตัวเองไม่ได้ — ให้อีกคนอนุมัติ');
    return this.prisma.$transaction(async (tx) => {
      const x = await tx.payBankChange.update({ where: { id }, data: { status: 'approved', decidedBy: a.username, decidedAt: new Date() } });
      const d = { payMethod: r.payMethod, bankCode: r.bankCode, bankAccountNo: r.bankAccountNo, bankAccountName: r.bankAccountName };
      await tx.payProfile.upsert({ where: { employeeId: r.employeeId }, create: { employeeId: r.employeeId, ...d, updatedBy: a.username }, update: { ...d, updatedBy: a.username } });
      await audit(tx, a.username, 'PAY_BANK', id, `อนุมัติเปลี่ยนบัญชีรับเงิน ${r.employee.displayName}`, { payMethod: r.payMethod, bankCode: r.bankCode, last4: r.bankAccountNo?.slice(-4) ?? null });
      return x;
    });
  }

  @Post('pay/bank-changes/:id/reject')
  @Can('hr.pay.approve')
  async rejectBank(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const r = await this.bankChange(id);
    need(r.requestedBy !== a.username, 'ตัดสินคำขอของตัวเองไม่ได้ — ยกเลิกแทน');
    const note = str(b?.note, 'เหตุผล', 300);
    return this.prisma.$transaction(async (tx) => {
      const x = await tx.payBankChange.update({ where: { id }, data: { status: 'rejected', decidedBy: a.username, decidedAt: new Date(), decisionNote: note } });
      await audit(tx, a.username, 'PAY_BANK', id, `ไม่อนุมัติเปลี่ยนบัญชี ${r.employee.displayName}`, { note });
      return x;
    });
  }

  @Post('pay/bank-changes/:id/cancel')
  @Can('hr.pay.manage')
  async cancelBank(@Param('id') id: string, @CurrentActor() a: Actor) {
    const r = await this.bankChange(id);
    need(r.requestedBy === a.username || can(a, 'hr.pay.approve'), 'ยกเลิกได้เฉพาะคนขอ');
    return this.prisma.$transaction(async (tx) => {
      const x = await tx.payBankChange.update({ where: { id }, data: { status: 'cancelled', decidedAt: new Date() } });
      await audit(tx, a.username, 'PAY_BANK', id, `ยกเลิกคำขอเปลี่ยนบัญชี ${r.employee.displayName}`);
      return x;
    });
  }

  // เบี้ยขยันครั้งแรก (R21-S2, VAL-0024): อนุมัติ = ได้ตั้งแต่รอบที่วันนี้อยู่ ไม่ย้อนหลัง · เลื่อน = เตือนอีกครั้งหลังวันที่
  @Post('pay/profiles/:employeeId/diligence')
  @Can('hr.pay.approve')
  async diligence(@Param('employeeId') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const e = await this.emp(id);
    const today = bkkDate(new Date());
    const action = String(b?.action || '');
    need(['approve', 'snooze', 'revoke'].includes(action), 'action ต้องเป็น approve | snooze | revoke');
    const d: any =
      action === 'approve' ? { diligenceApprovedOn: D(today), diligenceApprovedBy: a.username, diligenceSnooze: null }
      : action === 'snooze' ? { diligenceSnooze: dateOnly(b?.until || addMonths(today, 1), 'เตือนอีกครั้งวันที่') }
      : { diligenceApprovedOn: null, diligenceApprovedBy: null };
    if (action === 'approve') need(!e.payProfile?.diligenceApprovedOn, 'อนุมัติเบี้ยขยันแล้ว');
    const reason = action === 'approve' ? optStr(b?.reason, 300) : str(b?.reason, 'เหตุผล', 300);
    return this.prisma.$transaction(async (tx) => {
      const p = await tx.payProfile.upsert({ where: { employeeId: id }, create: { employeeId: id, payMethod: 'cash', ...d, updatedBy: a.username }, update: { ...d, updatedBy: a.username } });
      await audit(tx, a.username, 'PAY_DILIGENCE', id, `${action === 'approve' ? 'อนุมัติเบี้ยขยันครั้งแรก' : action === 'snooze' ? 'เลื่อนอนุมัติเบี้ยขยัน' : 'ยกเลิกเบี้ยขยัน'} ${e.displayName}`, { reason, until: d.diligenceSnooze ? dstr(d.diligenceSnooze) : undefined });
      return profileOut(p);
    });
  }

  // ---------- เบิกล่วงหน้า / เงินกู้ ----------
  private parseAdvance(b: any) {
    const kind = b?.kind === 'loan' ? 'loan' : 'advance';
    const amount = Number(b?.amount);
    need(Number.isFinite(amount) && amount > 0 && amount <= 1000000 && Math.round(amount * 100) === amount * 100, 'จำนวนเงินไม่ถูกต้อง');
    let installment: number | null = null;
    if (kind === 'loan') {
      installment = Number(b?.installment);
      need(Number.isFinite(installment) && installment > 0 && installment <= amount && Math.round(installment * 100) === installment * 100, 'ผ่อนงวดละ ต้องมากกว่า 0 และไม่เกินยอดกู้');
    }
    return { kind, amount, installment, reason: str(b?.reason, 'เหตุผล', 500) };
  }

  @Get('me/advances')
  @Can('hr.leave')
  async myAdvances(@CurrentActor() a: Actor) {
    const e = await this.prisma.employee.findUnique({ where: { username: a.username } });
    if (!e) throw new ForbiddenException('ยังไม่มีทะเบียนพนักงาน');
    const rows = await this.prisma.payAdvance.findMany({ where: { employeeId: e.id }, orderBy: { createdAt: 'desc' }, take: 50 });
    const taken = await advanceTaken(this.prisma, [e.id]);
    return rows.map((r) => ({ ...advOut(r), paid: taken.get(r.id) ?? 0, remaining: r.status === 'approved' ? r2(n(r.amount) - (taken.get(r.id) ?? 0)) : null }));
  }

  @Post('me/advances')
  @Can('hr.leave')
  async requestAdvance(@Body() b: any, @CurrentActor() a: Actor) {
    const e = await this.prisma.employee.findUnique({ where: { username: a.username } });
    if (!e || e.status !== 'active') throw new ForbiddenException('ยังไม่มีทะเบียนพนักงาน');
    const d = this.parseAdvance(b);
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.payAdvance.create({ data: { employeeId: e.id, ...d, requestedBy: a.username } });
      await audit(tx, a.username, 'PAY_ADVANCE', r.id, `ขอ${d.kind === 'loan' ? 'กู้' : 'เบิกล่วงหน้า'} ${d.amount}`, d);
      return advOut(r);
    });
  }

  @Post('me/advances/:id/cancel')
  @Can('hr.leave')
  async cancelMine(@Param('id') id: string, @CurrentActor() a: Actor) {
    need(isUuid(id), 'คำขอไม่ถูกต้อง');
    const r = found(await this.prisma.payAdvance.findUnique({ where: { id } }), 'คำขอ');
    need(r.requestedBy === a.username, 'ยกเลิกได้เฉพาะคำขอของตัวเอง');
    need(r.status === 'pending', 'คำขอนี้ปิดแล้ว');
    return this.prisma.$transaction(async (tx) => {
      const x = await tx.payAdvance.update({ where: { id }, data: { status: 'cancelled', decidedAt: new Date() } });
      await audit(tx, a.username, 'PAY_ADVANCE', id, 'ยกเลิกคำขอเบิก/กู้');
      return advOut(x);
    });
  }

  @Get('pay/advances')
  @Can('hr.pay.view')
  async advances(@Query('status') status?: string) {
    const rows = await this.prisma.payAdvance.findMany({ where: status ? { status } : {}, include: { employee: { select: { id: true, displayName: true, nickname: true } } }, orderBy: { createdAt: 'desc' }, take: 300 });
    const taken = await advanceTaken(this.prisma, [...new Set(rows.map((r) => r.employeeId))]);
    return rows.map((r) => ({ ...advOut(r), paid: taken.get(r.id) ?? 0, remaining: r.status === 'approved' ? r2(n(r.amount) - (taken.get(r.id) ?? 0)) : null }));
  }

  // HR ขอแทนพนักงาน
  @Post('pay/advances')
  @Can('hr.pay.manage')
  async createAdvance(@Body() b: any, @CurrentActor() a: Actor) {
    const e = await this.emp(String(b?.employeeId || ''));
    const d = this.parseAdvance(b);
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.payAdvance.create({ data: { employeeId: e.id, ...d, requestedBy: a.username } });
      await audit(tx, a.username, 'PAY_ADVANCE', r.id, `ขอ${d.kind === 'loan' ? 'กู้' : 'เบิกล่วงหน้า'}แทน ${e.displayName} ${d.amount}`, d);
      return advOut(r);
    });
  }

  @Post('pay/advances/:id/:act')
  @Can('hr.pay.approve')
  async decideAdvance(@Param('id') id: string, @Param('act') act: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(act === 'approve' || act === 'reject', 'ไม่รู้จักคำสั่ง');
    need(isUuid(id), 'คำขอไม่ถูกต้อง');
    const r = found(await this.prisma.payAdvance.findUnique({ where: { id }, include: { employee: true } }), 'คำขอ');
    need(r.status === 'pending', 'คำขอนี้ปิดแล้ว');
    need(r.employee.username !== a.username, 'อนุมัติคำขอของตัวเองไม่ได้');
    const note = act === 'reject' ? str(b?.note, 'เหตุผล', 500) : optStr(b?.note, 500);
    return this.prisma.$transaction(async (tx) => {
      const x = await tx.payAdvance.update({ where: { id }, data: { status: act === 'approve' ? 'approved' : 'rejected', decidedBy: a.username, decidedAt: new Date(), decisionNote: note } });
      await audit(tx, a.username, 'PAY_ADVANCE', id, `${act === 'approve' ? 'อนุมัติ' : 'ไม่อนุมัติ'}${r.kind === 'loan' ? 'เงินกู้' : 'เบิกล่วงหน้า'} ${r.employee.displayName} ${n(r.amount)}`, { note });
      return advOut(x);
    });
  }

  // ---------- รอบเงินเดือน ----------
  private async round(id: string) {
    need(isUuid(id), 'รอบไม่ถูกต้อง');
    return found(await this.prisma.payRound.findUnique({ where: { id } }), 'รอบเงินเดือน');
  }

  @Get('pay/rounds')
  @Can('hr.pay.view')
  async rounds() {
    const rows = await this.prisma.payRound.findMany({ orderBy: [{ month: 'desc' }, { half: 'desc' }], take: 48 });
    const sums = await this.prisma.payLine.groupBy({ by: ['roundId'], _sum: { net: true }, _count: { _all: true } });
    const last = rows[0];
    const next = last ? (last.half === 1 ? { month: last.month, half: 2 } : { month: addMonths(`${last.month}-01`, 1).slice(0, 7), half: 1 }) : { month: bkkDate(new Date()).slice(0, 7), half: Number(bkkDate(new Date()).slice(8)) > 15 ? 2 : 1 };
    return { next, rows: rows.map((r) => ({ ...roundOut(r), people: sums.find((s) => s.roundId === r.id)?._count._all ?? 0, total: n(sums.find((s) => s.roundId === r.id)?._sum.net) })) };
  }

  @Post('pay/rounds')
  @Can('hr.pay.manage')
  async create(@Body() b: any, @CurrentActor() a: Actor) {
    const month = String(b?.month || '');
    need(/^\d{4}-(0[1-9]|1[0-2])$/.test(month), 'เดือนต้องเป็น YYYY-MM');
    const half = Number(b?.half);
    need(half === 1 || half === 2, 'รอบต้องเป็น 1 หรือ 2');
    const hs = await this.prisma.holiday.findMany({ where: { date: { gte: D(`${month}-01`), lt: D(addMonths(`${month}-01`, 1)) } } });
    const p = payPeriod(month, half, new Set(hs.map((h) => dstr(h.date))));
    const payDate = b?.payDate ? dateOnly(b.payDate, 'วันจ่าย') : D(p.payDate);
    need(dstr(payDate) >= p.from && dstr(payDate) <= addMonths(p.to, 1), 'วันจ่ายต้องอยู่ระหว่างวันเริ่มรอบถึง 1 เดือนหลังสิ้นรอบ');
    return this.prisma.$transaction(async (tx) => {
      need(!(await tx.payRound.findFirst({ where: { month, half } })), 'มีรอบนี้แล้ว');
      const r = await tx.payRound.create({ data: { name: roundName(month, half), month, half, periodFrom: D(p.from), periodTo: D(p.to), payDate, note: optStr(b?.note, 500), createdBy: a.username } });
      await audit(tx, a.username, 'PAY_ROUND', r.id, `สร้างรอบ ${r.name}`, { from: p.from, to: p.to, payDate: dstr(payDate) });
      return roundOut(r);
    });
  }

  @Patch('pay/rounds/:id')
  @Can('hr.pay.manage')
  async update(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const r = await this.round(id);
    need(r.status === 'draft', 'รอบที่อนุมัติแล้วแก้ไม่ได้ — เปิดรอบก่อน');
    const d: any = {};
    if (b?.payDate !== undefined) d.payDate = dateOnly(b.payDate, 'วันจ่าย');
    if (b?.note !== undefined) d.note = optStr(b.note, 500);
    return this.prisma.$transaction(async (tx) => {
      const x = await tx.payRound.update({ where: { id }, data: d });
      await audit(tx, a.username, 'PAY_ROUND', id, `แก้รอบ ${r.name}`, { payDate: d.payDate ? dstr(d.payDate) : undefined, note: d.note });
      return roundOut(x);
    });
  }

  @Delete('pay/rounds/:id')
  @Can('hr.pay.manage')
  async remove(@Param('id') id: string, @CurrentActor() a: Actor) {
    const r = await this.round(id);
    need(r.status === 'draft', 'ลบได้เฉพาะรอบที่ยังไม่อนุมัติ');
    await this.prisma.$transaction(async (tx) => {
      await tx.payRound.delete({ where: { id } });
      await audit(tx, a.username, 'PAY_ROUND', id, `ลบรอบ ${r.name}`);
    });
    return { ok: true };
  }

  @Get('pay/rounds/:id')
  @Can('hr.pay.view')
  async get(@Param('id') id: string) {
    const r = await this.round(id);
    const lines = await this.prisma.payLine.findMany({ where: { roundId: id }, include: { manual: { orderBy: { createdAt: 'asc' } } }, orderBy: [{ department: 'asc' }, { displayName: 'asc' }] });
    const history = await this.prisma.auditLog.findMany({ where: { entity: { in: ['PAY_ROUND', 'PAY_LINE'] }, OR: [{ entityRef: id }, { entityRef: { in: lines.map((l) => l.id) } }] }, orderBy: { at: 'desc' }, take: 100, select: { at: true, actor: true, action: true, detail: true } });
    const out = lines.map(lineOut);
    return {
      round: roundOut(r),
      lines: out,
      totals: {
        earnings: r2(out.reduce((s, l) => s + l.earnings, 0)),
        deductions: r2(out.reduce((s, l) => s + l.deductions, 0)),
        net: r2(out.reduce((s, l) => s + l.net, 0)),
        transfer: r2(out.filter((l) => l.payMethod === 'transfer').reduce((s, l) => s + l.net, 0)),
        cash: r2(out.filter((l) => l.payMethod === 'cash').reduce((s, l) => s + l.net, 0)),
      },
      history,
    };
  }

  @Post('pay/rounds/:id/calculate')
  @Can('hr.pay.manage')
  async calculate(@Param('id') id: string, @CurrentActor() a: Actor) {
    const r = await this.round(id);
    need(r.status === 'draft', 'รอบที่อนุมัติแล้วคำนวณใหม่ไม่ได้');
    const { rows, warnings } = await computePayRound(this.prisma, this.config, r);
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(hashtext('hr_pay_' || $1))`, id);
      const cur = await tx.payRound.findUnique({ where: { id } });
      need(cur?.status === 'draft', 'รอบถูกอนุมัติระหว่างคำนวณ');
      await tx.payLine.deleteMany({ where: { roundId: id, employeeId: { notIn: rows.map((x) => x.employee.id) } } });
      for (const x of rows) {
        const data = {
          displayName: x.employee.displayName,
          department: x.employee.department?.name ?? null,
          employmentType: x.employee.employmentType,
          payMethod: x.payMethod,
          bank: x.bank ?? Prisma.DbNull,
          wage: x.calc.wage,
          earnings: x.calc.earnings,
          deductions: x.calc.deductions,
          net: x.calc.net,
          items: x.calc.items,
          detail: x.detail,
        };
        await tx.payLine.upsert({ where: { roundId_employeeId: { roundId: id, employeeId: x.employee.id } }, create: { roundId: id, employeeId: x.employee.id, ...data }, update: data });
      }
      await tx.payRound.update({ where: { id }, data: { calculatedAt: new Date(), calculatedBy: a.username, warnings } });
      await audit(tx, a.username, 'PAY_ROUND', id, `คำนวณ ${r.name} (${rows.length} คน)`, { net: r2(rows.reduce((s, x) => s + x.calc.net, 0)), warnings });
    });
    return this.get(id);
  }

  // รายการที่ใส่เอง (ภาษีหัก ณ ที่จ่าย, มาทำวันหยุดที่อนุมัติ, อื่น ๆ) → คำนวณแถวนั้นใหม่
  @Post('pay/lines/:id/items')
  @Can('hr.pay.manage')
  async addItem(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(id), 'รายการไม่ถูกต้อง');
    const l = found(await this.prisma.payLine.findUnique({ where: { id }, include: { round: true } }), 'แถวเงินเดือน');
    need(l.round.status === 'draft', 'รอบที่อนุมัติแล้วแก้ไม่ได้');
    const code = String(b?.code || 'other');
    need(['wht', 'holiday_work', 'other'].includes(code), 'ชนิดรายการไม่ถูกต้อง');
    const kind = code === 'wht' ? 'deduction' : code === 'holiday_work' ? 'earning' : b?.kind === 'deduction' ? 'deduction' : 'earning';
    const amount = Number(b?.amount);
    need(Number.isFinite(amount) && amount > 0 && amount <= 1000000 && Math.round(amount * 100) === amount * 100, 'จำนวนเงินไม่ถูกต้อง');
    const label = code === 'wht' ? 'ภาษีหัก ณ ที่จ่าย' : code === 'holiday_work' ? str(b?.label || 'มาทำวันหยุด', 'รายการ', 200) : str(b?.label, 'รายการ', 200);
    const reason = str(b?.reason, 'เหตุผล', 300);
    const m = await this.prisma.$transaction(async (tx) => {
      const x = await tx.payManualItem.create({ data: { lineId: id, kind, code, label, amount, reason, by: a.username } });
      await audit(tx, a.username, 'PAY_LINE', id, `เพิ่มรายการ "${label}" ${kind === 'earning' ? '+' : '−'}${amount} ${l.displayName}`, { reason });
      return x;
    });
    await this.recalcLine(l.round, l.employeeId, a);
    return { ...m, amount: n(m.amount) };
  }

  @Delete('pay/items/:id')
  @Can('hr.pay.manage')
  async removeItem(@Param('id') id: string, @CurrentActor() a: Actor) {
    need(isUuid(id), 'รายการไม่ถูกต้อง');
    const m = found(await this.prisma.payManualItem.findUnique({ where: { id }, include: { line: { include: { round: true } } } }), 'รายการ');
    need(m.line.round.status === 'draft', 'รอบที่อนุมัติแล้วแก้ไม่ได้');
    await this.prisma.$transaction(async (tx) => {
      await tx.payManualItem.delete({ where: { id } });
      await audit(tx, a.username, 'PAY_LINE', m.lineId, `ลบรายการ "${m.label}" ${n(m.amount)} ${m.line.displayName}`);
    });
    await this.recalcLine(m.line.round, m.line.employeeId, a);
    return { ok: true };
  }

  private async recalcLine(round: any, employeeId: string, a: Actor) {
    const { rows } = await computePayRound(this.prisma, this.config, round, [employeeId]);
    const x = rows[0];
    if (!x) return;
    await this.prisma.payLine.update({
      where: { roundId_employeeId: { roundId: round.id, employeeId } },
      data: { payMethod: x.payMethod, bank: x.bank ?? Prisma.DbNull, wage: x.calc.wage, earnings: x.calc.earnings, deductions: x.calc.deductions, net: x.calc.net, items: x.calc.items, detail: x.detail },
    });
  }

  @Post('pay/rounds/:id/approve')
  @Can('hr.pay.approve')
  async approve(@Param('id') id: string, @CurrentActor() a: Actor) {
    const r = await this.round(id);
    need(r.status === 'draft', 'รอบนี้อนุมัติแล้ว');
    need(r.calculatedAt, 'ยังไม่ได้คำนวณ');
    const lines = await this.prisma.payLine.findMany({ where: { roundId: id } });
    need(lines.length, 'ไม่มีพนักงานในรอบ');
    const neg = lines.filter((l) => n(l.net) < 0);
    need(!neg.length, `ยอดสุทธิติดลบ: ${neg.map((l) => l.displayName).join(', ')}`);
    const noBank = lines.filter((l) => l.payMethod === 'transfer' && !l.bank);
    need(!noBank.length, `ไม่มีบัญชีรับเงิน: ${noBank.map((l) => l.displayName).join(', ')}`);
    return this.prisma.$transaction(async (tx) => {
      const x = await tx.payRound.update({ where: { id }, data: { status: 'approved', approvedAt: new Date(), approvedBy: a.username } });
      await audit(tx, a.username, 'PAY_ROUND', id, `อนุมัติ ${r.name}`, { net: r2(lines.reduce((s, l) => s + n(l.net), 0)), people: lines.length });
      return roundOut(x);
    });
  }

  @Post('pay/rounds/:id/reopen')
  @Can('hr.pay.approve')
  async reopen(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const r = await this.round(id);
    need(r.status === 'approved', 'เปิดได้เฉพาะรอบที่อนุมัติแล้วแต่ยังไม่จ่าย');
    const reason = str(b?.reason, 'เหตุผล', 300);
    return this.prisma.$transaction(async (tx) => {
      const x = await tx.payRound.update({ where: { id }, data: { status: 'draft', approvedAt: null, approvedBy: null } });
      await audit(tx, a.username, 'PAY_ROUND', id, `เปิด ${r.name} กลับมาแก้`, { reason });
      return roundOut(x);
    });
  }

  @Post('pay/rounds/:id/paid')
  @Can('hr.pay.approve')
  async paid(@Param('id') id: string, @CurrentActor() a: Actor) {
    const r = await this.round(id);
    need(r.status === 'approved', 'ต้องอนุมัติก่อน');
    return this.prisma.$transaction(async (tx) => {
      const x = await tx.payRound.update({ where: { id }, data: { status: 'paid', paidAt: new Date(), paidBy: a.username } });
      await audit(tx, a.username, 'PAY_ROUND', id, `บันทึกจ่ายแล้ว ${r.name}`);
      return roundOut(x);
    });
  }

  // ---------- ไฟล์ ----------
  @Get('pay/rounds/:id/export/:kind')
  @Can('hr.pay.view')
  async exportFile(@Param('id') id: string, @Param('kind') kind: string, @CurrentActor() a: Actor, @Res() res: any) {
    need(['summary', 'bank', 'cash', 'sso'].includes(kind), 'ไม่รู้จักไฟล์');
    const { round, lines } = await this.get(id);
    if (kind === 'bank' || kind === 'cash') need(round.status !== 'draft', 'ไฟล์โอน/รายชื่อรับเงินสด ออกได้หลังอนุมัติ');
    if (kind === 'sso') need(round.half === 2, 'ประกันสังคมหักรอบสิ้นเดือน (รอบ 2)');
    const q = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const out: string[] = [];
    const ls = lines as any[];
    if (kind === 'summary') {
      out.push(['ชื่อ', 'แผนก', 'ประเภท', 'วิธีรับเงิน', 'ค่าจ้าง', 'รวมรับ', 'รวมหัก', 'สุทธิ', 'รายการ', 'หมายเหตุ'].map(q).join(','));
      for (const l of ls) out.push([l.displayName, l.department, l.employmentType === 'daily' ? 'รายวัน' : 'รายเดือน', l.payMethod === 'cash' ? 'เงินสด' : 'โอน', l.wage, l.earnings, l.deductions, l.net, (l.items || []).map((i: any) => `${i.kind === 'earning' ? '+' : '−'}${i.label} ${i.amount}`).join(' / '), (l.detail?.warnings || []).join(' / ')].map(q).join(','));
    } else if (kind === 'bank') {
      // ตามไฟล์ ttb Excel Convert (VAL-0025): คอลัมน์ตรงกับชีต Transaction ช่อง B–Y — เปิดไฟล์นี้ เลือกตั้งแต่แถว 2 ทั้งหมด แล้ววางที่ช่อง B5
      // B Payee Name · C Amount · D–N ว่าง · O Payee A/C · P Payee Bank ("011: ttb Bank") · Q–X ว่าง · Y Charge on (OUR)
      const blank = (k: number) => Array(k).fill('');
      out.push(['Payee Name', 'Amount', 'Payment Ref.', 'Doc. Required', '', 'Taxable Amt.', 'Description', 'Tax Rate', 'Tax Amount', 'Taxable Amt.', 'Description', 'Tax Rate', 'Tax Amount', 'Payee A/C', 'Payee Bank', 'Mail to Name', 'Payee Address', 'Delivery Method', 'Pick Up Br.', 'Advise Mode', 'Fax Number', 'Email', 'Mobile No.', 'Charge on'].map(q).join(','));
      for (const l of ls.filter((x) => x.payMethod === 'transfer' && x.net > 0)) {
        const bk = BANKS[l.bank?.code];
        out.push([q(l.bank?.accountName || l.displayName), l.net.toFixed(2), ...blank(11).map(q), `="${String(l.bank?.accountNo ?? '').replace(/\D/g, '')}"`, q(bk?.ttb ?? l.bank?.code ?? ''), ...blank(8).map(q), q('OUR')].join(','));
      }
    } else if (kind === 'cash') {
      out.push(['ลำดับ', 'ชื่อ', 'แผนก', 'จำนวนเงิน', 'ลายมือชื่อผู้รับ', 'วันที่รับ'].map(q).join(','));
      ls.filter((l) => l.payMethod === 'cash' && l.net > 0).forEach((l, i) => out.push([i + 1, l.displayName, l.department, l.net.toFixed(2), '', ''].map(q).join(',')));
    } else {
      // ตามไฟล์ประกันสังคมที่บัญชีใช้ (VAL-0025): เลขบัตรประชาชน 13 หลัก · คำนำหน้า · ชื่อ · สกุล · ค่าจ้าง (ทั้งเดือน) · เงินสมทบ
      const emps = await this.prisma.employee.findMany({ where: { id: { in: ls.map((l) => l.employeeId) } }, select: { id: true, socialSecurityNo: true } });
      out.push(['เลขบัตรประชาชน', 'คำนำหน้า', 'ชื่อ', 'สกุล', 'ค่าจ้าง', 'เงินสมทบ'].map(q).join(','));
      for (const l of ls) {
        const s = (l.items || []).find((i: any) => i.code === 'sso');
        if (!s) continue;
        const nm = splitThaiName(l.displayName);
        const idNo = String(emps.find((e) => e.id === l.employeeId)?.socialSecurityNo ?? '').replace(/\D/g, '');
        const wage = Number(/ค่าจ้างทั้งเดือน ([\d.]+)/.exec(s.note || '')?.[1] ?? /ฐาน ([\d.]+)/.exec(s.label)?.[1] ?? 0);
        out.push([`="${idNo ? idNo.padStart(13, '0') : ''}"`, q(nm.title), q(nm.first), q(nm.last), wage.toFixed(2), Number(s.amount).toFixed(2)].join(','));
      }
    }
    await this.prisma.$transaction((tx) => audit(tx, a.username, 'EXPORT', id, `ส่งออก ${kind} ${round.name}`));
    res.setHeader('content-type', 'text/csv; charset=utf-8');
    res.setHeader('content-disposition', `attachment; filename="pay-${round.month}-${round.half}-${kind}.csv"`);
    res.send('\ufeff' + out.join('\r\n'));
  }

  // ---------- สลิปของฉัน (R21-S12) ----------
  @Get('me/payslips')
  @Can('hr.leave')
  async myPayslips(@CurrentActor() a: Actor) {
    const e = await this.prisma.employee.findUnique({ where: { username: a.username } });
    if (!e) throw new ForbiddenException('ยังไม่มีทะเบียนพนักงาน');
    const lines = await this.prisma.payLine.findMany({ where: { employeeId: e.id, round: { status: { in: ['approved', 'paid'] } } }, include: { round: true }, orderBy: { round: { periodFrom: 'desc' } }, take: 24 });
    return lines.map(({ round, bank, ...l }) => ({ round: roundOut(round), line: { ...lineOut(l), bank: bank ? { code: (bank as any).code, last4: String((bank as any).accountNo || '').slice(-4) } : null } }));
  }
}

// ใช้ใน alerts: คนที่ครบเวลาอนุมัติเบี้ยขยันครั้งแรก
export async function diligenceDueCount(db: any) {
  const ps = await paySettingsOf(db);
  const today = bkkDate(new Date());
  const emps = await db.employee.findMany({ where: { status: 'active', startDate: { not: null } }, include: { payProfile: true } });
  return emps.filter((e: any) => !e.payProfile?.diligenceApprovedOn && addMonths(dstr(e.startDate), ps.diligenceAlertMonths) <= today && (!e.payProfile?.diligenceSnooze || dstr(e.payProfile.diligenceSnooze) < today)).length;
}
