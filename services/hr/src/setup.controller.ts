// ตั้งค่า HR (สิทธิ์ hr.admin): ค่าทั่วไป, จุดลงเวลา, เวลางาน, แผนก, ตำแหน่ง, พนักงาน (+ ดึงรายชื่อจากผู้ใช้ระบบเดิม)
// อ่านรายการได้ทุกคนที่ล็อกอิน (หน้าลงเวลาต้องใช้ชื่อจุด/เวลางาน) ยกเว้นข้อมูลส่วนตัวของพนักงาน
import { Body, Controller, Get, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { createHmac } from 'crypto';
import { Actor, Can, CurrentActor, can } from './common/auth';
import { audit } from './common/audit';
import { need, optStr, str } from './common/http';
import { PrismaService, Tx } from './common/prisma.service';
import { ServiceConfig } from './config';

export interface HrSettings {
  photoRetentionDays: number; // R15-H3: ค่าเริ่ม 30 วัน ตั้งได้
  defaultSiteId: string | null; // จุดลงเวลาของทุกคน (H-02: ค่าเริ่ม = ร้าน)
  maxAccuracyM: number; // GPS คลาดเคลื่อนเกินนี้ = ไม่รับ
  defaultScheduleId: string | null;
  // ช่วงที่ 2 (ลา)
  hoursPerDay: number; // ลารายชั่วโมง → วัน
  lunch: { start: string; end: string }; // ลาครึ่งเช้าจบ = เริ่มพัก · นับสายครึ่งบ่ายจากจบพัก
  lateBucketMinutes: number; // รายงานแยกสาย "ไม่เกิน N นาที" กับ "เกิน" (H-08 — ใช้คิดเบี้ยขยันช่วงเงินเดือน)
  // วันเริ่มใช้ลงเวลาจริง (VAL-0022 R21-T2: 1 ม.ค. 2570) — ก่อนวันนี้ไม่นับขาด/สายจากการไม่ลงเวลา · null = ไม่จำกัด (นับตั้งแต่วันเริ่มงาน)
  attendanceStart: string | null;
  leaveApproval: { steps: LeaveStep[]; fallback: string | null }; // H-07: ค่าเริ่ม 1 ขั้น = หัวหน้า · หัวหน้าลาเอง/ไม่มีหัวหน้า → fallback (R15-H12 พี่แจ็ค)
}
export type LeaveStep = { kind: 'head' } | { kind: 'user'; username: string };
export const DEFAULT_SETTINGS: HrSettings = {
  photoRetentionDays: 30,
  defaultSiteId: null,
  maxAccuracyM: 100,
  defaultScheduleId: '00000000-0000-4000-8000-000000000001',
  hoursPerDay: 8,
  lunch: { start: '12:00', end: '13:00' },
  lateBucketMinutes: 5,
  leaveApproval: { steps: [{ kind: 'head' }], fallback: 'jack' },
  attendanceStart: null,
};

export async function settingsOf(db: any): Promise<HrSettings> {
  const row = await db.appSetting.findUnique({ where: { key: 'hr' } });
  return { ...DEFAULT_SETTINGS, ...((row?.value as any) || {}) };
}

const isUuid = (s: unknown) => typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const found = <T>(x: T | null | undefined, what: string): T => {
  need(x, `ไม่พบ${what}`);
  return x;
};
const optId = (v: unknown, what: string) => {
  if (v === null || v === '' || v === undefined) return null;
  need(isUuid(v), `${what} ไม่ถูกต้อง`);
  return String(v);
};

// ข้อมูลพนักงานที่คนทั่วไปเห็นได้ (ไม่มีเลขประกันสังคม/ผู้ติดต่อฉุกเฉิน)
export const EMP_PUBLIC = { id: true, username: true, displayName: true, nickname: true, status: true, departmentId: true, positionId: true } as const;

@Controller()
export class SetupController {
  constructor(private prisma: PrismaService, private config: ServiceConfig) {}

  @Get('settings')
  settings() {
    return settingsOf(this.prisma);
  }

  @Put('settings')
  @Can('hr.admin')
  async saveSettings(@Body() b: any, @CurrentActor() a: Actor) {
    const cur = await settingsOf(this.prisma);
    const next: HrSettings = { ...cur };
    if (b.photoRetentionDays !== undefined) {
      need(Number.isInteger(b.photoRetentionDays) && b.photoRetentionDays >= 1 && b.photoRetentionDays <= 3650, 'วันเก็บรูป 1–3650 วัน');
      next.photoRetentionDays = b.photoRetentionDays;
    }
    if (b.maxAccuracyM !== undefined) {
      need(Number.isInteger(b.maxAccuracyM) && b.maxAccuracyM >= 10 && b.maxAccuracyM <= 1000, 'ความคลาดเคลื่อน GPS 10–1000 ม.');
      next.maxAccuracyM = b.maxAccuracyM;
    }
    if (b.hoursPerDay !== undefined) {
      need(typeof b.hoursPerDay === 'number' && b.hoursPerDay >= 1 && b.hoursPerDay <= 24, 'ชั่วโมงทำงานต่อวัน 1–24');
      next.hoursPerDay = b.hoursPerDay;
    }
    if (b.lunch !== undefined) {
      need(HHMM.test(String(b.lunch?.start)) && HHMM.test(String(b.lunch?.end)) && b.lunch.start < b.lunch.end, 'เวลาพักเที่ยงต้องเป็น HH:mm และจบหลังเริ่ม');
      next.lunch = { start: b.lunch.start, end: b.lunch.end };
    }
    if (b.lateBucketMinutes !== undefined) {
      need(Number.isInteger(b.lateBucketMinutes) && b.lateBucketMinutes >= 0 && b.lateBucketMinutes <= 120, 'เกณฑ์สาย 0–120 นาที');
      next.lateBucketMinutes = b.lateBucketMinutes;
    }
    if (b.leaveApproval !== undefined) {
      const steps = Array.isArray(b.leaveApproval?.steps) ? b.leaveApproval.steps : [];
      need(steps.length >= 1 && steps.length <= 5, 'ขั้นอนุมัติ 1–5 ขั้น');
      next.leaveApproval = {
        steps: steps.map((x: any) => {
          if (x?.kind === 'head') return { kind: 'head' } as LeaveStep;
          need(x?.kind === 'user', 'ขั้นอนุมัติต้องเป็น หัวหน้า หรือ คนที่ระบุ');
          return { kind: 'user', username: str(x.username, 'ผู้อนุมัติ', 100) } as LeaveStep;
        }),
        fallback: optStr(b.leaveApproval?.fallback, 100),
      };
    }
    if (b.attendanceStart !== undefined) {
      need(b.attendanceStart === null || (typeof b.attendanceStart === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.attendanceStart) && !isNaN(Date.parse(b.attendanceStart))), 'วันเริ่มใช้ลงเวลาต้องเป็น YYYY-MM-DD หรือว่าง');
      next.attendanceStart = b.attendanceStart;
    }
    if (b.defaultSiteId !== undefined) next.defaultSiteId = optId(b.defaultSiteId, 'จุดลงเวลา');
    if (b.defaultScheduleId !== undefined) next.defaultScheduleId = optId(b.defaultScheduleId, 'เวลางาน');
    return this.prisma.$transaction(async (tx) => {
      if (next.defaultSiteId) found(await tx.workSite.findUnique({ where: { id: next.defaultSiteId } }), 'จุดลงเวลา');
      if (next.defaultScheduleId) found(await tx.workSchedule.findUnique({ where: { id: next.defaultScheduleId } }), 'เวลางาน');
      if (b.leaveApproval !== undefined)
        for (const u of [...next.leaveApproval.steps.flatMap((x) => (x.kind === 'user' ? [x.username] : [])), ...(next.leaveApproval.fallback ? [next.leaveApproval.fallback] : [])])
          need(await tx.employee.findFirst({ where: { username: u, status: 'active' } }), `ไม่พบพนักงาน ${u} (ผู้อนุมัติต้องเป็นพนักงานที่ทำงานอยู่)`);
      await tx.appSetting.upsert({ where: { key: 'hr' }, create: { key: 'hr', value: next as any, updatedBy: a.username }, update: { value: next as any, updatedBy: a.username } });
      await audit(tx, a.username, 'SETTING', 'hr', 'แก้ค่าตั้ง HR', { from: cur, to: next });
      return next;
    });
  }

  // ---------- จุดลงเวลา ----------
  @Get('sites')
  sites() {
    return this.prisma.workSite.findMany({ orderBy: { name: 'asc' } });
  }

  @Post('sites')
  @Can('hr.admin')
  createSite(@Body() b: any, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.workSite.create({ data: siteFields(b, false) as any });
      await audit(tx, a.username, 'SITE', row.id, 'เพิ่มจุดลงเวลา', row);
      // จุดแรก = ค่าเริ่มของทุกคน
      const s = await settingsOf(tx);
      if (!s.defaultSiteId) await tx.appSetting.upsert({ where: { key: 'hr' }, create: { key: 'hr', value: { ...s, defaultSiteId: row.id } as any, updatedBy: a.username }, update: { value: { ...s, defaultSiteId: row.id } as any, updatedBy: a.username } });
      return row;
    });
  }

  @Patch('sites/:id')
  @Can('hr.admin')
  updateSite(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    return this.prisma.$transaction(async (tx) => {
      const old = found(await tx.workSite.findUnique({ where: { id } }), 'จุดลงเวลา');
      const row = await tx.workSite.update({ where: { id }, data: siteFields(b, true) as any });
      await audit(tx, a.username, 'SITE', id, 'แก้จุดลงเวลา', { from: old, to: row });
      return row;
    });
  }

  // ---------- เวลางาน ----------
  @Get('schedules')
  schedules() {
    return this.prisma.workSchedule.findMany({ orderBy: { name: 'asc' } });
  }

  @Post('schedules')
  @Can('hr.admin')
  createSchedule(@Body() b: any, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.workSchedule.create({ data: scheduleFields(b, false) as any });
      await audit(tx, a.username, 'SCHEDULE', row.id, 'เพิ่มเวลางาน', row);
      return row;
    });
  }

  @Patch('schedules/:id')
  @Can('hr.admin')
  updateSchedule(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    return this.prisma.$transaction(async (tx) => {
      const old = found(await tx.workSchedule.findUnique({ where: { id } }), 'เวลางาน');
      const row = await tx.workSchedule.update({ where: { id }, data: scheduleFields(b, true) as any });
      await audit(tx, a.username, 'SCHEDULE', id, 'แก้เวลางาน', { from: old, to: row });
      return row;
    });
  }

  // ---------- แผนก / ตำแหน่ง ----------
  @Get('departments')
  departments() {
    return this.prisma.department.findMany({ orderBy: { name: 'asc' }, include: { head: { select: EMP_PUBLIC } } });
  }

  @Post('departments')
  @Can('hr.admin')
  createDepartment(@Body() b: any, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.department.create({ data: { name: str(b.name, 'ชื่อแผนก', 100), headEmployeeId: optId(b.headEmployeeId, 'หัวหน้าแผนก') } });
      await audit(tx, a.username, 'DEPARTMENT', row.id, 'เพิ่มแผนก', row);
      return row;
    });
  }

  @Patch('departments/:id')
  @Can('hr.admin')
  updateDepartment(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    const d: any = {};
    if (b.name !== undefined) d.name = str(b.name, 'ชื่อแผนก', 100);
    if (b.headEmployeeId !== undefined) d.headEmployeeId = optId(b.headEmployeeId, 'หัวหน้าแผนก');
    if (b.active !== undefined) d.active = b.active === true;
    return this.prisma.$transaction(async (tx) => {
      const old = found(await tx.department.findUnique({ where: { id } }), 'แผนก');
      const row = await tx.department.update({ where: { id }, data: d });
      await audit(tx, a.username, 'DEPARTMENT', id, 'แก้แผนก', { from: old, to: row });
      return row;
    });
  }

  @Get('positions')
  positions() {
    return this.prisma.position.findMany({ orderBy: { name: 'asc' }, include: { department: true, schedule: true } });
  }

  @Post('positions')
  @Can('hr.admin')
  createPosition(@Body() b: any, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.position.create({ data: { name: str(b.name, 'ชื่อตำแหน่ง', 100), departmentId: optId(b.departmentId, 'แผนก'), scheduleId: optId(b.scheduleId, 'เวลางาน') } });
      await audit(tx, a.username, 'POSITION', row.id, 'เพิ่มตำแหน่ง', row);
      return row;
    });
  }

  @Patch('positions/:id')
  @Can('hr.admin')
  updatePosition(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    const d: any = {};
    if (b.name !== undefined) d.name = str(b.name, 'ชื่อตำแหน่ง', 100);
    if (b.departmentId !== undefined) d.departmentId = optId(b.departmentId, 'แผนก');
    if (b.scheduleId !== undefined) d.scheduleId = optId(b.scheduleId, 'เวลางาน');
    if (b.active !== undefined) d.active = b.active === true;
    return this.prisma.$transaction(async (tx) => {
      const old = found(await tx.position.findUnique({ where: { id } }), 'ตำแหน่ง');
      const row = await tx.position.update({ where: { id }, data: d });
      await audit(tx, a.username, 'POSITION', id, 'แก้ตำแหน่ง', { from: old, to: row });
      return row;
    });
  }

  // ---------- พนักงาน ----------
  // ทุกคนเห็นรายชื่อ (เลือกคนลงแทน/หัวหน้า) — ข้อมูลส่วนตัวเห็นเฉพาะ hr.admin
  @Get('employees')
  async employees(@Query('status') status: string | undefined, @CurrentActor() a: Actor) {
    const where = status ? { status } : {};
    if (can(a, 'hr.admin')) return this.prisma.employee.findMany({ where, orderBy: { displayName: 'asc' }, include: { department: true, position: true, schedule: true, site: true, supervisor: { select: EMP_PUBLIC } } });
    return this.prisma.employee.findMany({ where, orderBy: { displayName: 'asc' }, select: { ...EMP_PUBLIC, department: { select: { name: true } }, position: { select: { name: true } } } });
  }

  // เพิ่มทีละคน (ปกติใช้ดึงจากผู้ใช้ระบบเดิม) — coreUserId = user_id ของผู้ใช้ใน core
  @Post('employees')
  @Can('hr.admin')
  createEmployee(@Body() b: any, @CurrentActor() a: Actor) {
    const data = { coreUserId: str(b.coreUserId, 'รหัสผู้ใช้ระบบเดิม', 60), username: str(b.username, 'username', 100), displayName: str(b.displayName, 'ชื่อ', 200), nickname: optStr(b.nickname, 50), departmentId: optId(b.departmentId, 'แผนก'), positionId: optId(b.positionId, 'ตำแหน่ง') };
    return this.prisma.$transaction(async (tx) => {
      need(!(await tx.employee.findFirst({ where: { OR: [{ coreUserId: data.coreUserId }, { username: { equals: data.username, mode: 'insensitive' } }] } })), 'มีพนักงานคนนี้แล้ว');
      const row = await tx.employee.create({ data });
      await audit(tx, a.username, 'EMPLOYEE', row.id, 'เพิ่มพนักงาน', { username: row.username });
      return row;
    });
  }

  @Patch('employees/:id')
  @Can('hr.admin')
  updateEmployee(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    const d: any = {};
    for (const [k, what] of [['departmentId', 'แผนก'], ['positionId', 'ตำแหน่ง'], ['supervisorId', 'หัวหน้า'], ['scheduleId', 'เวลางาน'], ['siteId', 'จุดลงเวลา']] as const) if (b[k] !== undefined) d[k] = optId(b[k], what);
    if (b.supervisorId && b.supervisorId === id) need(false, 'หัวหน้าเป็นตัวเองไม่ได้');
    if (b.displayName !== undefined) d.displayName = str(b.displayName, 'ชื่อ', 200);
    if (b.nickname !== undefined) d.nickname = optStr(b.nickname, 50);
    if (b.employmentType !== undefined) {
      need(['monthly', 'daily'].includes(b.employmentType), 'ประเภทการจ้างต้องเป็น monthly / daily');
      d.employmentType = b.employmentType;
    }
    if (b.startDate !== undefined) d.startDate = b.startDate ? dateOnly(b.startDate, 'วันเริ่มงาน') : null;
    if (b.socialSecurityNo !== undefined) {
      d.socialSecurityNo = optStr(b.socialSecurityNo, 20);
      need(!d.socialSecurityNo || /^\d{13}$/.test(d.socialSecurityNo), 'เลขประกันสังคม 13 หลัก');
    }
    if (b.shirtSize !== undefined) d.shirtSize = optStr(b.shirtSize, 10);
    if (b.emergencyContact !== undefined) d.emergencyContact = b.emergencyContact ? { name: optStr(b.emergencyContact.name, 100), relation: optStr(b.emergencyContact.relation, 50), phone: optStr(b.emergencyContact.phone, 30) } : null;
    if (b.geoCheck !== undefined) d.geoCheck = b.geoCheck !== false;
    if (b.status !== undefined) {
      need(['active', 'resigned'].includes(b.status), 'สถานะต้องเป็น active / resigned');
      d.status = b.status;
      if (b.status === 'resigned') {
        d.resignedOn = dateOnly(b.resignedOn, 'วันสุดท้ายที่ทำงาน');
        d.resignReason = optStr(b.resignReason, 500);
      } else Object.assign(d, { resignedOn: null, resignReason: null });
    }
    return this.prisma.$transaction(async (tx) => {
      const old = found(await tx.employee.findUnique({ where: { id } }), 'พนักงาน');
      if (b.version !== undefined) need(Number(b.version) === old.version, 'ข้อมูลถูกแก้โดยคนอื่นแล้ว — เปิดใหม่');
      const row = await tx.employee.update({ where: { id }, data: { ...d, version: { increment: 1 } } });
      const changes = Object.keys(d).filter((k) => JSON.stringify((old as any)[k] ?? null) !== JSON.stringify((row as any)[k] ?? null)).map((k) => ({ field: k, from: (old as any)[k] ?? null, to: (row as any)[k] ?? null }));
      await audit(tx, a.username, 'EMPLOYEE', id, d.status === 'resigned' && old.status !== 'resigned' ? 'บันทึกลาออก' : 'แก้ข้อมูลพนักงาน', { changes });
      // ลาออก = ปิดเครื่องที่ใช้ลงเวลา
      if (d.status === 'resigned') await tx.device.updateMany({ where: { employeeId: id, status: { in: ['active', 'pending'] } }, data: { status: 'revoked', decidedBy: a.username, decidedAt: new Date(), reason: 'ลาออก' } });
      return row;
    });
  }

  // ดึงผู้ใช้จากระบบเดิม (core user) มาเป็นพนักงาน — { apply?: true } ไม่ส่ง = ดูอย่างเดียว · มีแล้ว (core_user_id) = ข้าม ไม่ทับ
  @Post('employees/import-core')
  @Can('hr.admin')
  async importCore(@Body() b: any, @CurrentActor() a: Actor) {
    need(this.config.peers.core, 'ไม่ได้ตั้ง core ใน PEER_URLS');
    const res = await fetch(`${this.config.peers.core}/api/user/options`, { headers: { authorization: `Bearer ${svcToken(this.config.jwtSecret)}` } }).catch(() => null);
    need(res, 'ติดต่อระบบเดิม (core) ไม่ได้');
    need(res!.ok, `อ่านผู้ใช้จากระบบเดิมไม่ได้ (HTTP ${res!.status})`);
    const users: any[] = await res!.json();
    const have = new Set((await this.prisma.employee.findMany({ select: { coreUserId: true, username: true } })).flatMap((e) => [e.coreUserId, e.username.toLowerCase()]));
    const todo = users
      .filter((u) => u?.userId && u?.username && !have.has(u.userId) && !have.has(String(u.username).toLowerCase()))
      .map((u) => ({
        coreUserId: String(u.userId),
        username: String(u.username),
        displayName: [u.firstName, u.lastName].filter(Boolean).join(' ').trim() || String(u.username),
        nickname: u.nickname ? String(u.nickname).slice(0, 50) : null,
        startDate: u.workStartDate ? new Date(String(u.workStartDate).slice(0, 10)) : null,
      }));
    if (b?.apply)
      await this.prisma.$transaction(async (tx) => {
        for (const e of todo) await tx.employee.create({ data: e });
        await audit(tx, a.username, 'EMPLOYEE', '-', `ดึงพนักงานจากผู้ใช้ระบบเดิม ${todo.length} คน`, { usernames: todo.map((e) => e.username) });
      });
    // ไม่ส่งข้อมูลส่วนตัวอื่นของผู้ใช้ core กลับไป
    return { applied: !!b?.apply, coreUsers: users.length, newEmployees: todo.map((e) => ({ username: e.username, displayName: e.displayName, nickname: e.nickname })) };
  }
}

function siteFields(b: any, partial: boolean) {
  const d: any = {};
  if (!partial || b.name !== undefined) d.name = str(b.name, 'ชื่อจุด', 100);
  if (!partial || b.lat !== undefined || b.lng !== undefined) {
    const lat = Number(b.lat), lng = Number(b.lng);
    need(Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0), 'พิกัดไม่ถูกต้อง');
    d.lat = Math.round(lat * 1e6) / 1e6;
    d.lng = Math.round(lng * 1e6) / 1e6;
  }
  if (b.radiusM !== undefined || !partial) {
    const r = b.radiusM === undefined ? 50 : b.radiusM;
    need(Number.isInteger(r) && r >= 10 && r <= 5000, 'รัศมี 10–5000 ม.');
    d.radiusM = r;
  }
  if (b.active !== undefined) d.active = b.active === true;
  return d;
}

function scheduleFields(b: any, partial: boolean) {
  const d: any = {};
  if (!partial || b.name !== undefined) d.name = str(b.name, 'ชื่อเวลางาน', 100);
  for (const k of ['startTime', 'endTime'] as const)
    if (!partial || b[k] !== undefined) {
      need(HHMM.test(String(b[k] ?? '')), 'เวลาต้องเป็น HH:mm');
      d[k] = b[k];
    }
  if (d.startTime && d.endTime) need(d.startTime < d.endTime, 'เวลาออกต้องหลังเวลาเข้า');
  if (!partial || b.workDays !== undefined) {
    const w = Array.isArray(b.workDays) ? [...new Set(b.workDays.map(Number))].sort() : [];
    need(w.length && w.every((x: any) => Number.isInteger(x) && x >= 1 && x <= 7), 'วันทำงาน 1 (จันทร์) – 7 (อาทิตย์)');
    d.workDays = w;
  }
  if (b.graceMinutes !== undefined) {
    need(Number.isInteger(b.graceMinutes) && b.graceMinutes >= 0 && b.graceMinutes <= 120, 'ผ่อนผัน 0–120 นาที');
    d.graceMinutes = b.graceMinutes;
  }
  if (b.active !== undefined) d.active = b.active === true;
  return d;
}

export function dateOnly(v: unknown, what: string) {
  need(/^\d{4}-\d{2}-\d{2}$/.test(String(v ?? '')), `${what} ต้องเป็น YYYY-MM-DD`);
  const d = new Date(`${v}T00:00:00Z`);
  need(!isNaN(d.getTime()), `${what} ไม่ถูกต้อง`);
  return d;
}

// token ของ service เอง (svc-hr) สำหรับอ่านผู้ใช้จาก core
export function svcToken(secret: string) {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const h = b64({ alg: 'HS256', typ: 'JWT' });
  const p = b64({ userId: 'svc-hr', username: 'svc-hr', exp: Math.floor(Date.now() / 1000) + 300 });
  return `${h}.${p}.${createHmac('sha256', secret).update(`${h}.${p}`).digest('base64url')}`;
}

export type { Tx };
