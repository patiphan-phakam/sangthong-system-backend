// HR ช่วงที่ 2: ลา (H-06, H-07) + ใบเตือน (H-18)
// ใบลา: เต็มวัน / ครึ่งวัน / รายชั่วโมง → ขั้นอนุมัติตามค่าตั้ง (ค่าเริ่ม 1 ขั้น = หัวหน้า · หัวหน้าลาเอง/ไม่มีหัวหน้า → fallback = พี่แจ็ค R15-H12)
// ใบซ้อนกัน DB ไม่รับ (trigger) · รายละเอียดใบลาแก้ไม่ได้ · ประวัติอนุมัติแก้/ลบไม่ได้
import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Patch, Query } from '@nestjs/common';
import { Actor, Can, CurrentActor, can } from './common/auth';
import { audit } from './common/audit';
import { n, need, optStr, str } from './common/http';
import { PrismaService } from './common/prisma.service';
import { anniversary, bkkAt, bkkDate, eachDate, isoWeekday, LeaveInput, LeaveLite, leaveSpan, LeaveUnit, leaveYear, Schedule, UNIT_LABEL } from './rules';
import { dateOnly, EMP_PUBLIC, LeaveStep, settingsOf } from './setup.controller';
import { holidayMap } from './holiday.controller';

const isUuid = (s: unknown) => typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const dstr = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (date: string, k: number) => dstr(new Date(new Date(`${date}T00:00:00Z`).getTime() + k * 86400000));
const found = <T>(x: T | null | undefined, what: string): T => {
  if (!x) throw new NotFoundException(`ไม่พบ${what}`);
  return x;
};
const EMP_INCLUDE = { position: { include: { schedule: true } }, schedule: true, department: { include: { head: { select: { username: true, status: true } } } }, supervisor: { select: { username: true, status: true } } } as const;
const WARNING_LEVEL: Record<string, string> = { verbal: 'ตักเตือนด้วยวาจา', written: 'หนังสือเตือน', final: 'เตือนครั้งสุดท้าย' };

export function leaveLabel(r: { unit: string; halfPart: string | null; startTime: string | null; endTime: string | null; leaveType: { name: string } }) {
  return r.leaveType.name + (r.unit === 'half' ? (r.halfPart === 'am' ? ' ครึ่งเช้า' : ' ครึ่งบ่าย') : r.unit === 'hour' ? ` ${r.startTime}–${r.endTime}` : '');
}

// ใบลา (รอ/อนุมัติ) ที่ทับช่วงวันที่ — ใช้สรุปวันของการลงเวลา
export async function leavesFor(db: PrismaService, employeeIds: string[], from: string, to: string) {
  const rows = await db.leaveRequest.findMany({
    where: { employeeId: { in: employeeIds }, status: { in: ['pending', 'approved'] }, startAt: { lt: bkkAt(addDays(to, 1), '00:00') }, endAt: { gt: bkkAt(from, '00:00') } },
    include: { leaveType: { select: { name: true } } },
  });
  const map = new Map<string, LeaveLite[]>();
  for (const r of rows) {
    if (!map.has(r.employeeId)) map.set(r.employeeId, []);
    map.get(r.employeeId)!.push({ startAt: r.startAt, endAt: r.endAt, status: r.status as 'approved' | 'pending', label: leaveLabel(r) });
  }
  return { map, rows };
}

// วันลาของใบหนึ่งที่ตกอยู่ในช่วง from–to (รายงานสรุป)
export function leaveDaysWithin(r: { unit: string; startDate: Date; endDate: Date; days: any }, schedule: Schedule | null, from: string, to: string, holidays: ReadonlyMap<string, string> = new Map()) {
  const s = dstr(r.startDate), e = dstr(r.endDate);
  if (r.unit !== 'full') return s >= from && s <= to ? n(r.days) : 0;
  const a = s > from ? s : from, b = e < to ? e : to;
  if (a > b || !schedule) return 0;
  return eachDate(a, b).filter((d) => !holidays.has(d) && schedule.workDays.includes(isoWeekday(d))).length;
}

// ยอดวันลาต่อประเภท ณ วันที่ at (ใช้ร่วม: หน้าวันลา, โบนัส — พักร้อนคงเหลือ)
export async function leaveBalances(db: any, emp: any, at: string, typeId?: string) {
  const types = await db.leaveType.findMany({ where: typeId ? { id: typeId } : { active: true }, orderBy: [{ sort: 'asc' }, { name: 'asc' }] });
  const start = emp.startDate ? dstr(emp.startDate) : null;
  const periods = new Map<string, ReturnType<typeof leaveYear>>(types.map((t: any) => [t.id, leaveYear(t.yearBasis, start, at)]));
  const years = [...new Set([...periods.values()].map((p) => p.year))];
  const [overrides, sums] = await Promise.all([
    db.leaveEntitlement.findMany({ where: { employeeId: emp.id, year: { in: years } } }),
    db.leaveRequest.groupBy({ by: ['leaveTypeId', 'year', 'status'], where: { employeeId: emp.id, year: { in: years }, status: { in: ['pending', 'approved'] } }, _sum: { days: true } }),
  ]);
  return types.map((t: any) => {
    const p = periods.get(t.id)!;
    const year = p.year;
    const sum = (st: string) => n(sums.find((x: any) => x.leaveTypeId === t.id && x.year === year && x.status === st)?._sum.days);
    const o = overrides.find((x: any) => x.leaveTypeId === t.id && x.year === year);
    const allowance = o ? n(o.days) : t.daysPerYear === null ? null : n(t.daysPerYear);
    const eligibleFrom = !o && t.requireYears > 0 ? (start ? anniversary(start, t.requireYears) : 'unknown') : null;
    const used = sum('approved'), pending = sum('pending');
    return {
      leaveType: { id: t.id, code: t.code, name: t.name, units: t.units, paid: t.paid, paidDaysPerYear: t.paidDaysPerYear === null ? null : n(t.paidDaysPerYear), yearBasis: t.yearBasis, advanceDays: t.advanceDays, backdateDays: t.backdateDays },
      year,
      period: { from: p.from, to: p.to, basis: p.basis },
      allowance,
      source: o ? 'override' : 'type',
      override: o ? { days: n(o.days), reason: o.reason, by: o.by } : null,
      eligibleFrom,
      used,
      pending,
      remaining: allowance === null ? null : Math.round((allowance - used - pending) * 1000) / 1000,
    };
  });
}

@Controller()
export class LeaveController {
  constructor(private prisma: PrismaService) {}

  private async scheduleOf(e: any) {
    const s = await settingsOf(this.prisma);
    return e.schedule || e.position?.schedule || (s.defaultScheduleId ? await this.prisma.workSchedule.findUnique({ where: { id: s.defaultScheduleId } }) : null);
  }

  private async me(a: Actor) {
    const e = await this.prisma.employee.findUnique({ where: { username: a.username }, include: EMP_INCLUDE });
    if (!e) throw new NotFoundException('ยังไม่มีทะเบียนพนักงานของผู้ใช้นี้ — แจ้ง HR');
    return e;
  }

  // ผู้อนุมัติของขั้น — หัวหน้า (รายคน ทับ หัวหน้าแผนก) หรือคนที่ระบุ · ไม่มี/เป็นตัวเอง/ลาออกแล้ว → fallback · fallback เป็นตัวเอง → null (= ผู้มีสิทธิ์จัดการการลา)
  private approverFor(emp: any, step: LeaveStep, fallback: string | null) {
    const head = emp.supervisor?.status === 'active' ? emp.supervisor.username : emp.department?.head?.status === 'active' ? emp.department.head.username : null;
    let u: string | null = step.kind === 'user' ? step.username : head;
    if (!u || u === emp.username) u = fallback;
    return u && u !== emp.username ? u : null;
  }

  // ---------- ประเภทการลา ----------
  @Get('leave-types')
  leaveTypes(@Query('all') all?: string) {
    return this.prisma.leaveType.findMany({ where: all === '1' ? {} : { active: true }, orderBy: [{ sort: 'asc' }, { name: 'asc' }] });
  }

  @Post('leave-types')
  @Can('hr.leave.manage')
  async createLeaveType(@Body() b: any, @CurrentActor() a: Actor) {
    const d = typeFields(b, false);
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.leaveType.create({ data: d });
      await audit(tx, a.username, 'LEAVE_TYPE', row.id, `เพิ่มประเภทการลา ${row.name}`, { row });
      return row;
    });
  }

  @Patch('leave-types/:id')
  @Can('hr.leave.manage')
  updateLeaveType(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    const d = typeFields(b, true);
    return this.prisma.$transaction(async (tx) => {
      const old = found(await tx.leaveType.findUnique({ where: { id } }), 'ประเภทการลา');
      const row = await tx.leaveType.update({ where: { id }, data: d });
      await audit(tx, a.username, 'LEAVE_TYPE', id, `แก้ประเภทการลา ${row.name}`, { from: old, to: row });
      return row;
    });
  }

  // ---------- ยอดวันลา ----------
  // สิทธิ์ = ค่าที่ HR ตั้งรายคน ?? ค่าของประเภท (null = ไม่จำกัด) · พักร้อนใช้ได้เมื่อครบปีตามประเภท (H-06)
  // ปีหักสิทธิ์ต่อประเภท (leaveYear): ปีปฏิทิน หรือรอบวันเริ่มงาน (พักร้อน — VAL-0017 R15-H11) ของวันที่ at
  private balances(db: any, emp: any, at: string, typeId?: string) {
    return leaveBalances(db, emp, at, typeId);
  }

  @Get('leave-balance')
  async balance(@CurrentActor() a: Actor, @Query('employeeId') employeeId?: string, @Query('year') yearRaw?: string) {
    // at = วันที่ใช้หาปีของแต่ละประเภท: ไม่ส่ง/ปีนี้ = วันนี้ · ปีอื่น = 31 ธ.ค. ของปีนั้น
    const today = bkkDate(new Date());
    const year = Number(yearRaw) || Number(today.slice(0, 4));
    const at = year === Number(today.slice(0, 4)) ? today : `${year}-12-31`;
    let emp: any;
    if (employeeId) {
      need(isUuid(employeeId), 'พนักงานไม่ถูกต้อง');
      emp = found(await this.prisma.employee.findUnique({ where: { id: employeeId } }), 'พนักงาน');
      if (emp.username !== a.username && !can(a, 'hr.leave.manage') && !can(a, 'hr.attendance.view')) throw new ForbiddenException('ดูยอดวันลาของคนอื่นไม่ได้');
    } else emp = await this.me(a);
    return { employee: { id: emp.id, username: emp.username, displayName: emp.displayName, startDate: emp.startDate }, rows: await this.balances(this.prisma, emp, at) };
  }

  // HR ตั้งสิทธิ์รายคน (ทับค่าของประเภท) · days = null → กลับไปใช้ค่าของประเภท
  @Put('leave-entitlements')
  @Can('hr.leave.manage')
  async setEntitlement(@Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(b?.employeeId) && isUuid(b?.leaveTypeId), 'ข้อมูลไม่ครบ');
    const year = Number(b.year);
    need(Number.isInteger(year) && year >= 2000 && year <= 2200, 'ปีไม่ถูกต้อง');
    const reason = str(b.reason, 'เหตุผล', 300);
    const key = { employeeId_leaveTypeId_year: { employeeId: b.employeeId, leaveTypeId: b.leaveTypeId, year } };
    return this.prisma.$transaction(async (tx) => {
      found(await tx.employee.findUnique({ where: { id: b.employeeId } }), 'พนักงาน');
      const t = found(await tx.leaveType.findUnique({ where: { id: b.leaveTypeId } }), 'ประเภทการลา');
      const old = await tx.leaveEntitlement.findUnique({ where: key });
      if (b.days === null) {
        if (old) await tx.leaveEntitlement.delete({ where: key });
        await audit(tx, a.username, 'LEAVE_ENTITLEMENT', b.employeeId, `ล้างสิทธิ์${t.name}รายคน ปี ${year}`, { from: old ? n(old.days) : null, reason });
        return { days: null };
      }
      const days = Number(b.days);
      need(Number.isFinite(days) && days >= 0 && days <= 366, 'จำนวนวัน 0–366');
      const row = await tx.leaveEntitlement.upsert({ where: key, create: { employeeId: b.employeeId, leaveTypeId: b.leaveTypeId, year, days, reason, by: a.username }, update: { days, reason, by: a.username } });
      await audit(tx, a.username, 'LEAVE_ENTITLEMENT', b.employeeId, `ตั้งสิทธิ์${t.name} ปี ${year} = ${days} วัน`, { from: old ? n(old.days) : null, to: days, reason });
      return row;
    });
  }

  // ---------- ใบลา ----------
  // ยื่นใบลา { leaveTypeId, unit, startDate, endDate, halfPart?, startTime?, endTime?, reason, employeeId? (HR ลาแทน) }
  @Post('leaves')
  async create(@Body() b: any, @CurrentActor() a: Actor) {
    const onBehalf = !!b?.employeeId;
    if (onBehalf && !can(a, 'hr.leave.manage')) throw new ForbiddenException('ยื่นใบลาแทนคนอื่นต้องมีสิทธิ์จัดการการลา');
    if (onBehalf) need(isUuid(b.employeeId), 'พนักงานไม่ถูกต้อง');
    const emp: any = onBehalf ? found(await this.prisma.employee.findUnique({ where: { id: b.employeeId }, include: EMP_INCLUDE }), 'พนักงาน') : await this.me(a);
    need(emp.status === 'active', 'พนักงานลาออกแล้ว');
    need(isUuid(b?.leaveTypeId), 'เลือกประเภทการลา');
    const type = found(await this.prisma.leaveType.findUnique({ where: { id: b.leaveTypeId } }), 'ประเภทการลา');
    need(type.active, 'ประเภทการลานี้ปิดใช้แล้ว');
    const unit = b.unit as LeaveUnit;
    need(['full', 'half', 'hour'].includes(unit), 'เลือกหน่วยการลา');
    need(type.units.includes(unit), `${type.name} ลาแบบ${UNIT_LABEL[unit]}ไม่ได้`);
    const startDate = dstr(dateOnly(b.startDate, 'วันที่เริ่ม'));
    const endDate = unit === 'full' ? dstr(dateOnly(b.endDate || b.startDate, 'วันที่สิ้นสุด')) : startDate;
    need(endDate >= startDate, 'วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่ม');
    need(eachDate(startDate, endDate).length <= 180, 'ลาได้ครั้งละไม่เกิน 180 วัน');
    if (unit === 'hour') need(HHMM.test(String(b.startTime ?? '')) && HHMM.test(String(b.endTime ?? '')), 'เวลาต้องเป็น HH:mm');
    const input: LeaveInput = { unit, startDate, endDate, halfPart: unit === 'half' ? b.halfPart : null, startTime: unit === 'hour' ? b.startTime : null, endTime: unit === 'hour' ? b.endTime : null };
    const reason = str(b.reason, 'เหตุผล', 500);
    const settings = await settingsOf(this.prisma);
    const schedule = await this.scheduleOf(emp);
    need(schedule, 'ยังไม่ได้ตั้งเวลางานของพนักงานคนนี้ — แจ้ง HR');
    const holidays = await holidayMap(this.prisma, startDate, endDate);
    const span = leaveSpan(input, schedule, settings.hoursPerDay, settings.lunch, new Set(holidays.keys()));
    need(!span.error, span.error!);
    // ย้อนหลัง/ล่วงหน้า: ขอเองตามค่าของประเภท · HR ลาแทนย้อนได้ 62 วัน
    const today = bkkDate(new Date());
    if (onBehalf) need(startDate >= addDays(today, -62), 'ลาแทนย้อนหลังได้ไม่เกิน 62 วัน');
    else {
      if (type.advanceDays > 0) need(startDate >= addDays(today, type.advanceDays), `${type.name}ต้องขอล่วงหน้าอย่างน้อย ${type.advanceDays} วัน`);
      need(startDate >= addDays(today, -type.backdateDays), `${type.name}ขอย้อนหลังได้ไม่เกิน ${type.backdateDays} วัน — แจ้ง HR ลาแทน`);
    }
    need(startDate <= addDays(today, 366), 'ลาล่วงหน้าได้ไม่เกิน 1 ปี');
    const flow = settings.leaveApproval;
    try {
      return await this.prisma.$transaction(async (tx) => {
        const [bal] = await this.balances(tx, emp, startDate, type.id);
        const year = bal.year;
        if (bal.eligibleFrom === 'unknown') need(false, `${type.name}ต้องทำงานครบ ${type.requireYears} ปี แต่ยังไม่ได้ตั้งวันเริ่มงาน — แจ้ง HR`);
        if (bal.eligibleFrom) need(startDate >= bal.eligibleFrom, `ใช้${type.name}ได้ตั้งแต่ ${bal.eligibleFrom} (ครบ ${type.requireYears} ปี)`);
        if (bal.allowance !== null) need(bal.used + bal.pending + span.days <= bal.allowance + 1e-9, `${type.name}เหลือ ${Math.max(0, bal.remaining!)} วัน (ขอ ${span.days} วัน)`);
        const clash = await tx.leaveRequest.findFirst({ where: { employeeId: emp.id, status: { in: ['pending', 'approved'] }, startAt: { lt: span.endAt }, endAt: { gt: span.startAt } }, include: { leaveType: true } });
        need(!clash, clash ? `ซ้อนกับใบลาเดิม: ${leaveLabel(clash)} ${dstr(clash.startDate)}${clash.endDate.getTime() !== clash.startDate.getTime() ? '–' + dstr(clash.endDate) : ''}` : '');
        const approver = this.approverFor(emp, flow.steps[0], flow.fallback);
        const row = await tx.leaveRequest.create({
          data: { employeeId: emp.id, leaveTypeId: type.id, unit, startDate: new Date(`${startDate}T00:00:00Z`), endDate: new Date(`${endDate}T00:00:00Z`), halfPart: input.halfPart ?? null, startTime: input.startTime ?? null, endTime: input.endTime ?? null, startAt: span.startAt, endAt: span.endAt, days: span.days, year, reason, flow: flow as any, step: 0, currentApprover: approver, requestedBy: a.username },
        });
        await tx.leaveAction.create({ data: { requestId: row.id, step: 0, action: 'submit', actor: a.username, employeeUsername: emp.username, note: onBehalf ? 'HR ยื่นแทน' : null } });
        await audit(tx, a.username, 'LEAVE', row.id, `${onBehalf ? 'ยื่นใบลาแทน ' + emp.username : 'ยื่นใบลา'} ${type.name} ${startDate}${endDate !== startDate ? '–' + endDate : ''} (${span.days} วัน)`, { approver });
        return { ...row, days: span.days, approver };
      });
    } catch (e: any) {
      if (String(e?.message).includes('leave_overlap')) throw new BadRequestException('มีใบลาช่วงเวลานี้อยู่แล้ว');
      throw e;
    }
  }

  // scope: mine (ของฉัน) | approve (รอฉันอนุมัติ — ผู้จัดการการลาเห็นทุกใบที่รอ) | all (ทุกคน — hr.leave.manage / hr.attendance.view)
  @Get('leaves')
  async list(@CurrentActor() a: Actor, @Query('scope') scope = 'mine', @Query('status') status?: string, @Query('from') from?: string, @Query('to') to?: string, @Query('employeeId') employeeId?: string) {
    const where: any = {};
    if (scope === 'approve') {
      where.status = 'pending';
      where.employee = { username: { not: a.username } };
      if (!can(a, 'hr.leave.manage')) where.currentApprover = a.username;
    } else if (scope === 'all') {
      if (!can(a, 'hr.leave.manage') && !can(a, 'hr.attendance.view')) throw new ForbiddenException('ไม่มีสิทธิ์ดูใบลาของทุกคน');
      if (employeeId && isUuid(employeeId)) where.employeeId = employeeId;
    } else where.employee = { username: a.username };
    if (status && status !== 'all' && scope !== 'approve') where.status = status;
    if (from) where.endAt = { gt: bkkAt(dstr(dateOnly(from, 'ตั้งแต่')), '00:00') };
    if (to) where.startAt = { lt: bkkAt(addDays(dstr(dateOnly(to, 'ถึง')), 1), '00:00') };
    const rows = await this.prisma.leaveRequest.findMany({ where, orderBy: scope === 'approve' ? { createdAt: 'asc' } : { startAt: 'desc' }, take: 500, include: { leaveType: { select: { name: true, code: true, paid: true } }, employee: { select: { ...EMP_PUBLIC, department: { select: { name: true } } } }, actions: { orderBy: { at: 'asc' } } } });
    return rows.map((r) => ({ ...r, days: n(r.days), label: leaveLabel(r), canDecide: r.status === 'pending' && r.employee.username !== a.username && (r.currentApprover === a.username || can(a, 'hr.leave.manage')), actions: r.actions.map((x) => ({ ...x, id: String(x.id) })) }));
  }

  // ปฏิทินการลาบริษัท: ใครลาอะไร วันไหน (ใบรอ + อนุมัติ) + วันหยุดบริษัท ในช่วง ≤ 62 วัน
  // ทุกคนเห็นชื่อ/ประเภท/วัน/สถานะ · เหตุผล + ประวัติอนุมัติ เห็นเฉพาะ hr.leave.manage / hr.attendance.view / ผู้อนุมัติของใบ / เจ้าของ
  // dates = วันทำงานจริงที่ใบนี้ลา (ไม่รวมวันหยุดประจำสัปดาห์/วันหยุดบริษัท) ภายในช่วงที่ขอ
  @Get('leave-calendar')
  @Can('hr.leave')
  async calendar(@CurrentActor() a: Actor, @Query('from') from: string, @Query('to') to: string, @Query('departmentId') departmentId?: string, @Query('pending') pending?: string) {
    const f = dstr(dateOnly(from, 'ตั้งแต่'));
    const t = dstr(dateOnly(to, 'ถึง'));
    need(f <= t, 'ช่วงวันที่ไม่ถูกต้อง');
    need(eachDate(f, t).length <= 62, 'ช่วงวันที่ไม่เกิน 62 วัน');
    const where: any = { status: { in: pending === '0' ? ['approved'] : ['pending', 'approved'] }, startAt: { lt: bkkAt(addDays(t, 1), '00:00') }, endAt: { gt: bkkAt(f, '00:00') } };
    if (departmentId && isUuid(departmentId)) where.employee = { departmentId };
    const [rows, holidays, settings] = await Promise.all([
      this.prisma.leaveRequest.findMany({
        where,
        orderBy: [{ startAt: 'asc' }],
        take: 2000,
        include: {
          leaveType: { select: { name: true, code: true, paid: true } },
          employee: { select: { ...EMP_PUBLIC, department: { select: { name: true } }, position: { select: { name: true, schedule: true } }, schedule: true } },
          actions: { orderBy: { at: 'asc' }, select: { action: true, actor: true, note: true, at: true, step: true } },
        },
      }),
      holidayMap(this.prisma, f, t),
      settingsOf(this.prisma),
    ]);
    const defSchedule = settings.defaultScheduleId ? await this.prisma.workSchedule.findUnique({ where: { id: settings.defaultScheduleId } }) : null;
    const full = can(a, 'hr.leave.manage') || can(a, 'hr.attendance.view');
    const leaves = rows.map((r) => {
      const sch: any = r.employee.schedule || r.employee.position?.schedule || defSchedule;
      const s = dstr(r.startDate), e = dstr(r.endDate);
      const lo = s > f ? s : f, hi = e < t ? e : t;
      const dates = lo > hi ? [] : eachDate(lo, hi).filter((d) => !holidays.has(d) && (!sch || sch.workDays.includes(isoWeekday(d))));
      const detail = full || r.employee.username === a.username || r.currentApprover === a.username || r.actions.some((x) => x.actor === a.username);
      return {
        id: r.id,
        employee: { id: r.employee.id, username: r.employee.username, displayName: r.employee.displayName, nickname: r.employee.nickname, department: r.employee.department?.name ?? null, position: r.employee.position?.name ?? null },
        leaveType: r.leaveType,
        unit: r.unit,
        halfPart: r.halfPart,
        startTime: r.startTime,
        endTime: r.endTime,
        startDate: s,
        endDate: e,
        days: n(r.days),
        status: r.status,
        label: leaveLabel(r),
        currentApprover: r.currentApprover,
        createdAt: r.createdAt,
        requestedBy: r.requestedBy,
        dates,
        reason: detail ? r.reason : null,
        actions: detail ? r.actions : [],
      };
    }).filter((l) => l.dates.length);
    return { from: f, to: t, detail: full, holidays: [...holidays].map(([date, name]) => ({ date, name })), leaves };
  }

  private async decide(id: string, a: Actor, action: 'approve' | 'reject', note: string | null) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    return this.prisma.$transaction(async (tx) => {
      const r = found(await tx.leaveRequest.findUnique({ where: { id }, include: { employee: { include: EMP_INCLUDE }, leaveType: true } }), 'ใบลา');
      need(r.status === 'pending', 'ใบลานี้ตัดสินแล้ว');
      need(r.employee.username !== a.username, 'อนุมัติ/ไม่อนุมัติใบลาของตัวเองไม่ได้');
      if (r.currentApprover !== a.username && !can(a, 'hr.leave.manage')) throw new ForbiddenException(`ใบลานี้รอ ${r.currentApprover ?? 'ผู้จัดการการลา'} อนุมัติ`);
      const flow = r.flow as any as { steps: LeaveStep[]; fallback: string | null };
      await tx.leaveAction.create({ data: { requestId: id, step: r.step, action, actor: a.username, employeeUsername: r.employee.username, note } });
      let data: any;
      if (action === 'reject') data = { status: 'rejected', decidedAt: new Date(), currentApprover: null };
      else {
        // ขั้นถัดไป — ข้ามขั้นที่ผู้อนุมัติเป็นคนที่เพิ่งอนุมัติ
        let step = r.step + 1;
        let next: string | null = null;
        while (step < flow.steps.length) {
          next = this.approverFor(r.employee, flow.steps[step], flow.fallback);
          if (next !== a.username) break;
          step++;
        }
        data = step < flow.steps.length ? { step, currentApprover: next } : { status: 'approved', decidedAt: new Date(), currentApprover: null, step: flow.steps.length - 1 };
      }
      await tx.leaveRequest.update({ where: { id }, data });
      const what = action === 'reject' ? 'ไม่อนุมัติ' : data.status === 'approved' ? 'อนุมัติ' : `อนุมัติขั้น ${r.step + 1} → รอ ${data.currentApprover ?? 'ผู้จัดการการลา'}`;
      await audit(tx, a.username, 'LEAVE', id, `${what} ใบลา ${r.leaveType.name} ของ ${r.employee.username} ${dstr(r.startDate)}`, { note });
      return { status: data.status ?? 'pending', step: data.step, currentApprover: data.currentApprover };
    });
  }

  @Post('leaves/:id/approve')
  approve(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    return this.decide(id, a, 'approve', optStr(b?.note, 500));
  }

  @Post('leaves/:id/reject')
  reject(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    return this.decide(id, a, 'reject', str(b?.note, 'เหตุผล', 500));
  }

  // ยกเลิก: เจ้าของ/คนยื่น ยกเลิกใบที่ยังรอได้ · ใบที่อนุมัติแล้วต้องให้ผู้จัดการการลายกเลิก (พร้อมเหตุผล)
  @Post('leaves/:id/cancel')
  cancel(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    return this.prisma.$transaction(async (tx) => {
      const r = found(await tx.leaveRequest.findUnique({ where: { id }, include: { employee: true, leaveType: true } }), 'ใบลา');
      need(['pending', 'approved'].includes(r.status), 'ใบลานี้ปิดแล้ว');
      const own = r.employee.username === a.username || r.requestedBy === a.username;
      let note = optStr(b?.note, 500);
      if (r.status === 'approved') {
        if (!can(a, 'hr.leave.manage')) throw new ForbiddenException('ใบลาที่อนุมัติแล้ว ให้ผู้จัดการการลา (HR) เป็นคนยกเลิก');
        note = str(b?.note, 'เหตุผล', 500);
      } else if (!own && !can(a, 'hr.leave.manage')) throw new ForbiddenException('ยกเลิกได้เฉพาะใบลาของตัวเอง');
      await tx.leaveAction.create({ data: { requestId: id, step: r.step, action: 'cancel', actor: a.username, employeeUsername: r.employee.username, note } });
      await tx.leaveRequest.update({ where: { id }, data: { status: 'cancelled', decidedAt: new Date(), currentApprover: null } });
      await audit(tx, a.username, 'LEAVE', id, `ยกเลิกใบลา${r.status === 'approved' ? 'ที่อนุมัติแล้ว' : ''} ${r.leaveType.name} ของ ${r.employee.username} ${dstr(r.startDate)}`, { note });
      return { status: 'cancelled' };
    });
  }

  // ---------- ใบเตือน (H-18) ----------
  @Get('me/warnings')
  async myWarnings(@CurrentActor() a: Actor) {
    const e = await this.me(a);
    return this.prisma.warningNotice.findMany({ where: { employeeId: e.id }, orderBy: { date: 'desc' } });
  }

  @Get('warnings')
  @Can('hr.warning')
  warnings(@Query('employeeId') employeeId?: string, @Query('year') year?: string) {
    const where: any = {};
    if (employeeId && isUuid(employeeId)) where.employeeId = employeeId;
    if (year && /^\d{4}$/.test(year)) where.date = { gte: new Date(`${year}-01-01T00:00:00Z`), lte: new Date(`${year}-12-31T00:00:00Z`) };
    return this.prisma.warningNotice.findMany({ where, orderBy: { date: 'desc' }, take: 500, include: { employee: { select: EMP_PUBLIC } } });
  }

  @Post('warnings')
  @Can('hr.warning')
  async createWarning(@Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(b?.employeeId), 'เลือกพนักงาน');
    need(WARNING_LEVEL[b?.level], 'ระดับต้องเป็น verbal / written / final');
    const data = { employeeId: b.employeeId, date: dateOnly(b.date || bkkDate(new Date()), 'วันที่'), level: b.level, subject: str(b.subject, 'เรื่อง', 200), detail: optStr(b.detail, 2000), issuedBy: a.username };
    return this.prisma.$transaction(async (tx) => {
      const e = found(await tx.employee.findUnique({ where: { id: data.employeeId } }), 'พนักงาน');
      need(e.username !== a.username, 'ออกใบเตือนให้ตัวเองไม่ได้');
      const row = await tx.warningNotice.create({ data });
      await audit(tx, a.username, 'WARNING', row.id, `ออก${WARNING_LEVEL[data.level]} ให้ ${e.username}: ${data.subject}`);
      return row;
    });
  }

  @Post('warnings/:id/void')
  @Can('hr.warning')
  voidWarning(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    const reason = str(b?.reason, 'เหตุผล', 300);
    return this.prisma.$transaction(async (tx) => {
      const w = found(await tx.warningNotice.findUnique({ where: { id }, include: { employee: true } }), 'ใบเตือน');
      need(!w.voidedAt, 'ใบเตือนนี้ยกเลิกแล้ว');
      const row = await tx.warningNotice.update({ where: { id }, data: { voidedAt: new Date(), voidedBy: a.username, voidReason: reason } });
      await audit(tx, a.username, 'WARNING', id, `ยกเลิกใบเตือนของ ${w.employee.username}: ${w.subject}`, { reason });
      return row;
    });
  }
}

function typeFields(b: any, partial: boolean) {
  const d: any = {};
  if (!partial || b.code !== undefined) {
    need(/^[a-z][a-z0-9_]{1,29}$/.test(String(b.code ?? '')), 'รหัสประเภท: a-z 0-9 _ (2–30 ตัว)');
    d.code = b.code;
  }
  if (!partial || b.name !== undefined) d.name = str(b.name, 'ชื่อประเภท', 100);
  if (!partial || b.units !== undefined) {
    const u = Array.isArray(b.units) ? [...new Set(b.units)] : [];
    need(u.length && u.every((x) => ['full', 'half', 'hour'].includes(x as string)), 'หน่วยการลา: full / half / hour');
    d.units = u;
  }
  if (b.paid !== undefined) d.paid = b.paid === true;
  if (b.yearBasis !== undefined) {
    need(b.yearBasis === 'calendar' || b.yearBasis === 'anniversary', 'ปีนับ: calendar หรือ anniversary');
    d.yearBasis = b.yearBasis;
  }
  if (b.paidDaysPerYear !== undefined) {
    need(b.paidDaysPerYear === null || (typeof b.paidDaysPerYear === 'number' && b.paidDaysPerYear >= 0 && b.paidDaysPerYear <= 366), 'วันได้ค่าจ้างต่อปี 0–366 หรือว่าง');
    d.paidDaysPerYear = b.paidDaysPerYear;
  }
  if (b.daysPerYear !== undefined) {
    need(b.daysPerYear === null || (typeof b.daysPerYear === 'number' && b.daysPerYear >= 0 && b.daysPerYear <= 366), 'วันต่อปี 0–366 หรือว่าง (ไม่จำกัด)');
    d.daysPerYear = b.daysPerYear;
  }
  for (const [k, max, what] of [['requireYears', 50, 'ต้องทำงานครบ (ปี)'], ['advanceDays', 365, 'ขอล่วงหน้า (วัน)'], ['backdateDays', 365, 'ขอย้อนหลัง (วัน)'], ['sort', 999, 'ลำดับ']] as const)
    if (b[k] !== undefined) {
      need(Number.isInteger(b[k]) && b[k] >= 0 && b[k] <= max, `${what} 0–${max}`);
      d[k] = b[k];
    }
  if (b.deductBonus !== undefined) d.deductBonus = b.deductBonus === true;
  if (b.inPool !== undefined) d.inPool = b.inPool === true; // VAL-0023 ใช้สิทธิ์ลารวมต่อรอบโบนัส
  if (b.active !== undefined) d.active = b.active === true;
  return d;
}
