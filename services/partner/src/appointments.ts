// ตารางนัดผู้แทน (ช่วงที่ 2 — VAL-0020 R19-A1/A2)
// ผู้รับนัดลงช่วงว่าง → ผู้แทนจองช่อง = อนุมัติทันที · ร้านเลื่อน/ยกเลิกได้เลย ผู้แทนเห็นแจ้งเตือนที่หน้าแรก (ไม่ต้องกดรับ)
// ผู้รับนัดที่ผูกชื่อผู้ใช้ core แก้ช่วงว่าง/นัดของตัวเองได้แม้ไม่มีสิทธิ์จัดการตารางนัด
import { Body, Controller, ForbiddenException, Get, HttpCode, Injectable, NotFoundException, Param, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Actor, Can, CurrentActor, Public, can } from './common/auth';
import { audit } from './common/audit';
import { need, optStr, str } from './common/http';
import { PrismaService } from './common/prisma.service';
import { ApptSettings, Span, cleanSettings, freeSlots, overlaps, slotAt, thaiDate, thaiHm, thaiTime, weekly } from './appt-rules';
import { CurrentRep, RepActor, RepGuard } from './rep-auth';

const UUID = /^[0-9a-f-]{36}$/;
const ACTIVE = { not: 'cancelled' };
const MAX_RANGE_DAYS = 62;
// วันเวลาแบบไทยในข้อความที่ผู้แทน/ประวัติเห็น เช่น 24/12/2569 14:00
const when = (d: Date) => { const [y, m, dd] = thaiDate(d).split('-'); return `${dd}/${m}/${Number(y) + 543} ${thaiHm(d)}`; };

function range(from: unknown, to: unknown): { from: Date; to: Date } {
  const f = thaiTime(from, '00:00', 'ตั้งแต่');
  const t = new Date(thaiTime(to, '00:00', 'ถึง').getTime() + 864e5);
  need(t > f && t.getTime() - f.getTime() <= MAX_RANGE_DAYS * 864e5, `ช่วงวันที่ต้องไม่เกิน ${MAX_RANGE_DAYS} วัน`);
  return { from: f, to: t };
}

@Injectable()
export class ApptService {
  constructor(private prisma: PrismaService) {}

  async settings(): Promise<ApptSettings> {
    const row = await this.prisma.appSetting.findUnique({ where: { key: 'appointment' } });
    return cleanSettings(row?.value || {});
  }

  // ล็อกต่อผู้รับนัด ระหว่างตรวจเวลาทับ (กันจองพร้อมกัน)
  lock(tx: any, hostId: string) {
    return tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(hashtext($1))`, `appt:${hostId}`);
  }

  async clash(tx: any, hostId: string, span: Span, exceptId?: string) {
    const rows: any[] = await tx.appointment.findMany({ where: { hostId, status: ACTIVE, startAt: { lt: span.endAt }, endAt: { gt: span.startAt }, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } });
    return rows.length > 0;
  }

  // ช่องว่างของผู้รับนัดในช่วงวัน (ใช้ทั้งฝั่งผู้แทนและฝั่งร้าน)
  async free(hostId: string | null, from: Date, to: Date, s?: ApptSettings) {
    const st = s || (await this.settings());
    const wins = await this.prisma.apptWindow.findMany({ where: { ...(hostId ? { hostId } : {}), cancelledAt: null, host: { active: true }, startAt: { lt: to }, endAt: { gt: from } }, orderBy: { startAt: 'asc' } });
    const taken = await this.prisma.appointment.findMany({ where: { hostId: { in: [...new Set(wins.map((w) => w.hostId))] }, status: ACTIVE, startAt: { lt: to }, endAt: { gt: from } }, select: { hostId: true, startAt: true, endAt: true } });
    return wins.flatMap((w) => freeSlots(w, taken.filter((t) => t.hostId === w.hostId), st).map((x) => ({ hostId: w.hostId, windowId: w.id, startAt: x.startAt, endAt: x.endAt, location: w.location, note: w.note })));
  }

  // ผู้ใช้คนนี้แก้ของผู้รับนัดนี้ได้ไหม (สิทธิ์จัดการ หรือเป็นผู้รับนัดคนนั้นเอง)
  async hostFor(a: Actor, hostId: string) {
    const h = await this.prisma.apptHost.findUnique({ where: { id: hostId } });
    if (!h) throw new NotFoundException('ไม่พบผู้รับนัด');
    if (!can(a, 'partner.appointment.manage') && h.username !== a.username) throw new ForbiddenException('แก้ได้เฉพาะตารางนัดของตัวเอง (หรือผู้มีสิทธิ์จัดการตารางนัด)');
    return h;
  }
}

// ---------------- ฝั่งร้าน (token core) ----------------
@Controller('appt')
export class ApptStaffController {
  constructor(private prisma: PrismaService, private svc: ApptService) {}

  @Can('partner.appointment.view')
  @Get('hosts')
  hosts() {
    return this.prisma.apptHost.findMany({ orderBy: [{ active: 'desc' }, { displayName: 'asc' }] });
  }

  @Can('partner.appointment.manage')
  @Post('hosts')
  async createHost(@Body() b: any, @CurrentActor() a: Actor) {
    const data = await this.hostData(b, true);
    return this.prisma.$transaction(async (tx) => {
      const h = await tx.apptHost.create({ data: { ...data, createdBy: a.username } });
      await audit(tx, a.username, 'APPT_HOST', h.id, 'เพิ่มผู้รับนัด', data);
      return h;
    });
  }

  @Can('partner.appointment.manage')
  @Patch('hosts/:id')
  async updateHost(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(!!(await this.prisma.apptHost.findUnique({ where: { id } })), 'ไม่พบผู้รับนัด');
    const data: any = await this.hostData(b, false, id);
    if (b.active !== undefined) data.active = !!b.active;
    return this.prisma.$transaction(async (tx) => {
      const h = await tx.apptHost.update({ where: { id }, data });
      await audit(tx, a.username, 'APPT_HOST', id, data.active === false ? 'ปิดผู้รับนัด' : 'แก้ผู้รับนัด', data);
      return h;
    });
  }

  // ปฏิทิน: ช่วงว่าง (พร้อมจำนวนช่องว่าง/จองแล้ว) + นัด ในช่วงวัน
  @Can('partner.appointment.view')
  @Get('calendar')
  async calendar(@Query('from') from: string, @Query('to') to: string, @Query('hostId') hostId?: string, @Query('cancelled') cancelled?: string) {
    const r = range(from, to);
    const host = hostId && UUID.test(hostId) ? { hostId } : {};
    const [windows, appts, settings] = await Promise.all([
      this.prisma.apptWindow.findMany({ where: { ...host, cancelledAt: null, startAt: { lt: r.to }, endAt: { gt: r.from } }, orderBy: { startAt: 'asc' } }),
      this.prisma.appointment.findMany({ where: { ...host, ...(cancelled === '1' ? {} : { status: ACTIVE }), startAt: { lt: r.to }, endAt: { gt: r.from } }, orderBy: { startAt: 'asc' } }),
      this.svc.settings(),
    ]);
    const free = await this.svc.free(hostId && UUID.test(hostId) ? hostId : null, r.from, r.to, settings);
    return {
      settings,
      windows: windows.map((w) => ({ ...w, freeSlots: free.filter((f) => f.windowId === w.id).length, booked: appts.filter((x) => x.windowId === w.id && x.status !== 'cancelled').length })),
      appointments: appts,
    };
  }

  @Can('partner.appointment.view')
  @Get('appointments/:id')
  async appointment(@Param('id') id: string) {
    const x = await this.prisma.appointment.findUnique({ where: { id }, include: { host: true } });
    if (!x) throw new NotFoundException('ไม่พบนัด');
    const history = await this.prisma.auditLog.findMany({ where: { entity: 'APPOINTMENT', entityRef: id }, orderBy: { id: 'asc' } });
    return { ...x, history };
  }

  // ช่องว่างของผู้รับนัด (ใช้ตอนเลื่อนนัด)
  @Can('partner.appointment.view')
  @Get('free')
  async free(@Query('hostId') hostId: string, @Query('from') from: string, @Query('to') to: string) {
    need(UUID.test(String(hostId)), 'เลือกผู้รับนัด');
    const r = range(from, to);
    return this.svc.free(hostId, r.from, r.to, { ...(await this.svc.settings()), minLeadHours: 0 });
  }

  // ลงช่วงว่าง (ทำซ้ำทุกสัปดาห์ได้ไม่เกิน 26 สัปดาห์) — ช่วงของผู้รับนัดคนเดียวกันทับกันไม่ได้
  @Can('partner.appointment.view')
  @Post('windows')
  async createWindow(@Body() b: any, @CurrentActor() a: Actor) {
    need(UUID.test(String(b.hostId)), 'เลือกผู้รับนัด');
    const host = await this.svc.hostFor(a, b.hostId);
    need(host.active, 'ผู้รับนัดนี้ปิดอยู่');
    const first = { startAt: thaiTime(b.date, b.start, 'เวลาเริ่ม'), endAt: thaiTime(b.date, b.end, 'เวลาจบ') };
    need(first.endAt > first.startAt, 'เวลาจบต้องหลังเวลาเริ่ม');
    const slotMinutes = Math.round(Number(b.slotMinutes));
    need(Number.isFinite(slotMinutes) && slotMinutes >= 5 && slotMinutes <= 480, 'ความยาวต่อนัด 5–480 นาที');
    need(first.endAt.getTime() - first.startAt.getTime() >= slotMinutes * 60_000, 'ช่วงเวลาสั้นกว่าความยาวต่อนัด');
    need(first.startAt > new Date(), 'ลงช่วงว่างย้อนหลังไม่ได้');
    const repeat = Math.round(Number(b.repeatWeeks || 0));
    need(Number.isFinite(repeat) && repeat >= 0 && repeat <= 26, 'ทำซ้ำได้ 0–26 สัปดาห์');
    const location = str(b.location || host.defaultLocation || '', 'สถานที่', 200);
    const note = optStr(b.note, 500);
    const spans = weekly(first, repeat);
    const seriesId = repeat ? randomUUID() : null;
    return this.prisma.$transaction(async (tx) => {
      await this.svc.lock(tx, host.id);
      const exist = await tx.apptWindow.findMany({ where: { hostId: host.id, cancelledAt: null, startAt: { lt: spans[spans.length - 1].endAt }, endAt: { gt: spans[0].startAt } } });
      const bad = spans.find((s) => exist.some((e) => overlaps(s, e)));
      need(!bad, `ช่วงว่างทับกับที่ลงไว้แล้ว (${bad && when(bad.startAt)})`);
      const rows = [];
      for (const s of spans) rows.push(await tx.apptWindow.create({ data: { hostId: host.id, startAt: s.startAt, endAt: s.endAt, slotMinutes, location, note, seriesId, createdBy: a.username } }));
      await audit(tx, a.username, 'APPT_HOST', host.id, `ลงช่วงว่าง ${spans.length} ช่วง`, { from: when(first.startAt), to: thaiHm(first.endAt), slotMinutes, repeatWeeks: repeat, location });
      return rows;
    });
  }

  // ปิดช่วงว่าง — ต้องเลื่อน/ยกเลิกนัดในช่วงก่อน · series=1 = ปิดช่วงนี้และช่วงถัดไปของชุดเดียวกัน
  @Can('partner.appointment.view')
  @Post('windows/:id/cancel')
  @HttpCode(200)
  async cancelWindow(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const w = await this.prisma.apptWindow.findUnique({ where: { id } });
    if (!w || w.cancelledAt) throw new NotFoundException('ไม่พบช่วงว่าง');
    await this.svc.hostFor(a, w.hostId);
    const ids = b?.series && w.seriesId ? (await this.prisma.apptWindow.findMany({ where: { seriesId: w.seriesId, cancelledAt: null, startAt: { gte: w.startAt } }, select: { id: true } })).map((x) => x.id) : [id];
    return this.prisma.$transaction(async (tx) => {
      const busy = await tx.appointment.count({ where: { windowId: { in: ids }, status: 'approved' } });
      need(!busy, `มีนัดอยู่ในช่วงนี้ ${busy} นัด — เลื่อนหรือยกเลิกนัดก่อน`);
      await tx.apptWindow.updateMany({ where: { id: { in: ids } }, data: { cancelledAt: new Date(), cancelledBy: a.username } });
      await audit(tx, a.username, 'APPT_HOST', w.hostId, `ปิดช่วงว่าง ${ids.length} ช่วง`, { from: when(w.startAt) });
      return { closed: ids.length };
    });
  }

  // เลื่อนนัด — ร้านเลื่อนได้เลย (ผู้แทนไม่ต้องกดรับ R19-A2) · ไปช่องว่างของผู้รับนัดคนเดิมหรือคนอื่น หรือเวลาที่กำหนดเอง
  @Can('partner.appointment.view')
  @Post('appointments/:id/reschedule')
  @HttpCode(200)
  async reschedule(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const x = await this.prisma.appointment.findUnique({ where: { id } });
    if (!x) throw new NotFoundException('ไม่พบนัด');
    need(x.status === 'approved', 'นัดนี้จบ/ยกเลิกแล้ว');
    await this.svc.hostFor(a, x.hostId);
    const hostId = b.hostId && UUID.test(String(b.hostId)) ? String(b.hostId) : x.hostId;
    const host = hostId === x.hostId ? null : await this.svc.hostFor(a, hostId);
    if (host) need(host.active, 'ผู้รับนัดนี้ปิดอยู่');
    const startAt = thaiTime(b.date, b.start, 'เวลาใหม่');
    const minutes = Math.round(Number(b.minutes || (x.endAt.getTime() - x.startAt.getTime()) / 60_000));
    need(Number.isFinite(minutes) && minutes >= 5 && minutes <= 480, 'ความยาวนัด 5–480 นาที');
    need(startAt > new Date(), 'เลื่อนไปเวลาที่ผ่านมาแล้วไม่ได้');
    const span = { startAt, endAt: new Date(startAt.getTime() + minutes * 60_000) };
    const reason = optStr(b.reason, 500);
    const location = optStr(b.location, 200);
    return this.prisma.$transaction(async (tx) => {
      await this.svc.lock(tx, hostId);
      need(!(await this.svc.clash(tx, hostId, span, id)), 'เวลานี้มีนัดอื่นแล้ว');
      const win = await tx.apptWindow.findFirst({ where: { hostId, cancelledAt: null, startAt: { lte: span.startAt }, endAt: { gte: span.endAt } } });
      const text = `ร้านเลื่อนนัดจาก ${when(x.startAt)} เป็น ${when(span.startAt)}${host ? ` (ผู้รับนัด ${host.displayName})` : ''}${reason ? ` — ${reason}` : ''}`;
      const y = await tx.appointment.update({
        where: { id },
        data: { hostId, windowId: win?.id || null, startAt: span.startAt, endAt: span.endAt, location: location || win?.location || x.location, rescheduleCount: { increment: 1 }, repNotice: 'rescheduled', repNoticeText: text.slice(0, 500), staffNotice: null },
      });
      await audit(tx, a.username, 'APPOINTMENT', id, 'เลื่อนนัด', { from: when(x.startAt), to: when(span.startAt), hostId, minutes, reason });
      return y;
    });
  }

  @Can('partner.appointment.view')
  @Post('appointments/:id/cancel')
  @HttpCode(200)
  async cancel(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const x = await this.prisma.appointment.findUnique({ where: { id } });
    if (!x) throw new NotFoundException('ไม่พบนัด');
    need(x.status === 'approved', 'นัดนี้จบ/ยกเลิกแล้ว');
    await this.svc.hostFor(a, x.hostId);
    const reason = str(b?.reason, 'เหตุผลที่ยกเลิก', 500);
    return this.prisma.$transaction(async (tx) => {
      const y = await tx.appointment.update({ where: { id }, data: { status: 'cancelled', cancelledBy: a.username, cancelReason: reason, cancelledAt: new Date(), repNotice: 'cancelled', repNoticeText: `ร้านยกเลิกนัด ${when(x.startAt)} — ${reason}`.slice(0, 500), staffNotice: null } });
      await audit(tx, a.username, 'APPOINTMENT', id, 'ร้านยกเลิกนัด', { reason });
      return y;
    });
  }

  // หลังถึงเวลานัด: มาตามนัด / ไม่มา + บันทึกผล
  @Can('partner.appointment.view')
  @Post('appointments/:id/result')
  @HttpCode(200)
  async result(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const x = await this.prisma.appointment.findUnique({ where: { id } });
    if (!x) throw new NotFoundException('ไม่พบนัด');
    need(x.status !== 'cancelled', 'นัดนี้ยกเลิกแล้ว');
    await this.svc.hostFor(a, x.hostId);
    need(['done', 'no_show'].includes(b?.status), 'เลือก มาตามนัด หรือ ไม่มา');
    need(x.startAt <= new Date(), 'ยังไม่ถึงเวลานัด');
    const resultNote = optStr(b.note, 1000);
    return this.prisma.$transaction(async (tx) => {
      const y = await tx.appointment.update({ where: { id }, data: { status: b.status, resultNote, staffNotice: null } });
      await audit(tx, a.username, 'APPOINTMENT', id, b.status === 'done' ? 'บันทึก: มาตามนัด' : 'บันทึก: ผู้แทนไม่มา', { note: resultNote });
      return y;
    });
  }

  // รับทราบนัดใหม่/ที่ผู้แทนยกเลิก (กระดิ่งหายเมื่อรับทราบครบ)
  @Can('partner.appointment.view')
  @Post('seen')
  @HttpCode(200)
  async seen(@Body() b: any, @CurrentActor() a: Actor) {
    const ids = Array.isArray(b?.ids) ? b.ids.map(String).filter((x: string) => UUID.test(x)).slice(0, 200) : [];
    need(ids.length, 'ไม่มีรายการ');
    const rows = await this.prisma.appointment.findMany({ where: { id: { in: ids }, staffNotice: { not: null } }, select: { id: true, hostId: true } });
    const allowed: string[] = [];
    for (const r of rows) if (await this.svc.hostFor(a, r.hostId).then(() => true, () => false)) allowed.push(r.id);
    await this.prisma.appointment.updateMany({ where: { id: { in: allowed } }, data: { staffNotice: null } });
    return { seen: allowed.length };
  }

  @Can('partner.appointment.view')
  @Get('settings')
  settings() {
    return this.svc.settings();
  }

  @Can('partner.appointment.manage')
  @Put('settings')
  async saveSettings(@Body() b: any, @CurrentActor() a: Actor) {
    const value = cleanSettings(b);
    await this.prisma.$transaction(async (tx) => {
      await tx.appSetting.upsert({ where: { key: 'appointment' }, create: { key: 'appointment', value: value as any, updatedBy: a.username }, update: { value: value as any, updatedBy: a.username } });
      await audit(tx, a.username, 'SETTING', 'appointment', 'ตั้งค่าตารางนัด', value);
    });
    return value;
  }

  private async hostData(b: any, create: boolean, id?: string) {
    const d: any = {};
    if (create || b.displayName !== undefined) d.displayName = str(b.displayName, 'ชื่อผู้รับนัด', 120);
    if (b.username !== undefined) {
      d.username = optStr(b.username, 100)?.toLowerCase() || null;
      if (d.username) {
        const other = await this.prisma.apptHost.findUnique({ where: { username: d.username } });
        need(!other || other.id === id, 'ผู้ใช้นี้เป็นผู้รับนัดอยู่แล้ว');
      }
    }
    if (b.defaultLocation !== undefined) d.defaultLocation = optStr(b.defaultLocation, 200);
    if (b.note !== undefined) d.note = optStr(b.note, 500);
    return d;
  }
}

// ---------------- ฝั่งผู้แทน (cookie) ----------------
const repView = (x: any) => ({
  id: x.id, hostId: x.hostId, hostName: x.host?.displayName, startAt: x.startAt, endAt: x.endAt, location: x.location, repId: x.purchasingRepId, supplierName: x.supplierName, departmentName: x.departmentName,
  topic: x.topic, note: x.note, status: x.status, cancelledBy: x.cancelledBy ? (x.cancelledBy.startsWith('rep:') ? 'rep' : 'shop') : null, cancelReason: x.cancelReason, rescheduleCount: x.rescheduleCount, notice: x.repNotice, noticeText: x.repNoticeText, createdAt: x.createdAt,
});

@Controller('rep/appt')
export class ApptRepController {
  constructor(private prisma: PrismaService, private svc: ApptService) {}

  // ผู้รับนัดที่เปิดอยู่ + ช่องว่างในช่วงวัน (ไม่เห็นนัดของผู้แทนคนอื่น — ช่องที่ถูกจองแล้วไม่แสดง)
  @Public()
  @UseGuards(RepGuard)
  @Get('slots')
  async slots(@Query('from') from: string, @Query('to') to: string, @Query('hostId') hostId?: string) {
    const r = range(from, to);
    const [hosts, settings] = await Promise.all([this.prisma.apptHost.findMany({ where: { active: true }, orderBy: { displayName: 'asc' }, select: { id: true, displayName: true, defaultLocation: true, note: true } }), this.svc.settings()]);
    const slots = await this.svc.free(hostId && UUID.test(hostId) ? hostId : null, r.from, r.to, settings);
    return { hosts, settings, slots: slots.map(({ windowId, ...s }) => s) };
  }

  @Public()
  @UseGuards(RepGuard)
  @Get('mine')
  async mine(@CurrentRep() r: RepActor) {
    const rows = await this.prisma.appointment.findMany({ where: { accountId: r.accountId, OR: [{ startAt: { gte: new Date(Date.now() - 60 * 864e5) } }, { repNotice: { not: null } }] }, orderBy: { startAt: 'desc' }, take: 200, include: { host: { select: { displayName: true } } } });
    return rows.map(repView);
  }

  // จองช่อง = อนุมัติทันที (R19-A2) · ต้องเป็นช่องของช่วงว่างที่เปิดอยู่ ตรงเวลาช่อง และยังว่าง
  @Public()
  @UseGuards(RepGuard)
  @Post()
  @HttpCode(200)
  async book(@CurrentRep() r: RepActor, @Body() b: any) {
    need(UUID.test(String(b?.hostId)) && UUID.test(String(b?.repId)), 'เลือกผู้รับนัดและบริษัท');
    need(r.repIds.includes(b.repId), 'บริษัท/แผนกนี้ไม่ได้ผูกกับบัญชีของคุณ');
    const startAt = new Date(String(b.startAt || ''));
    need(!isNaN(startAt.getTime()), 'เลือกเวลานัด');
    const topic = str(b.topic, 'เรื่องที่จะคุย', 200);
    const note = optStr(b.note, 1000);
    const settings = await this.svc.settings();
    const link = await this.prisma.repAccountRep.findFirst({ where: { accountId: r.accountId, purchasingRepId: b.repId } });
    if (!link) throw new NotFoundException('ไม่พบบริษัท');
    return this.prisma.$transaction(async (tx) => {
      await this.svc.lock(tx, b.hostId);
      const win = await tx.apptWindow.findFirst({ where: { hostId: b.hostId, cancelledAt: null, host: { active: true }, startAt: { lte: startAt }, endAt: { gt: startAt } } });
      const slot = win && slotAt(win, startAt);
      need(slot, 'ช่องเวลานี้ไม่เปิดให้จองแล้ว — เลือกใหม่');
      need(freeSlots(win, [], settings).some((s) => s.startAt.getTime() === startAt.getTime()), `จองได้ล่วงหน้าอย่างน้อย ${settings.minLeadHours} ชม. และไม่เกิน ${settings.maxAdvanceDays} วัน`);
      need(!(await this.svc.clash(tx, b.hostId, slot)), 'ช่องนี้มีคนจองแล้ว — เลือกช่องอื่น');
      const x = await tx.appointment.create({
        data: {
          hostId: b.hostId, windowId: win.id, startAt: slot.startAt, endAt: slot.endAt, location: win.location, accountId: r.accountId, accountName: r.displayName,
          purchasingRepId: link.purchasingRepId, supplierId: link.supplierId, supplierName: link.supplierName, departmentName: link.departmentName, topic, note, staffNotice: 'booked',
        },
        include: { host: { select: { displayName: true } } },
      });
      await audit(tx, `rep:${r.username}`, 'APPOINTMENT', x.id, 'ผู้แทนจองนัด (อนุมัติอัตโนมัติ)', { at: when(slot.startAt), supplier: link.supplierName, topic });
      return repView(x);
    });
  }

  @Public()
  @UseGuards(RepGuard)
  @Post(':id/cancel')
  @HttpCode(200)
  async cancel(@CurrentRep() r: RepActor, @Param('id') id: string, @Body() b: any) {
    const x = await this.prisma.appointment.findUnique({ where: { id } });
    if (!x || x.accountId !== r.accountId) throw new NotFoundException('ไม่พบนัด');
    need(x.status === 'approved', 'นัดนี้จบ/ยกเลิกแล้ว');
    need(x.startAt > new Date(), 'เลยเวลานัดแล้ว — ติดต่อร้าน');
    const reason = str(b?.reason, 'เหตุผลที่ยกเลิก', 500);
    return this.prisma.$transaction(async (tx) => {
      const y = await tx.appointment.update({ where: { id }, data: { status: 'cancelled', cancelledBy: `rep:${r.username}`, cancelReason: reason, cancelledAt: new Date(), staffNotice: 'cancelled', repNotice: null, repNoticeText: null }, include: { host: { select: { displayName: true } } } });
      await audit(tx, `rep:${r.username}`, 'APPOINTMENT', id, 'ผู้แทนยกเลิกนัด', { reason });
      return repView(y);
    });
  }

  // ผู้แทนเปิดดูการเปลี่ยนแปลงจากร้านแล้ว (ไม่ใช่การยินยอม — ร้านเลื่อนได้เลย)
  @Public()
  @UseGuards(RepGuard)
  @Post(':id/ack')
  @HttpCode(200)
  async ack(@CurrentRep() r: RepActor, @Param('id') id: string) {
    const n = await this.prisma.appointment.updateMany({ where: { id, accountId: r.accountId, repNotice: { not: null } }, data: { repNotice: null } });
    return { ok: n.count === 1 };
  }
}

// สรุปให้หน้าแรกผู้แทน
export async function repApptSummary(prisma: PrismaService, accountId: string) {
  const now = new Date();
  const [upcoming, notices] = await Promise.all([
    prisma.appointment.findMany({ where: { accountId, status: 'approved', endAt: { gte: now } }, orderBy: { startAt: 'asc' }, take: 5, include: { host: { select: { displayName: true } } } }),
    prisma.appointment.findMany({ where: { accountId, repNotice: { not: null } }, orderBy: { updatedAt: 'desc' }, take: 20, include: { host: { select: { displayName: true } } } }),
  ]);
  return { upcoming: upcoming.map(repView), notices: notices.map(repView) };
}
