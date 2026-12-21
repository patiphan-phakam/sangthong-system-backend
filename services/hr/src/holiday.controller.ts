// วันหยุดบริษัท (H-14): ตั้งเองต่อปี ใช้กับทุกคน — วันหยุดประจำสัปดาห์อยู่ใน work_schedule (R15-H4 อาทิตย์)
// ผลกับระบบ: วันหยุด = ไม่ใช่วันทำงาน (ไม่สาย/ไม่ขาด), ลาเต็มวันไม่หักวันหยุด, ลาครึ่งวัน/รายชั่วโมงในวันหยุดไม่ได้
// ใบลาที่ยื่นไว้ก่อนเพิ่มวันหยุด: จำนวนวันในใบไม่เปลี่ยน (ใบลาแก้ไม่ได้) — ระบบแจ้งรายการใบที่ทับให้ HR ยกเลิกแล้วยื่นใหม่
import { Body, Controller, Delete, Get, NotFoundException, Param, Patch, Post, Query } from '@nestjs/common';
import { Actor, Can, CurrentActor } from './common/auth';
import { audit } from './common/audit';
import { need, optStr, str } from './common/http';
import { PrismaService } from './common/prisma.service';
import { bkkAt, bkkDate, eachDate, isoWeekday } from './rules';
import { dateOnly } from './setup.controller';

const dstr = (d: Date) => d.toISOString().slice(0, 10);
const D = (s: string) => new Date(`${s}T00:00:00Z`);
// กฎหมายแรงงานกำหนดวันหยุดตามประเพณีไม่น้อยกว่า 13 วัน/ปี (รวมวันแรงงาน) — แสดงเป็นข้อมูลให้ตรวจ ไม่ใช่คำแนะนำทางกฎหมาย
export const LEGAL_MIN_HOLIDAYS = 13;

// วันหยุดบริษัทในช่วง from–to → Map<วันที่, ชื่อ>
export async function holidayMap(db: PrismaService, from: string, to: string) {
  const rows = await db.holiday.findMany({ where: { date: { gte: D(from), lte: D(to) } }, select: { date: true, name: true } });
  return new Map(rows.map((r) => [dstr(r.date), r.name]));
}

// มาทำงานวันหยุดนี้ได้กี่แรง (VAL-0023): 1–3 ทีละ 0.5 · ไม่ส่ง = วันแรงงาน (1 พ.ค.) 2 แรง วันอื่น 1
function multiplier(v: unknown, date?: string) {
  if (v === undefined || v === null || v === '') return date?.slice(5) === '05-01' ? 2 : 1;
  const x = Number(v);
  need(Number.isFinite(x) && x >= 1 && x <= 3 && Math.round(x * 2) === x * 2, 'จำนวนแรง 1–3 (ทีละ 0.5)');
  return x;
}

@Controller()
export class HolidayController {
  constructor(private prisma: PrismaService) {}

  // ใบลา (รอ/อนุมัติ) ที่ทับวันที่ระบุ — ให้ HR รู้ว่าใบไหนนับวันไว้ก่อนมีวันหยุด
  private async leavesOn(dates: string[]) {
    if (!dates.length) return [];
    const rows = await this.prisma.leaveRequest.findMany({
      where: { status: { in: ['pending', 'approved'] }, OR: dates.map((d) => ({ startAt: { lt: new Date(bkkAt(d, '00:00').getTime() + 86400000) }, endAt: { gt: bkkAt(d, '00:00') } })) },
      select: { id: true, unit: true, startDate: true, endDate: true, days: true, status: true, employee: { select: { displayName: true, username: true } }, leaveType: { select: { name: true } } },
      orderBy: { startDate: 'asc' },
    });
    return rows.map((r) => ({ id: r.id, employee: r.employee.displayName, username: r.employee.username, type: r.leaveType.name, unit: r.unit, startDate: dstr(r.startDate), endDate: dstr(r.endDate), days: Number(r.days), status: r.status }));
  }

  private pastReason(dates: string[], reason: unknown) {
    const today = bkkDate(new Date());
    if (dates.some((d) => d < today)) return str(reason, 'เหตุผล (แก้วันหยุดที่ผ่านไปแล้ว กระทบสรุปขาด/สายย้อนหลัง)', 300);
    return optStr(reason, 300);
  }

  // ทุกคนดูได้ (หน้าลาของฉันแสดงวันหยุดปีนี้)
  @Get('holidays')
  @Can('hr.leave')
  async list(@Query('year') yearRaw?: string) {
    const year = Number(yearRaw) || Number(bkkDate(new Date()).slice(0, 4));
    need(year >= 2000 && year <= 2100, 'ปีไม่ถูกต้อง');
    const rows = await this.prisma.holiday.findMany({ where: { date: { gte: D(`${year}-01-01`), lte: D(`${year}-12-31`) } }, orderBy: { date: 'asc' } });
    const items = rows.map((r) => {
      const d = dstr(r.date);
      return { id: r.id, date: d, weekday: isoWeekday(d), name: r.name, note: r.note, payMultiplier: Number(r.payMultiplier), createdBy: r.createdBy, updatedBy: r.updatedBy };
    });
    return { year, count: items.length, legalMin: LEGAL_MIN_HOLIDAYS, items };
  }

  // เพิ่มวันหยุด วันเดียวหรือช่วง { from, to?, name, note?, reason? } — วันที่มีอยู่แล้ว = ไม่รับทั้งชุด
  @Post('holidays')
  @Can('hr.holiday')
  async create(@Body() b: any, @CurrentActor() a: Actor) {
    const from = dstr(dateOnly(b.from, 'วันที่'));
    const to = dstr(dateOnly(b.to || b.from, 'ถึงวันที่'));
    need(to >= from, 'วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่ม');
    const dates = eachDate(from, to);
    need(dates.length <= 31, 'เพิ่มได้ครั้งละไม่เกิน 31 วัน');
    const name = str(b.name, 'ชื่อวันหยุด', 120);
    const note = optStr(b.note, 300);
    const reason = this.pastReason(dates, b.reason);
    const dup = await this.prisma.holiday.findMany({ where: { date: { in: dates.map(D) } }, select: { date: true, name: true } });
    need(!dup.length, `มีวันหยุดอยู่แล้ว: ${dup.map((x) => `${dstr(x.date)} ${x.name}`).join(', ')}`);
    await this.prisma.$transaction(async (tx) => {
      await tx.holiday.createMany({ data: dates.map((d) => ({ date: D(d), name, note, payMultiplier: multiplier(b.payMultiplier, d), createdBy: a.username })) });
      await audit(tx, a.username, 'HOLIDAY', from, `เพิ่มวันหยุด ${name} ${from}${to !== from ? '–' + to : ''}`, { dates, note, reason, payMultiplier: b.payMultiplier ?? null });
    });
    return { created: dates.length, leaves: await this.leavesOn(dates) };
  }

  // คัดลอกวันหยุดจากปีก่อน (วัน/เดือนเดิม) { fromYear, toYear } — ข้ามวันที่มีอยู่แล้ว / 29 ก.พ.
  @Post('holidays/copy')
  @Can('hr.holiday')
  async copy(@Body() b: any, @CurrentActor() a: Actor) {
    const fromYear = Number(b.fromYear), toYear = Number(b.toYear);
    need(fromYear >= 2000 && toYear >= 2000 && fromYear <= 2100 && toYear <= 2100 && fromYear !== toYear, 'ปีไม่ถูกต้อง');
    const src = await this.prisma.holiday.findMany({ where: { date: { gte: D(`${fromYear}-01-01`), lte: D(`${fromYear}-12-31`) } }, orderBy: { date: 'asc' } });
    need(src.length, `ปี ${fromYear} ยังไม่มีวันหยุด`);
    const want = src.map((r) => ({ date: `${toYear}${dstr(r.date).slice(4)}`, name: r.name, note: r.note, payMultiplier: r.payMultiplier })).filter((x) => !isNaN(D(x.date).getTime()) && dstr(D(x.date)) === x.date);
    const have = new Set((await this.prisma.holiday.findMany({ where: { date: { in: want.map((x) => D(x.date)) } }, select: { date: true } })).map((x) => dstr(x.date)));
    const add = want.filter((x) => !have.has(x.date));
    if (add.length)
      await this.prisma.$transaction(async (tx) => {
        await tx.holiday.createMany({ data: add.map((x) => ({ date: D(x.date), name: x.name, note: x.note, payMultiplier: x.payMultiplier, createdBy: a.username })) });
        await audit(tx, a.username, 'HOLIDAY', String(toYear), `คัดลอกวันหยุดจากปี ${fromYear} ไปปี ${toYear} ${add.length} วัน`, { dates: add.map((x) => x.date) });
      });
    return { created: add.length, skipped: src.length - add.length, leaves: await this.leavesOn(add.map((x) => x.date)) };
  }

  // แก้ชื่อ/หมายเหตุ (ย้ายวัน = ลบแล้วเพิ่มใหม่)
  @Patch('holidays/:id')
  @Can('hr.holiday')
  async update(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const old = await this.prisma.holiday.findUnique({ where: { id } });
    if (!old) throw new NotFoundException('ไม่พบวันหยุด');
    const name = str(b.name, 'ชื่อวันหยุด', 120);
    const note = optStr(b.note, 300);
    const payMultiplier = b.payMultiplier === undefined ? Number(old.payMultiplier) : multiplier(b.payMultiplier);
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.holiday.update({ where: { id }, data: { name, note, payMultiplier, updatedBy: a.username } });
      await audit(tx, a.username, 'HOLIDAY', dstr(old.date), `แก้วันหยุด ${dstr(old.date)}`, { from: { name: old.name, note: old.note, payMultiplier: Number(old.payMultiplier) }, to: { name, note, payMultiplier } });
      return { id: row.id, date: dstr(row.date), name: row.name, note: row.note, payMultiplier: Number(row.payMultiplier) };
    });
  }

  // ลบวันหยุด — วันที่ผ่านไปแล้วต้องมีเหตุผล (สรุปขาด/สายย้อนหลังจะเปลี่ยน)
  @Delete('holidays/:id')
  @Can('hr.holiday')
  async remove(@Param('id') id: string, @Query('reason') reasonQ: string | undefined, @Body() b: any, @CurrentActor() a: Actor) {
    const old = await this.prisma.holiday.findUnique({ where: { id } });
    if (!old) throw new NotFoundException('ไม่พบวันหยุด');
    const d = dstr(old.date);
    const reason = this.pastReason([d], b?.reason ?? reasonQ);
    await this.prisma.$transaction(async (tx) => {
      await tx.holiday.delete({ where: { id } });
      await audit(tx, a.username, 'HOLIDAY', d, `ลบวันหยุด ${old.name} ${d}`, { row: { name: old.name, note: old.note, createdBy: old.createdBy }, reason });
    });
    return { deleted: d, leaves: await this.leavesOn([d]) };
  }
}
