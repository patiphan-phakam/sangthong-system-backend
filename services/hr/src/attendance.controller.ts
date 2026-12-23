// ลงเวลา (HR ช่วงที่ 1 — VAL-0013 H-01–H-04, VAL-0015 R15-H1–H3)
// ระบบเช็กก่อนรับ: (1) มือถือที่ผูกและอนุมัติแล้ว (2) GPS ในรัศมีจุดลงเวลา (3) รูปหน้าจากกล้อง (4) เวลาเซิร์ฟเวอร์
// ไม่ผ่าน = ไม่รับ + ลง audit_log (PUNCH_REJECTED) ไว้ตรวจย้อนหลัง · ผ่าน = time_punch (แก้/ลบไม่ได้)
import { Body, Controller, ForbiddenException, Get, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Param, Post, Query, Res } from '@nestjs/common';
import { createHash, randomUUID } from 'crypto';
import { promises as fs, createReadStream } from 'fs';
import * as path from 'path';
import { Actor, Can, CurrentActor, can } from './common/auth';
import { audit } from './common/audit';
import { need, optStr, str } from './common/http';
import { PrismaService, Tx } from './common/prisma.service';
import { ServiceConfig } from './config';
import { bkkAt, bkkDate, bkkTime, decodePhoto, geoCheck, Kind, KIND_LABEL, KINDS, nextKinds, STATUS_LABEL, summarizeDay } from './rules';
import { dateOnly, EMP_PUBLIC, settingsOf } from './setup.controller';
import { holidayMap } from './holiday.controller';
import { leaveDaysWithin, leavesFor } from './leave.controller';

const MAX_PHOTO = 900 * 1024;
const isUuid = (s: unknown) => typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
// รหัสเครื่องที่เบราว์เซอร์สุ่มเก็บไว้ → เก็บเฉพาะ hash
export const keyHash = (k: unknown) => {
  const s = String(k ?? '');
  need(/^[A-Za-z0-9_-]{16,128}$/.test(s), 'รหัสเครื่องไม่ถูกต้อง');
  return createHash('sha256').update(s).digest('hex');
};
const dstr = (d: Date) => d.toISOString().slice(0, 10);

@Injectable()
export class PhotoStore implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;
  private log = new Logger('PhotoStore');
  constructor(private config: ServiceConfig, private prisma: PrismaService) {}

  onModuleInit() {
    // ลบรูปที่เก่ากว่าวันเก็บ (R15-H3) ทุก 6 ชั่วโมง — แถวลงเวลายังอยู่ แค่ไม่มีรูป
    this.timer = setInterval(() => this.purge().catch((e) => this.log.error(e.message)), 6 * 3600 * 1000);
    setTimeout(() => this.purge().catch((e) => this.log.error(e.message)), 30_000);
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async save(date: string, photo: { ext: string; buf: Buffer }) {
    const rel = `${date}/${randomUUID()}.${photo.ext}`;
    const full = path.join(this.config.photoDir, rel);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, photo.buf, { mode: 0o600 });
    return rel;
  }

  file(rel: string) {
    need(/^\d{4}-\d{2}-\d{2}\/[0-9a-f-]{36}\.(jpg|png|webp)$/.test(rel), 'ไฟล์ไม่ถูกต้อง');
    return path.join(this.config.photoDir, rel);
  }

  async purge() {
    const { photoRetentionDays } = await settingsOf(this.prisma);
    const cutoff = bkkDate(new Date(Date.now() - photoRetentionDays * 86400000));
    const dirs = await fs.readdir(this.config.photoDir).catch(() => [] as string[]);
    let n = 0;
    for (const d of dirs) if (/^\d{4}-\d{2}-\d{2}$/.test(d) && d < cutoff) {
      await fs.rm(path.join(this.config.photoDir, d), { recursive: true, force: true });
      n++;
    }
    if (n) this.log.log(`ลบรูปลงเวลาเก่ากว่า ${cutoff} (${n} วัน)`);
    return n;
  }
}

@Controller()
export class AttendanceController {
  constructor(private prisma: PrismaService, private photos: PhotoStore) {}

  private async me(a: Actor) {
    const e = await this.prisma.employee.findUnique({ where: { username: a.username }, include: { position: { include: { schedule: true } }, schedule: true, site: true } });
    if (!e) throw new NotFoundException('ยังไม่มีทะเบียนพนักงานของผู้ใช้นี้ — แจ้ง HR');
    return e;
  }

  private async scheduleOf(e: any) {
    const s = await settingsOf(this.prisma);
    return e.schedule || e.position?.schedule || (s.defaultScheduleId ? await this.prisma.workSchedule.findUnique({ where: { id: s.defaultScheduleId } }) : null);
  }

  private async siteOf(e: any) {
    if (e.site) return e.site;
    const s = await settingsOf(this.prisma);
    return s.defaultSiteId ? this.prisma.workSite.findUnique({ where: { id: s.defaultSiteId } }) : null;
  }

  private async lastKind(db: any, employeeId: string, date: string): Promise<Kind | null> {
    const p = await db.timePunch.findFirst({ where: { employeeId, workDate: new Date(`${date}T00:00:00Z`) }, orderBy: { at: 'desc' } });
    return (p?.kind as Kind) ?? null;
  }

  // หน้าลงเวลา: ข้อมูลของฉันวันนี้ — ?deviceKey= เพื่อรู้สถานะเครื่องนี้
  @Get('me/today')
  async today(@CurrentActor() a: Actor, @Query('deviceKey') deviceKey?: string) {
    const e = await this.me(a);
    const date = bkkDate(new Date());
    const [schedule, site, punches, settings] = await Promise.all([
      this.scheduleOf(e),
      this.siteOf(e),
      this.prisma.timePunch.findMany({ where: { employeeId: e.id, workDate: new Date(`${date}T00:00:00Z`) }, orderBy: { at: 'asc' }, select: { id: true, kind: true, at: true, source: true, distanceM: true } }),
      settingsOf(this.prisma),
    ]);
    const device = deviceKey ? await this.prisma.device.findUnique({ where: { employeeId_deviceKey: { employeeId: e.id, deviceKey: keyHash(deviceKey) } } }) : null;
    const last = (punches[punches.length - 1]?.kind as Kind) ?? null;
    const { map: leaves } = await leavesFor(this.prisma, [e.id], date, date);
    const holidays = await holidayMap(this.prisma, date, date);
    return {
      employee: { id: e.id, username: e.username, displayName: e.displayName, nickname: e.nickname, status: e.status, geoCheck: e.geoCheck },
      date,
      serverTime: new Date(),
      schedule,
      site: site ? { id: site.id, name: site.name, lat: Number(site.lat), lng: Number(site.lng), radiusM: site.radiusM } : null,
      maxAccuracyM: settings.maxAccuracyM,
      device: device ? { status: device.status, requestedAt: device.requestedAt, reason: device.reason } : null,
      punches,
      next: e.status === 'active' ? nextKinds(last) : [],
      summary: summarizeDay(date, schedule, punches.map((p) => ({ kind: p.kind as Kind, at: p.at })), new Date(), leaves.get(e.id) || [], settings.lunch, holidays.get(date) ?? null),
    };
  }

  @Get('me/history')
  async history(@CurrentActor() a: Actor, @Query('days') daysRaw?: string) {
    const e = await this.me(a);
    const days = Math.min(62, Math.max(1, Number(daysRaw) || 7));
    return this.daysOf([e], days);
  }

  private async daysOf(emps: any[], days: number, toDate = bkkDate(new Date())) {
    const from = dstr(new Date(new Date(`${toDate}T00:00:00Z`).getTime() - (days - 1) * 86400000));
    return this.range(emps, from, toDate);
  }

  private range(emps: any[], from: string, to: string) {
    return attendanceRows(this.prisma, emps, from, to);
  }

  // ---------- เครื่อง ----------
  // ขอผูกมือถือ (ครั้งแรก / เปลี่ยนเครื่อง) → รออนุมัติ · { deviceKey, label }
  @Post('devices/request')
  async requestDevice(@Body() b: any, @CurrentActor() a: Actor) {
    const e = await this.me(a);
    need(e.status === 'active', 'พนักงานลาออกแล้ว');
    const deviceKey = keyHash(b?.deviceKey);
    const label = String(b?.label ?? '').slice(0, 200);
    return this.prisma.$transaction(async (tx) => {
      const cur = await tx.device.findUnique({ where: { employeeId_deviceKey: { employeeId: e.id, deviceKey } } });
      if (cur?.status === 'active' || cur?.status === 'pending') return { status: cur.status };
      const row = cur
        ? await tx.device.update({ where: { id: cur.id }, data: { status: 'pending', label, requestedAt: new Date(), decidedBy: null, decidedAt: null, reason: null } })
        : await tx.device.create({ data: { employeeId: e.id, deviceKey, label } });
      await audit(tx, a.username, 'DEVICE', row.id, 'ขอผูกมือถือลงเวลา', { label });
      return { status: row.status };
    });
  }

  @Get('devices')
  @Can('hr.device.approve')
  devices(@Query('status') status = 'pending') {
    return this.prisma.device.findMany({ where: status === 'all' ? {} : { status }, orderBy: { requestedAt: 'desc' }, take: 300, select: { id: true, label: true, status: true, requestedAt: true, decidedBy: true, decidedAt: true, reason: true, employee: { select: EMP_PUBLIC } } });
  }

  // อนุมัติ = เครื่องเดิมที่ใช้อยู่ของคนนั้นถูกยกเลิก (1 คน 1 เครื่อง)
  @Post('devices/:id/approve')
  @Can('hr.device.approve')
  approveDevice(@Param('id') id: string, @CurrentActor() a: Actor) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    return this.prisma.$transaction(async (tx) => {
      const d = await tx.device.findUnique({ where: { id }, include: { employee: true } });
      need(d && d.status === 'pending', 'ไม่มีคำขอที่รออนุมัติ');
      need(d.employee.username !== a.username, 'อนุมัติเครื่องของตัวเองไม่ได้');
      await tx.device.updateMany({ where: { employeeId: d.employeeId, status: 'active' }, data: { status: 'revoked', decidedBy: a.username, decidedAt: new Date(), reason: 'เปลี่ยนเครื่อง' } });
      const row = await tx.device.update({ where: { id }, data: { status: 'active', decidedBy: a.username, decidedAt: new Date() } });
      await audit(tx, a.username, 'DEVICE', id, `อนุมัติมือถือของ ${d.employee.username}`, { label: d.label });
      return { status: row.status };
    });
  }

  @Post('devices/:id/reject')
  @Can('hr.device.approve')
  rejectDevice(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    const reason = str(b?.reason, 'เหตุผล', 300);
    return this.prisma.$transaction(async (tx) => {
      const d = found(await tx.device.findUnique({ where: { id }, include: { employee: true } }), 'เครื่อง');
      need(['pending', 'active'].includes(d.status), 'เครื่องนี้ไม่ได้ใช้อยู่');
      const status = d.status === 'pending' ? 'rejected' : 'revoked';
      await tx.device.update({ where: { id }, data: { status, decidedBy: a.username, decidedAt: new Date(), reason } });
      await audit(tx, a.username, 'DEVICE', id, `${status === 'rejected' ? 'ไม่อนุมัติ' : 'ยกเลิก'}มือถือของ ${d.employee.username}`, { reason });
      return { status };
    });
  }

  // ---------- ลงเวลา ----------
  // { kind, lat, lng, accuracy, deviceKey, photo: data URL }
  @Post('punch')
  async punch(@Body() b: any, @CurrentActor() a: Actor) {
    const e = await this.me(a);
    return this.record(e, b, a, 'self');
  }

  // ลงแทน (H-03): ใช้มือถือ/พิกัดของคนกด + รูปของพนักงานคนนั้น · { employeeId, kind, lat, lng, accuracy, deviceKey, photo, note? }
  @Post('punch/proxy')
  @Can('hr.punch.proxy')
  async proxy(@Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(b?.employeeId), 'เลือกพนักงาน');
    const e = await this.prisma.employee.findUnique({ where: { id: b.employeeId }, include: { position: { include: { schedule: true } }, schedule: true, site: true } });
    need(e, 'ไม่พบพนักงาน');
    need(e.username !== a.username, 'ลงเวลาของตัวเองใช้ปุ่มลงเวลาปกติ');
    return this.record(e, b, a, 'proxy');
  }

  private async record(e: any, b: any, a: Actor, source: 'self' | 'proxy') {
    const kind = b?.kind as Kind;
    need(KINDS.includes(kind), 'ประเภทการลงเวลาไม่ถูกต้อง');
    const now = new Date();
    const date = bkkDate(now);
    const settings = await settingsOf(this.prisma);
    const checks: any = { at: now.toISOString() };
    const reject = async (reason: string, extra: any = {}) => {
      await this.prisma.$transaction((tx) => audit(tx, a.username, 'PUNCH_REJECTED', e.id, `ไม่รับลงเวลา${KIND_LABEL[kind]}: ${reason}`, { source, kind, ...checks, ...extra }));
      throw new ForbiddenException({ message: reason, code: extra.code || 'REJECTED' });
    };
    if (e.status !== 'active') await reject('พนักงานลาออกแล้ว');

    // (1) เครื่องของคนกด
    const presser = source === 'self' ? e : await this.prisma.employee.findUnique({ where: { username: a.username } });
    if (!presser) await reject('ผู้ลงแทนยังไม่มีทะเบียนพนักงาน/มือถือที่อนุมัติ');
    const dev = await this.prisma.device.findUnique({ where: { employeeId_deviceKey: { employeeId: presser!.id, deviceKey: keyHash(b?.deviceKey) } } });
    checks.device = dev ? dev.status : 'unknown';
    if (dev?.status !== 'active') await reject(dev?.status === 'pending' ? 'มือถือนี้รออนุมัติจาก HR' : 'มือถือนี้ยังไม่ได้ผูก — กดขอผูกเครื่องก่อน', { code: 'DEVICE' });

    // (2) พิกัด — ตั้งรายคนให้ไม่เช็กได้ (H-02) ยกเว้นลงแทนที่ต้องอยู่ที่จุดเสมอ
    const site = await this.siteOf(e);
    const pos = { lat: b?.lat ?? null, lng: b?.lng ?? null, accuracy: b?.accuracy ?? null };
    const g = geoCheck(site ? { lat: Number(site.lat), lng: Number(site.lng), radiusM: site.radiusM } : null, pos, settings.maxAccuracyM);
    checks.geo = { ...g, required: e.geoCheck || source === 'proxy', siteId: site?.id ?? null };
    if (!g.ok && (e.geoCheck || source === 'proxy')) await reject(g.reason, { code: 'GEO' });

    // (3) รูปหน้า
    const photo = decodePhoto(b?.photo, MAX_PHOTO);
    checks.photo = !!photo;
    if (!photo) await reject('ต้องถ่ายรูปหน้าตอนลงเวลา', { code: 'PHOTO' });

    // (4) ลำดับ
    const last = await this.lastKind(this.prisma, e.id, date);
    if (!nextKinds(last).includes(kind)) await reject(`ตอนนี้ลง "${KIND_LABEL[kind]}" ไม่ได้ (ล่าสุด: ${last ? KIND_LABEL[last] : 'ยังไม่ได้ลง'})`, { code: 'SEQUENCE' });

    const photoPath = await this.photos.save(date, photo!);
    return this.prisma.$transaction(async (tx) => {
      // กันกดซ้ำพร้อมกัน: ตรวจลำดับใหม่ในล็อกของพนักงานคนนี้
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'punch:' + e.id}))`;
      need(nextKinds(await this.lastKind(tx, e.id, date)).includes(kind), 'ลงซ้ำ — รีเฟรชหน้าแล้วลองใหม่');
      const lat = pos.lat === null || pos.lat === undefined || !Number.isFinite(Number(pos.lat)) ? null : Math.round(Number(pos.lat) * 1e6) / 1e6;
      const row = await tx.timePunch.create({
        data: {
          employeeId: e.id, kind, at: now, workDate: new Date(`${date}T00:00:00Z`),
          lat, lng: lat === null ? null : Math.round(Number(pos.lng) * 1e6) / 1e6,
          accuracyM: (g as any).accuracyM ?? null, distanceM: (g as any).distanceM ?? null, siteId: site?.id ?? null,
          deviceId: dev!.id, photoPath, source, by: a.username, checks, note: optStr(b?.note, 300),
        },
      });
      await audit(tx, a.username, 'PUNCH', row.id, `${source === 'proxy' ? `ลงแทน ${e.username}: ` : ''}${KIND_LABEL[kind]} ${bkkTime(now)}`, { employee: e.username, distanceM: row.distanceM });
      return { id: row.id, kind, at: row.at, distanceM: row.distanceM, next: nextKinds(kind) };
    });
  }

  // รูปตอนลงเวลา — ของตัวเอง หรือผู้มีสิทธิ์ดูการลงเวลา (เปิดดูลง log)
  @Get('punches/:id/photo')
  async photo(@Param('id') id: string, @CurrentActor() a: Actor, @Res() res: any) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    const p = await this.prisma.timePunch.findUnique({ where: { id }, include: { employee: { select: { username: true } } } });
    if (!p?.photoPath) throw new NotFoundException('ไม่มีรูป');
    if (p.employee.username !== a.username && !can(a, 'hr.attendance.view')) throw new ForbiddenException('ไม่มีสิทธิ์ดูรูปนี้');
    const file = this.photos.file(p.photoPath);
    const ok = await fs.stat(file).then(() => true).catch(() => false);
    if (!ok) throw new NotFoundException('รูปถูกลบตามระยะเก็บแล้ว');
    if (p.employee.username !== a.username) await this.prisma.$transaction((tx) => audit(tx, a.username, 'PHOTO_VIEW', id, `ดูรูปลงเวลาของ ${p.employee.username}`));
    res.setHeader('content-type', p.photoPath.endsWith('.png') ? 'image/png' : p.photoPath.endsWith('.webp') ? 'image/webp' : 'image/jpeg');
    res.setHeader('cache-control', 'private, max-age=300');
    createReadStream(file).pipe(res);
  }

  // ---------- ขอแก้เวลา (H-03) ----------
  // { date: YYYY-MM-DD, kind, time: HH:mm, reason }
  @Post('corrections')
  async requestCorrection(@Body() b: any, @CurrentActor() a: Actor) {
    const e = await this.me(a);
    const date = dstr(dateOnly(b?.date, 'วันที่'));
    need(KINDS.includes(b?.kind), 'ประเภทการลงเวลาไม่ถูกต้อง');
    need(/^([01]\d|2[0-3]):[0-5]\d$/.test(String(b?.time ?? '')), 'เวลาต้องเป็น HH:mm');
    const at = bkkAt(date, b.time);
    need(at.getTime() <= Date.now(), 'ขอลงเวลาในอนาคตไม่ได้');
    need(Date.now() - at.getTime() <= 62 * 86400000, 'ขอแก้ย้อนหลังได้ไม่เกิน 62 วัน');
    const reason = str(b?.reason, 'เหตุผล', 500);
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.timeCorrection.create({ data: { employeeId: e.id, workDate: new Date(`${date}T00:00:00Z`), kind: b.kind, requestedAt: at, reason, requestedBy: a.username } });
      await audit(tx, a.username, 'CORRECTION', row.id, `ขอแก้เวลา ${date} ${KIND_LABEL[b.kind as Kind]} ${b.time}`, { reason });
      return row;
    });
  }

  @Get('corrections')
  async corrections(@CurrentActor() a: Actor, @Query('status') status = 'pending', @Query('mine') mine?: string) {
    const all = can(a, 'hr.correction.approve') && mine !== '1';
    const where: any = { ...(status === 'all' ? {} : { status }), ...(all ? {} : { employee: { username: a.username } }) };
    return this.prisma.timeCorrection.findMany({ where, orderBy: { createdAt: status === 'pending' ? 'asc' : 'desc' }, take: 300, include: { employee: { select: EMP_PUBLIC } } });
  }

  @Post('corrections/:id/cancel')
  cancelCorrection(@Param('id') id: string, @CurrentActor() a: Actor) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    return this.prisma.$transaction(async (tx) => {
      const c = found(await tx.timeCorrection.findUnique({ where: { id } }), 'คำขอ');
      need(c.requestedBy === a.username && c.status === 'pending', 'ยกเลิกได้เฉพาะคำขอของตัวเองที่ยังรอ');
      await tx.timeCorrection.update({ where: { id }, data: { status: 'cancelled', decidedBy: a.username, decidedAt: new Date() } });
      await audit(tx, a.username, 'CORRECTION', id, 'ยกเลิกคำขอแก้เวลา');
      return { status: 'cancelled' };
    });
  }

  // อนุมัติ = เพิ่มรายการลงเวลา source=correction ตามเวลาที่ขอ (รายการเดิมไม่ถูกแก้) · คนขอเองอนุมัติไม่ได้ (DB บังคับ)
  @Post('corrections/:id/approve')
  @Can('hr.correction.approve')
  approveCorrection(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    return this.prisma.$transaction(async (tx) => {
      const c = found(await tx.timeCorrection.findUnique({ where: { id }, include: { employee: true } }), 'คำขอ');
      need(c.status === 'pending', 'คำขอนี้ตัดสินแล้ว');
      need(c.requestedBy !== a.username, 'อนุมัติคำขอของตัวเองไม่ได้');
      await tx.timeCorrection.update({ where: { id }, data: { status: 'approved', decidedBy: a.username, decidedAt: new Date(), decisionNote: optStr(b?.note, 500) } });
      const p = await tx.timePunch.create({ data: { employeeId: c.employeeId, kind: c.kind, at: c.requestedAt, workDate: c.workDate, source: 'correction', by: a.username, correctionId: c.id, checks: { correction: true, reason: c.reason } } });
      await audit(tx, a.username, 'CORRECTION', id, `อนุมัติแก้เวลาของ ${c.employee.username} ${dstr(c.workDate)} ${KIND_LABEL[c.kind as Kind]} ${bkkTime(c.requestedAt)}`, { punchId: p.id });
      return { status: 'approved', punchId: p.id };
    });
  }

  @Post('corrections/:id/reject')
  @Can('hr.correction.approve')
  rejectCorrection(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    const note = str(b?.note, 'เหตุผล', 500);
    return this.prisma.$transaction(async (tx) => {
      const c = found(await tx.timeCorrection.findUnique({ where: { id } }), 'คำขอ');
      need(c.status === 'pending', 'คำขอนี้ตัดสินแล้ว');
      need(c.requestedBy !== a.username, 'ตัดสินคำขอของตัวเองไม่ได้');
      await tx.timeCorrection.update({ where: { id }, data: { status: 'rejected', decidedBy: a.username, decidedAt: new Date(), decisionNote: note } });
      await audit(tx, a.username, 'CORRECTION', id, 'ไม่อนุมัติคำขอแก้เวลา', { note });
      return { status: 'rejected' };
    });
  }

  // ---------- ภาพรวม (หัวหน้า/HR) ----------
  @Get('attendance/day')
  @Can('hr.attendance.view')
  async day(@Query('date') date?: string, @Query('departmentId') departmentId?: string) {
    const d = date ? dstr(dateOnly(date, 'วันที่')) : bkkDate(new Date());
    const emps = await this.prisma.employee.findMany({ where: { status: 'active', ...(departmentId && isUuid(departmentId) ? { departmentId } : {}) }, include: { department: true, position: { include: { schedule: true } }, schedule: true }, orderBy: { displayName: 'asc' } });
    const rows = await this.range(emps, d, d);
    const count = (s: string) => rows.filter((r) => r.status === s).length;
    return { date: d, totals: { employees: rows.length, present: count('present') + count('working'), late: rows.filter((r) => r.late).length, notYet: count('not_yet'), absent: count('absent'), off: count('off'), incomplete: count('incomplete'), leave: count('leave') + count('leave_pending') }, holiday: rows.find((r) => r.holiday)?.holiday ?? null, rows };
  }

  @Get('attendance')
  @Can('hr.attendance.view')
  async list(@Query('from') from: string, @Query('to') to: string, @Query('employeeId') employeeId?: string, @Query('departmentId') departmentId?: string) {
    const f = dstr(dateOnly(from, 'ตั้งแต่'));
    const t = dstr(dateOnly(to, 'ถึง'));
    need(f <= t, 'ช่วงวันที่ไม่ถูกต้อง');
    need((new Date(t).getTime() - new Date(f).getTime()) / 86400000 <= 92, 'ช่วงวันที่ไม่เกิน 93 วัน');
    const where: any = {};
    if (employeeId && isUuid(employeeId)) where.id = employeeId;
    if (departmentId && isUuid(departmentId)) where.departmentId = departmentId;
    const emps = await this.prisma.employee.findMany({ where, include: { department: true, position: { include: { schedule: true } }, schedule: true }, orderBy: { displayName: 'asc' } });
    return this.range(emps, f, t);
  }

  // สรุปสาย/ขาด/ลา ต่อคนต่อช่วง (H-08) — นับสายแยก "ไม่เกิน N นาที" กับ "เกิน N นาที" (ค่าตั้ง lateBucketMinutes) ให้ช่วงเงินเดือนใช้คิดเบี้ยขยัน
  // วันลานับจากใบที่อนุมัติแล้ว (ส่วนที่ตกในช่วง) แยกตามประเภท · วันที่ยังไม่พ้น (ยังไม่มา) ไม่นับขาด
  @Get('attendance/summary')
  @Can('hr.attendance.view')
  async summary(@Query('from') from: string, @Query('to') to: string, @Query('departmentId') departmentId?: string) {
    const rows = await this.list(from, to, undefined, departmentId);
    const f = dstr(dateOnly(from, 'ตั้งแต่'));
    const t = dstr(dateOnly(to, 'ถึง'));
    const settings = await settingsOf(this.prisma);
    const bucket = settings.lateBucketMinutes;
    const emps = await this.prisma.employee.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.employee.id))] } }, include: { position: { include: { schedule: true } }, schedule: true } });
    const defSchedule = settings.defaultScheduleId ? await this.prisma.workSchedule.findUnique({ where: { id: settings.defaultScheduleId } }) : null;
    const { rows: leaves } = await leavesFor(this.prisma, emps.map((e) => e.id), f, t);
    const holidays = await holidayMap(this.prisma, f, t);
    const out = new Map<string, any>();
    for (const r of rows) {
      const k = r.employee.id;
      if (!out.has(k)) out.set(k, { employee: r.employee, workdays: 0, present: 0, late: 0, lateMinutes: 0, lateWithin: 0, lateOver: 0, absent: 0, incomplete: 0, leaveDays: 0, leaveByType: {} as Record<string, number>, pendingLeaves: 0, earlyLeaveMinutes: 0, holidays: 0, holidayWorked: 0 });
      const x = out.get(k);
      if (r.workday) x.workdays++;
      if (r.holiday) {
        x.holidays++;
        if (r.firstIn) x.holidayWorked++;
      }
      if (['present', 'late', 'working', 'incomplete'].includes(r.status)) x.present++;
      if (r.late) {
        x.late++;
        x.lateMinutes += r.lateMinutes;
        if (r.lateMinutes <= bucket) x.lateWithin++;
        else x.lateOver++;
      }
      if (r.status === 'absent') x.absent++;
      if (r.status === 'incomplete') x.incomplete++;
      x.earlyLeaveMinutes += r.earlyLeaveMinutes;
    }
    for (const l of leaves) {
      const x = out.get(l.employeeId);
      if (!x) continue;
      if (l.status === 'pending') {
        x.pendingLeaves++;
        continue;
      }
      const e: any = emps.find((y) => y.id === l.employeeId);
      const d = leaveDaysWithin(l, e?.schedule || e?.position?.schedule || defSchedule, f, t, holidays);
      if (!d) continue;
      x.leaveDays = Math.round((x.leaveDays + d) * 1000) / 1000;
      x.leaveByType[l.leaveType.name] = Math.round(((x.leaveByType[l.leaveType.name] || 0) + d) * 1000) / 1000;
    }
    return { from: f, to: t, lateBucketMinutes: bucket, holidays: holidays.size, rows: [...out.values()].sort((a, b) => a.employee.displayName.localeCompare(b.employee.displayName)) };
  }

  // ส่งออก CSV (UTF-8 BOM เปิดใน Excel ได้)
  @Get('attendance/export.csv')
  @Can('hr.attendance.view')
  async exportCsv(@Query('from') from: string, @Query('to') to: string, @Query('departmentId') departmentId: string | undefined, @CurrentActor() a: Actor, @Res() res: any) {
    const rows = await this.list(from, to, undefined, departmentId);
    const q = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const hhmm = (d: Date | null) => (d ? bkkTime(d) : '');
    const lines = [['วันที่', 'username', 'ชื่อ', 'แผนก', 'สถานะ', 'เข้า', 'ออก', 'สาย (นาที)', 'กลับก่อน (นาที)', 'พัก (นาที)', 'ลา', 'ลงแทน/แก้เวลา'].map(q).join(',')];
    for (const r of rows.sort((x, y) => (x.date === y.date ? x.employee.displayName.localeCompare(y.employee.displayName) : x.date < y.date ? -1 : 1)))
      lines.push([r.date, r.employee.username, r.employee.displayName, r.employee.department, r.statusLabel, hhmm(r.firstIn), hhmm(r.lastOut), r.lateMinutes, r.earlyLeaveMinutes, r.breakMinutes, r.leaves.join(' / '), r.punches.filter((p: any) => p.source !== 'self').map((p: any) => `${p.label}(${p.source === 'proxy' ? 'ลงแทนโดย ' + p.by : 'แก้เวลา'})`).join(' ')].map(q).join(','));
    await this.prisma.$transaction((tx) => audit(tx, a.username, 'EXPORT', '-', `ส่งออกการลงเวลา ${from}–${to}`));
    res.setHeader('content-type', 'text/csv; charset=utf-8');
    res.setHeader('content-disposition', `attachment; filename="attendance-${from}-${to}.csv"`);
    res.send('\ufeff' + lines.join('\r\n'));
  }
}

// สรุปรายวันของพนักงานหลายคนในช่วง from–to (ใช้ร่วม: หน้าลงเวลา, สรุป, โบนัส)
export async function attendanceRows(prisma: PrismaService, emps: any[], from: string, to: string) {
  const punches = await prisma.timePunch.findMany({
    where: { employeeId: { in: emps.map((e) => e.id) }, workDate: { gte: new Date(`${from}T00:00:00Z`), lte: new Date(`${to}T00:00:00Z`) } },
    orderBy: { at: 'asc' },
    select: { id: true, employeeId: true, kind: true, at: true, workDate: true, source: true, by: true, distanceM: true, accuracyM: true, photoPath: true, note: true },
  });
  const now = new Date();
  const out: any[] = [];
  // อ่านค่าตั้ง/เวลางานค่าเริ่มครั้งเดียว และจัดกลุ่มรายการตาม พนักงาน|วันที่ (เดิมถาม DB ทีละคน → ช้าเมื่อพนักงานเยอะ)
  const settings = await settingsOf(prisma);
  const { map: leaves } = await leavesFor(prisma, emps.map((e) => e.id), from, to);
  const holidays = await holidayMap(prisma, from, to);
  const defSchedule = settings.defaultScheduleId ? await prisma.workSchedule.findUnique({ where: { id: settings.defaultScheduleId } }) : null;
  const byKey = new Map<string, typeof punches>();
  for (const p of punches) {
    const k = `${p.employeeId}|${dstr(p.workDate)}`;
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k)!.push(p);
  }
  for (const e of emps) {
    const schedule = e.schedule || e.position?.schedule || defSchedule;
    // นับเฉพาะช่วงที่เป็นพนักงาน: ตั้งแต่วันเริ่มงาน (ไม่ตั้ง = วันที่เพิ่มเข้าระบบ) ถึงวันสุดท้ายที่ทำงาน
    // และไม่ก่อนวันเริ่มใช้ลงเวลา (attendanceStart) — วันก่อนเปิดใช้ไม่มีข้อมูล ไม่นับเป็นขาด (มีลงเวลาวันนั้นจริงยังแสดง)
    const empFirst = e.startDate ? dstr(e.startDate) : bkkDate(e.createdAt);
    const first = settings.attendanceStart && settings.attendanceStart > empFirst ? settings.attendanceStart : empFirst;
    const last = e.resignedOn ? dstr(e.resignedOn) : null;
    for (let t = new Date(`${to}T00:00:00Z`).getTime(); t >= new Date(`${from}T00:00:00Z`).getTime(); t -= 86400000) {
      const date = dstr(new Date(t));
      const ps = byKey.get(`${e.id}|${date}`) || [];
      if (!ps.length && (date < first || (last && date > last))) continue;
      const s = summarizeDay(date, schedule, ps.map((p) => ({ kind: p.kind as Kind, at: p.at })), now, leaves.get(e.id) || [], settings.lunch, holidays.get(date) ?? null);
      out.push({
        employee: { id: e.id, username: e.username, displayName: e.displayName, nickname: e.nickname, department: e.department?.name ?? null },
        ...s,
        statusLabel: STATUS_LABEL[s.status],
        punches: ps.map(({ photoPath, employeeId, workDate, ...p }) => ({ ...p, hasPhoto: !!photoPath, label: KIND_LABEL[p.kind as Kind] })),
      });
    }
  }
  return out;
}

function found<T>(x: T | null | undefined, what: string): T {
  need(x, `ไม่พบ${what}`);
  return x;
}

export type { Tx };
