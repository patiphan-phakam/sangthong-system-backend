// HR ช่วงที่ 3 โบนัสประจำปี (VAL-0013 H-15/H-16, VAL-0017 R15-H9, VAL-0018 R18-H3)
// รอบโบนัส = ช่วงนับ (ตรุษจีนถึงตรุษจีน — HR ตั้งวันเองทุกปี) + วันจ่าย + อัตรา → "คำนวณ" เก็บผลรายคน (ปรับเพิ่ม/ลดได้พร้อมเหตุผล) → "ล็อก" = ยอดสุดท้าย แก้ไม่ได้ (trigger)
// พนักงานเห็นยอดของตัวเอง: รอบที่ล็อกแล้ว + ประมาณการของรอบที่ยังไม่ล็อก (คิดสด ไม่บันทึก)
import { Body, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Query, Res } from '@nestjs/common';
import { Actor, Can, CurrentActor } from './common/auth';
import { audit } from './common/audit';
import { need, optStr, str } from './common/http';
import { PrismaService } from './common/prisma.service';
import { attendanceRows } from './attendance.controller';
import { computeBonus, LeaveDay } from './bonus-rules';
import { holidayMap } from './holiday.controller';
import { leaveBalances, leaveLabel } from './leave.controller';
import { bkkDate, eachDate, isoWeekday } from './rules';
import { dateOnly, settingsOf } from './setup.controller';

const isUuid = (s: unknown) => typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
const dstr = (d: Date) => d.toISOString().slice(0, 10);
const n = (v: any) => (v === null || v === undefined ? 0 : Number(v));
const DEFAULTS = { dailyRate: 360, fullDays: 30, warningDays: 1, poolDays: 6, poolRequireYears: 1 }; // สิทธิ์ลารวม 6 วัน ครบ 1 ปี (VAL-0023)

function found<T>(x: T | null | undefined, what: string): T {
  if (!x) throw new NotFoundException(`ไม่พบ${what}`);
  return x;
}
const roundOut = (r: any) => ({ ...r, periodFrom: dstr(r.periodFrom), periodTo: dstr(r.periodTo), payDate: dstr(r.payDate), dailyRate: n(r.dailyRate), poolDays: n(r.poolDays) });
const lineOut = (l: any) => ({ ...l, gross: n(l.gross), deduction: n(l.deduction), base: n(l.base), adjust: n(l.adjust), amount: n(l.amount) });

// คิดโบนัสของรอบ (ทุกคนที่เป็นพนักงานในช่วง หรือเฉพาะ employeeIds) — ไม่บันทึก
export async function computeRound(db: PrismaService, round: any, employeeIds?: string[]) {
  const from = dstr(round.periodFrom), to = dstr(round.periodTo), payDate = dstr(round.payDate);
  const today = bkkDate(new Date());
  const upto = to < today ? to : today; // วันที่ยังไม่ถึงไม่มีขาด
  const emps = await db.employee.findMany({
    where: {
      ...(employeeIds ? { id: { in: employeeIds } } : {}),
      OR: [{ startDate: null }, { startDate: { lte: new Date(`${to}T00:00:00Z`) } }],
      AND: [{ OR: [{ resignedOn: null }, { resignedOn: { gte: new Date(`${from}T00:00:00Z`) } }] }],
    },
    include: { department: true, position: { include: { schedule: true } }, schedule: true },
    orderBy: { displayName: 'asc' },
  });
  if (!emps.length) return [];
  const ids = emps.map((e) => e.id);
  const settings = await settingsOf(db);
  const defSchedule = settings.defaultScheduleId ? await db.workSchedule.findUnique({ where: { id: settings.defaultScheduleId } }) : null;
  const holidays = await holidayMap(db, from, to);
  const days = upto >= from ? await attendanceRows(db, emps, from, upto) : [];
  const absent = new Map<string, string[]>();
  for (const r of days) if (r.status === 'absent') (absent.get(r.employee.id) ?? absent.set(r.employee.id, []).get(r.employee.id)!).push(r.date);
  const [leaves, pending, warnings] = await Promise.all([
    db.leaveRequest.findMany({
      where: { employeeId: { in: ids }, status: 'approved', leaveType: { OR: [{ inPool: true }, { deductBonus: true }] }, startDate: { lte: new Date(`${to}T00:00:00Z`) }, endDate: { gte: new Date(`${from}T00:00:00Z`) } },
      include: { leaveType: { select: { name: true, inPool: true, deductBonus: true } } },
    }),
    db.leaveRequest.groupBy({ by: ['employeeId'], where: { employeeId: { in: ids }, status: 'pending', startDate: { lte: new Date(`${to}T00:00:00Z`) }, endDate: { gte: new Date(`${from}T00:00:00Z`) } }, _count: { _all: true } }),
    db.warningNotice.findMany({ where: { employeeId: { in: ids }, voidedAt: null, date: { gte: new Date(`${from}T00:00:00Z`), lte: new Date(`${to}T00:00:00Z`) } }, orderBy: { date: 'asc' } }),
  ]);
  const out: any[] = [];
  for (const e of emps) {
    const sch: any = e.schedule || e.position?.schedule || defSchedule;
    const leaveDates: LeaveDay[] = [];
    for (const l of leaves.filter((x) => x.employeeId === e.id)) {
      const label = leaveLabel(l);
      const pool = l.leaveType.inPool, deduct = l.leaveType.deductBonus;
      const s = dstr(l.startDate), t = dstr(l.endDate);
      // ครึ่งวัน/รายชั่วโมง: ใช้สิทธิ์ตามจริง แต่ถ้าถูกหัก = หักเต็มวัน (VAL-0023)
      if (l.unit !== 'full') leaveDates.push({ date: s, label, use: n(l.days), pool, deduct });
      else for (const d of eachDate(s > from ? s : from, t < to ? t : to)) if (!holidays.has(d) && (!sch || sch.workDays.includes(isoWeekday(d)))) leaveDates.push({ date: d, label, use: 1, pool, deduct });
    }
    const ws = warnings.filter((w) => w.employeeId === e.id).map((w) => ({ date: dstr(w.date), subject: w.subject }));
    const c = computeBonus(
      { periodFrom: from, periodTo: to, payDate, dailyRate: n(round.dailyRate), fullDays: round.fullDays, warningDays: round.warningDays, poolDays: n(round.poolDays), poolRequireYears: round.poolRequireYears },
      { startDate: e.startDate ? dstr(e.startDate) : null, resignedOn: e.resignedOn ? dstr(e.resignedOn) : null, absentDates: absent.get(e.id) || [], leaveDates, warnings: ws },
    );
    // พักร้อนคงเหลือ ณ วันจ่าย — แสดงประกอบ (ตัดยอดจ่ายเงินพร้อมโบนัส R18-H3; คิดเป็นเงินในช่วงเงินเดือน)
    const vac = (await leaveBalances(db, e, payDate < today ? payDate : today)).find((b: any) => b.leaveType.code === 'vacation');
    out.push({
      employee: e,
      calc: c,
      detail: {
        deductDates: c.deductDates,
        warnings: ws.filter((w) => w.date >= from && w.date <= to),
        pendingLeaves: pending.find((p) => p.employeeId === e.id)?._count._all ?? 0,
        vacationRemaining: vac ? vac.remaining : null,
        pool: c.pool, // สิทธิ์ลารวม: ใช้ / เกิน / เหลือ (จ่ายคืนเป็นเงิน — อัตรา Q-0376)
        startDate: e.startDate ? dstr(e.startDate) : null,
        resignedOn: e.resignedOn ? dstr(e.resignedOn) : null,
        countedTo: upto,
      },
    });
  }
  return out;
}

@Controller()
export class BonusController {
  constructor(private prisma: PrismaService) {}

  private async round(id: string) {
    need(isUuid(id), 'รอบไม่ถูกต้อง');
    return found(await this.prisma.bonusRound.findUnique({ where: { id } }), 'รอบโบนัส');
  }

  private parseRound(b: any, partial = false) {
    const d: any = {};
    if (!partial || b.name !== undefined) d.name = str(b.name, 'ชื่อรอบ', 120);
    for (const [k, label] of [['periodFrom', 'วันเริ่มนับ'], ['periodTo', 'วันสิ้นสุดนับ'], ['payDate', 'วันจ่าย']] as const) if (!partial || b[k] !== undefined) d[k] = dateOnly(b[k], label);
    for (const [k, min, max, label] of [['dailyRate', 0, 100000, 'อัตราต่อวัน'], ['fullDays', 1, 366, 'จำนวนวันเต็ม'], ['warningDays', 0, 30, 'วันที่หักต่อใบเตือน'], ['poolDays', 0, 60, 'สิทธิ์ลารวม (วัน)'], ['poolRequireYears', 0, 10, 'ครบกี่ปีถึงมีสิทธิ์ลารวม']] as const) {
      if (b[k] === undefined) {
        if (!partial) d[k] = DEFAULTS[k];
        continue;
      }
      const v = Number(b[k]);
      need(Number.isFinite(v) && v >= min && v <= max && (k === 'dailyRate' || k === 'poolDays' ? Math.round(v * 100) === v * 100 : Number.isInteger(v)), `${label} ไม่ถูกต้อง`);
      d[k] = v;
    }
    if (b.note !== undefined) d.note = optStr(b.note, 500);
    return d;
  }

  private checkDates(d: { periodFrom: Date; periodTo: Date; payDate: Date }) {
    need(d.periodFrom <= d.periodTo, 'วันเริ่มนับต้องไม่หลังวันสิ้นสุด');
    need((d.periodTo.getTime() - d.periodFrom.getTime()) / 86400000 <= 400, 'ช่วงนับไม่เกิน 400 วัน');
    need(d.payDate >= d.periodFrom, 'วันจ่ายต้องไม่ก่อนวันเริ่มนับ');
  }

  private async noOverlap(tx: any, d: { periodFrom: Date; periodTo: Date }, exceptId?: string) {
    const o = await tx.bonusRound.findFirst({ where: { ...(exceptId ? { id: { not: exceptId } } : {}), periodFrom: { lte: d.periodTo }, periodTo: { gte: d.periodFrom } } });
    need(!o, `ช่วงนับทับกับรอบ "${o?.name}"`);
  }

  @Get('bonus/rounds')
  @Can('hr.bonus')
  async rounds() {
    const rows = await this.prisma.bonusRound.findMany({ orderBy: { periodFrom: 'desc' } });
    const sums = await this.prisma.bonusLine.groupBy({ by: ['roundId'], _sum: { amount: true }, _count: { _all: true } });
    const eligible = await this.prisma.bonusLine.groupBy({ by: ['roundId'], where: { eligible: true }, _count: { _all: true } });
    const last = rows[0];
    return {
      defaults: DEFAULTS,
      // รอบถัดไปเริ่มวันหลังรอบล่าสุดจบ (ตรุษจีนถึงตรุษจีน)
      suggestFrom: last ? dstr(new Date(last.periodTo.getTime() + 86400000)) : null,
      rows: rows.map((r) => ({ ...roundOut(r), people: sums.find((s) => s.roundId === r.id)?._count._all ?? 0, eligible: eligible.find((s) => s.roundId === r.id)?._count._all ?? 0, total: n(sums.find((s) => s.roundId === r.id)?._sum.amount) })),
    };
  }

  @Post('bonus/rounds')
  @Can('hr.bonus')
  async create(@Body() b: any, @CurrentActor() a: Actor) {
    const d = this.parseRound(b ?? {});
    this.checkDates(d);
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(hashtext('hr_bonus_round'))`);
      await this.noOverlap(tx, d);
      need(!(await tx.bonusRound.findUnique({ where: { name: d.name } })), 'ชื่อรอบซ้ำ');
      const r = await tx.bonusRound.create({ data: { ...d, createdBy: a.username } });
      await audit(tx, a.username, 'BONUS_ROUND', r.id, `สร้างรอบโบนัส ${r.name}`, { ...d });
      return roundOut(r);
    });
  }

  @Patch('bonus/rounds/:id')
  @Can('hr.bonus')
  async update(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const r0 = await this.round(id);
    need(r0.status === 'draft', 'รอบที่ล็อกแล้วแก้ไม่ได้ — เปิดรอบก่อน');
    const d = this.parseRound(b ?? {}, true);
    const merged = { periodFrom: d.periodFrom ?? r0.periodFrom, periodTo: d.periodTo ?? r0.periodTo, payDate: d.payDate ?? r0.payDate };
    this.checkDates(merged);
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(hashtext('hr_bonus_round'))`);
      await this.noOverlap(tx, merged, id);
      const changesCalc = ['periodFrom', 'periodTo', 'payDate', 'dailyRate', 'fullDays', 'warningDays', 'poolDays', 'poolRequireYears'].some((k) => d[k] !== undefined);
      // เปลี่ยนกฎ = ผลที่คำนวณไว้ใช้ไม่ได้ → ล้าง (ยอดปรับ HR หายด้วย ต้องใส่ใหม่)
      if (changesCalc) await tx.bonusLine.deleteMany({ where: { roundId: id } });
      const r = await tx.bonusRound.update({ where: { id }, data: { ...d, ...(changesCalc ? { calculatedAt: null, calculatedBy: null } : {}) } });
      await audit(tx, a.username, 'BONUS_ROUND', id, `แก้รอบโบนัส ${r.name}${changesCalc ? ' (ล้างผลคำนวณ)' : ''}`, d);
      return roundOut(r);
    });
  }

  @Delete('bonus/rounds/:id')
  @Can('hr.bonus')
  async remove(@Param('id') id: string, @CurrentActor() a: Actor) {
    const r = await this.round(id);
    need(r.status === 'draft', 'รอบที่ล็อกแล้วลบไม่ได้');
    await this.prisma.$transaction(async (tx) => {
      await tx.bonusRound.delete({ where: { id } });
      await audit(tx, a.username, 'BONUS_ROUND', id, `ลบรอบโบนัส ${r.name}`);
    });
    return { ok: true };
  }

  @Get('bonus/rounds/:id')
  @Can('hr.bonus')
  async get(@Param('id') id: string) {
    const r = await this.round(id);
    const lines = await this.prisma.bonusLine.findMany({ where: { roundId: id }, orderBy: [{ eligible: 'desc' }, { displayName: 'asc' }] });
    const history = await this.prisma.auditLog.findMany({ where: { entity: { in: ['BONUS_ROUND', 'BONUS_LINE'] }, OR: [{ entityRef: id }, { entityRef: { in: lines.map((l) => l.id) } }] }, orderBy: { at: 'desc' }, take: 100, select: { at: true, actor: true, action: true, detail: true } });
    return { round: roundOut(r), lines: lines.map(lineOut), total: lines.reduce((s, l) => s + n(l.amount), 0), history };
  }

  // คำนวณใหม่ทั้งรอบ (เก็บผล) — ยอดปรับของ HR คงไว้
  @Post('bonus/rounds/:id/calculate')
  @Can('hr.bonus')
  async calculate(@Param('id') id: string, @CurrentActor() a: Actor) {
    const r = await this.round(id);
    need(r.status === 'draft', 'รอบที่ล็อกแล้วคำนวณใหม่ไม่ได้');
    const rows = await computeRound(this.prisma, r);
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(hashtext('hr_bonus_' || $1))`, id);
      const cur = await tx.bonusRound.findUnique({ where: { id } });
      need(cur?.status === 'draft', 'รอบถูกล็อกระหว่างคำนวณ');
      const old = await tx.bonusLine.findMany({ where: { roundId: id } });
      const keep = new Set(rows.map((x) => x.employee.id));
      await tx.bonusLine.deleteMany({ where: { roundId: id, employeeId: { notIn: [...keep] } } });
      for (const x of rows) {
        const o = old.find((l) => l.employeeId === x.employee.id);
        const adj = o ? n(o.adjust) : 0;
        const amount = Math.max(0, Math.round((x.calc.base + adj) * 100) / 100);
        const data = {
          displayName: x.employee.displayName,
          department: x.employee.department?.name ?? null,
          eligible: x.calc.eligible,
          reason: x.calc.reason,
          gross: x.calc.gross,
          deductDays: x.calc.deductDays,
          absentDays: x.calc.absentDays,
          leaveDays: x.calc.leaveDays,
          warningCount: x.calc.warningCount,
          deduction: x.calc.deduction,
          base: x.calc.base,
          amount,
          detail: x.detail,
        };
        await tx.bonusLine.upsert({ where: { roundId_employeeId: { roundId: id, employeeId: x.employee.id } }, create: { roundId: id, employeeId: x.employee.id, ...data }, update: data });
      }
      await tx.bonusRound.update({ where: { id }, data: { calculatedAt: new Date(), calculatedBy: a.username } });
      await audit(tx, a.username, 'BONUS_ROUND', id, `คำนวณโบนัส ${r.name} (${rows.length} คน)`, { total: rows.reduce((s, x) => s + x.calc.base, 0) });
    });
    return this.get(id);
  }

  // ปรับยอดรายคน (บวก/ลบ) ต้องมีเหตุผล · adjust = 0 = ล้าง
  @Patch('bonus/lines/:id')
  @Can('hr.bonus')
  async adjust(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(id), 'รายการไม่ถูกต้อง');
    const l = found(await this.prisma.bonusLine.findUnique({ where: { id }, include: { round: true } }), 'รายการ');
    need(l.round.status === 'draft', 'รอบที่ล็อกแล้วแก้ไม่ได้');
    const adj = Number(b?.adjust);
    need(Number.isFinite(adj) && Math.abs(adj) <= 1000000, 'ยอดปรับไม่ถูกต้อง');
    const value = Math.round(adj * 100) / 100;
    const reason = value === 0 ? null : str(b?.reason, 'เหตุผล', 300);
    return this.prisma.$transaction(async (tx) => {
      const amount = Math.max(0, Math.round((n(l.base) + value) * 100) / 100);
      const row = await tx.bonusLine.update({ where: { id }, data: { adjust: value, adjustReason: reason, amount } });
      await audit(tx, a.username, 'BONUS_LINE', id, `ปรับโบนัส ${l.displayName}: ${n(l.adjust)} → ${value}`, { reason, round: l.round.name });
      return lineOut(row);
    });
  }

  @Post('bonus/rounds/:id/lock')
  @Can('hr.bonus')
  async lock(@Param('id') id: string, @CurrentActor() a: Actor) {
    const r = await this.round(id);
    need(r.status === 'draft', 'รอบนี้ล็อกแล้ว');
    need(r.calculatedAt, 'ยังไม่ได้คำนวณ');
    need(bkkDate(new Date()) > dstr(r.periodTo), 'ยังไม่สิ้นสุดช่วงนับ — ล็อกหลังวันสิ้นสุดนับ');
    return this.prisma.$transaction(async (tx) => {
      const x = await tx.bonusRound.update({ where: { id }, data: { status: 'locked', lockedAt: new Date(), lockedBy: a.username } });
      await audit(tx, a.username, 'BONUS_ROUND', id, `ล็อกรอบโบนัส ${r.name}`);
      return roundOut(x);
    });
  }

  @Post('bonus/rounds/:id/reopen')
  @Can('hr.bonus')
  async reopen(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const r = await this.round(id);
    need(r.status === 'locked', 'รอบนี้ยังไม่ล็อก');
    const reason = str(b?.reason, 'เหตุผล', 300);
    return this.prisma.$transaction(async (tx) => {
      const x = await tx.bonusRound.update({ where: { id }, data: { status: 'draft', lockedAt: null, lockedBy: null } });
      await audit(tx, a.username, 'BONUS_ROUND', id, `เปิดรอบโบนัส ${r.name} กลับมาแก้`, { reason });
      return roundOut(x);
    });
  }

  @Get('bonus/rounds/:id/export.csv')
  @Can('hr.bonus')
  async exportCsv(@Param('id') id: string, @CurrentActor() a: Actor, @Res() res: any) {
    const { round, lines } = await this.get(id);
    const q = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const out = [['ชื่อ', 'แผนก', 'มีสิทธิ์', 'เหตุผลที่ไม่ได้', 'เต็ม', 'วันขาด', 'วันลา (หัก)', 'ใบเตือน', 'วันที่หักรวม', 'หัก', 'ปรับ', 'เหตุผลปรับ', 'ยอดจ่าย', 'พักร้อนคงเหลือ (วัน)', 'วันที่หัก'].map(q).join(',')];
    for (const l of lines as any[])
      out.push([l.displayName, l.department, l.eligible ? 'ได้' : 'ไม่ได้', l.reason, l.gross, l.absentDays, l.leaveDays, l.warningCount, l.deductDays, l.deduction, l.adjust, l.adjustReason, l.amount, l.detail?.vacationRemaining ?? '', (l.detail?.deductDates || []).map((d: any) => `${d.date} ${d.reasons.join('+')}`).join(' / ')].map(q).join(','));
    await this.prisma.$transaction((tx) => audit(tx, a.username, 'EXPORT', id, `ส่งออกโบนัส ${round.name}`));
    res.setHeader('content-type', 'text/csv; charset=utf-8');
    res.setHeader('content-disposition', `attachment; filename="bonus-${round.periodFrom}-${round.periodTo}.csv"`);
    res.send('\ufeff' + out.join('\r\n'));
  }

  // โบนัสของฉัน (H-16): รอบที่ล็อกแล้ว = ยอดจริง · รอบที่ยังไม่ล็อก = ประมาณการ (คิดสด ไม่รวมยอดปรับที่ยังไม่ล็อก)
  @Get('me/bonus')
  @Can('hr.leave')
  async mine(@CurrentActor() a: Actor) {
    const e = await this.prisma.employee.findUnique({ where: { username: a.username } });
    if (!e) throw new ForbiddenException('ยังไม่มีทะเบียนพนักงาน');
    const locked = await this.prisma.bonusLine.findMany({ where: { employeeId: e.id, round: { status: 'locked' } }, include: { round: true }, orderBy: { round: { periodFrom: 'desc' } }, take: 5 });
    const drafts = await this.prisma.bonusRound.findMany({ where: { status: 'draft' }, orderBy: { periodFrom: 'desc' }, take: 2 });
    const estimates = [];
    for (const r of drafts) {
      const [x] = await computeRound(this.prisma, r, [e.id]);
      if (x) estimates.push({ round: roundOut(r), estimate: { ...x.calc, detail: x.detail } });
    }
    return {
      estimates,
      rounds: locked.map(({ round, ...l }) => ({ round: roundOut(round), line: lineOut(l) })),
    };
  }
}
