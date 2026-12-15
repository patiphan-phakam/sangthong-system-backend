import { Body, Controller, Get, Param, Post, Put, Query } from '@nestjs/common';
import { audit } from './common/audit';
import { Actor, Can, CurrentActor } from './common/auth';
import { date, n, need, optStr, str } from './common/http';
import { PrismaService } from './common/prisma.service';
import { CoreClient } from './core';
import { FleetService } from './fleet.service';
import { fuelEfficiency } from './rules';

const ids = (v: any) => (Array.isArray(v) ? v.map(String).filter((x) => /^[0-9a-f-]{36}$/.test(x)).slice(0, 20) : []);
const optInt = (v: any, f: string) => {
  if (v === undefined || v === null || v === '') return null;
  const x = Number(v);
  need(Number.isInteger(x) && x > 0, `${f} ต้องเป็นจำนวนเต็มมากกว่า 0`);
  return x;
};
const intList = (v: any, f: string) => {
  need(Array.isArray(v) && v.length <= 10, `${f} ต้องเป็นรายการตัวเลข (ไม่เกิน 10)`);
  const out = v.map(Number);
  need(out.every((x: number) => Number.isInteger(x) && x >= 0 && x <= 3650), `${f} ต้องเป็นจำนวนวัน 0–3650`);
  return Array.from(new Set<number>(out)).sort((a, b) => b - a);
};
const range = (q: any) => {
  const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
  const to = q.to || today;
  const from = q.from || `${to.slice(0, 7)}-01`;
  const f = date(from, 'from'), t = date(to, 'to');
  need(t >= f, 'ช่วงวันที่ไม่ถูกต้อง');
  need(t.getTime() - f.getTime() <= 3 * 366 * 864e5, 'ช่วงวันที่ไม่เกิน 3 ปี');
  // ขอบเวลาไทย
  return { from, to, start: new Date(`${from}T00:00:00+07:00`), end: new Date(new Date(`${to}T00:00:00+07:00`).getTime() + 864e5) };
};

@Controller()
export class OpsController {
  constructor(private prisma: PrismaService, private fleet: FleetService, private core: CoreClient) {}

  // ---------- แจ้งเตือน (หน้ารถ + กระดิ่ง) ----------
  @Get('alerts')
  @Can('fleet.view')
  async alerts() {
    const list = await this.fleet.alerts();
    return { count: list.filter((a) => a.level !== 'info' && a.level !== 'ok').length, sync: this.fleet.lastSync, alerts: list };
  }

  @Post('sync')
  @Can('vehicle.manage')
  sync(@CurrentActor() a: Actor) {
    return this.fleet.syncFromCore(a.username);
  }

  // ---------- คนขับ: รายชื่อผู้ใช้จาก core (เฉพาะ id/ชื่อ) + ใบขับขี่ ----------
  @Get('drivers')
  @Can('fleet.view')
  async drivers() {
    const users: any[] = await this.core.call('GET', '/user/options').catch(() => []);
    const lic = await this.prisma.driverLicense.findMany();
    return (users || [])
      .filter((u) => u && u.userId && (u.accountStatus || '').toLowerCase() !== 'inactive')
      .map((u) => ({ userId: u.userId, name: [u.firstName, u.lastName].filter(Boolean).join(' ') || u.username, nickname: u.nickname || null, license: lic.find((l) => l.userId === u.userId) || null }));
  }

  @Get('licenses')
  @Can('fleet.view')
  licenses() {
    return this.prisma.driverLicense.findMany({ orderBy: { name: 'asc' } });
  }

  @Put('licenses/:userId')
  @Can('license.manage')
  async putLicense(@Param('userId') userId: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(/^[\w-]{1,100}$/.test(userId), 'รหัสผู้ใช้ไม่ถูกต้อง');
    const data = {
      name: str(b.name, 'ชื่อคนขับ', 120),
      licenseNo: optStr(b.licenseNo, 40),
      licenseType: optStr(b.licenseType, 60),
      expiryDate: b.expiryDate ? date(b.expiryDate, 'วันหมดอายุ') : null,
      fileIds: ids(b.fileIds),
      note: optStr(b.note, 500),
      updatedBy: a.username,
    };
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.driverLicense.upsert({ where: { userId }, create: { userId, ...data }, update: data });
      await audit(tx, a.username, 'LICENSE', userId, 'บันทึกใบขับขี่', { name: data.name, expiryDate: data.expiryDate });
      return row;
    });
  }

  // ---------- ตั้งค่า ----------
  @Get('settings')
  @Can('fleet.view')
  async settings() {
    const [types, documentTypes, items, plans, checklist] = await Promise.all([
      this.prisma.vehicleType.findMany({ orderBy: { sortOrder: 'asc' } }),
      this.prisma.documentType.findMany({ orderBy: { sortOrder: 'asc' } }),
      this.prisma.maintenanceItem.findMany({ orderBy: { name: 'asc' } }),
      this.prisma.maintenancePlan.findMany(),
      this.prisma.checklistItem.findMany({ orderBy: { sortOrder: 'asc' } }),
    ]);
    return { types, documentTypes, items, plans, checklist, reminders: await this.fleet.reminders() };
  }

  @Put('settings/types')
  @Can('settings.manage')
  async putTypes(@Body() b: any, @CurrentActor() a: Actor) {
    need(Array.isArray(b.types), 'ส่งรายการประเภทรถ');
    return this.prisma.$transaction(async (tx) => {
      for (const [i, t] of b.types.entries()) {
        const data = { name: str(t.name, 'ชื่อประเภท', 80), sortOrder: i + 1, active: t.active !== false };
        if (t.id) await tx.vehicleType.update({ where: { id: t.id }, data });
        else await tx.vehicleType.create({ data });
      }
      await audit(tx, a.username, 'SETTING', 'types', 'แก้ประเภทรถ', { count: b.types.length });
      return tx.vehicleType.findMany({ orderBy: { sortOrder: 'asc' } });
    });
  }

  // ชนิดเอกสาร + การเตือน: remindDays = จุดเตือนล่วงหน้า (เช่น [60,30,7]), repeatDays = เลยกำหนดแล้วเตือนซ้ำทุกกี่วัน
  @Put('settings/document-types')
  @Can('settings.manage')
  async putDocTypes(@Body() b: any, @CurrentActor() a: Actor) {
    need(Array.isArray(b.documentTypes), 'ส่งรายการชนิดเอกสาร');
    return this.prisma.$transaction(async (tx) => {
      for (const [i, t] of b.documentTypes.entries()) {
        const data = { name: str(t.name, 'ชื่อเอกสาร', 80), hasExpiry: t.hasExpiry !== false, remindDays: intList(t.remindDays ?? [], 'วันเตือนล่วงหน้า'), repeatDays: optInt(t.repeatDays, 'เตือนซ้ำทุกกี่วัน'), sortOrder: i + 1, active: t.active !== false };
        if (t.id) await tx.documentType.update({ where: { id: t.id }, data });
        else {
          const code = String(t.code || '').trim();
          need(/^[a-z][a-z0-9_]{1,29}$/.test(code), 'รหัสเอกสารใหม่ต้องเป็นอังกฤษตัวเล็ก/ตัวเลข/_ 2–30 ตัว');
          await tx.documentType.create({ data: { ...data, code } });
        }
      }
      await audit(tx, a.username, 'SETTING', 'document-types', 'แก้ชนิดเอกสาร/การเตือน', { count: b.documentTypes.length });
      return tx.documentType.findMany({ orderBy: { sortOrder: 'asc' } });
    });
  }

  @Put('settings/maintenance-items')
  @Can('settings.manage')
  async putItems(@Body() b: any, @CurrentActor() a: Actor) {
    need(Array.isArray(b.items), 'ส่งรายการบำรุง');
    return this.prisma.$transaction(async (tx) => {
      for (const it of b.items) {
        const data = { name: str(it.name, 'ชื่อรายการ', 100), kmInterval: optInt(it.kmInterval, 'รอบ กม.'), monthInterval: optInt(it.monthInterval, 'รอบเดือน'), active: it.active !== false };
        need(!data.active || data.kmInterval || data.monthInterval, `${data.name}: ตั้งรอบ กม. หรือเดือนอย่างน้อยหนึ่งอย่าง`);
        if (it.id) await tx.maintenanceItem.update({ where: { id: it.id }, data });
        else await tx.maintenanceItem.create({ data });
      }
      await audit(tx, a.username, 'SETTING', 'maintenance-items', 'แก้รายการบำรุง', { count: b.items.length });
      return tx.maintenanceItem.findMany({ orderBy: { name: 'asc' } });
    });
  }

  // แผนบำรุง: ต่อประเภทรถ (typeId) หรือรายคัน (vehicleId) — ส่งทั้งชุดของขอบเขตนั้น (แทนที่ของเดิม)
  @Put('settings/maintenance-plans')
  @Can('settings.manage')
  async putPlans(@Body() b: any, @CurrentActor() a: Actor) {
    const typeId = b.typeId || null, vehicleId = b.vehicleId || null;
    need(!!typeId !== !!vehicleId, 'ระบุ typeId หรือ vehicleId อย่างใดอย่างหนึ่ง');
    need(Array.isArray(b.plans), 'ส่งรายการแผน');
    return this.prisma.$transaction(async (tx) => {
      await tx.maintenancePlan.deleteMany({ where: { typeId, vehicleId } });
      for (const p of b.plans) {
        need(await tx.maintenanceItem.findUnique({ where: { id: String(p.itemId) } }), 'ไม่พบรายการบำรุง');
        await tx.maintenancePlan.create({ data: { itemId: String(p.itemId), typeId, vehicleId, kmInterval: optInt(p.kmInterval, 'รอบ กม.'), monthInterval: optInt(p.monthInterval, 'รอบเดือน'), active: p.active !== false } });
      }
      await audit(tx, a.username, 'SETTING', vehicleId || typeId, vehicleId ? 'ปรับรอบบำรุงรายคัน' : 'ตั้งแม่แบบรอบบำรุงตามประเภท', { count: b.plans.length });
      return tx.maintenancePlan.findMany({ where: { typeId, vehicleId } });
    });
  }

  @Put('settings/checklist')
  @Can('settings.manage')
  async putChecklist(@Body() b: any, @CurrentActor() a: Actor) {
    need(Array.isArray(b.checklist), 'ส่งรายการเช็คลิสต์');
    return this.prisma.$transaction(async (tx) => {
      for (const [i, c] of b.checklist.entries()) {
        const data = { name: str(c.name, 'ชื่อรายการตรวจ', 100), sortOrder: i + 1, active: c.active !== false };
        if (c.id) await tx.checklistItem.update({ where: { id: c.id }, data });
        else await tx.checklistItem.create({ data });
      }
      await audit(tx, a.username, 'SETTING', 'checklist', 'แก้เช็คลิสต์ก่อนออก', { count: b.checklist.length });
      return tx.checklistItem.findMany({ orderBy: { sortOrder: 'asc' } });
    });
  }

  @Put('settings/reminders')
  @Can('settings.manage')
  async putReminders(@Body() b: any, @CurrentActor() a: Actor) {
    const pos = (v: any, f: string, max: number) => {
      const x = Number(v);
      need(Number.isFinite(x) && x >= 0 && x <= max, `${f} ต้องอยู่ระหว่าง 0–${max}`);
      return x;
    };
    const value = {
      maintenanceKm: pos(b.maintenanceKm, 'เตือนก่อนถึงรอบ (กม.)', 100000),
      maintenanceDays: pos(b.maintenanceDays, 'เตือนก่อนถึงรอบ (วัน)', 365),
      licenseDays: intList(b.licenseDays ?? [], 'เตือนใบขับขี่ (วัน)'),
      mileageJumpPerDay: pos(b.mileageJumpPerDay, 'ไมล์ผิดปกติต่อวัน', 100000),
      fuelDeviationPct: pos(b.fuelDeviationPct, 'น้ำมันผิดปกติ (%)', 100),
    };
    return this.prisma.$transaction(async (tx) => {
      await tx.appSetting.upsert({ where: { key: 'reminders' }, create: { key: 'reminders', value, updatedBy: a.username }, update: { value, updatedBy: a.username } });
      await audit(tx, a.username, 'SETTING', 'reminders', 'แก้การเตือน', value);
      return value;
    });
  }

  // ---------- รายงาน ----------
  // ต้นทุนต่อคัน: น้ำมัน + ซ่อม + บำรุง + เอกสาร (ภาษี/พ.ร.บ./ประกัน ตามวันเริ่ม) + อุบัติเหตุ/ใบสั่ง (ส่วนที่บริษัทจ่าย)
  @Get('reports/cost')
  @Can('report.view')
  async cost(@Query() q: any) {
    const r = range(q);
    const [vs, fuel, repairs, maint, docs, inc] = await Promise.all([
      this.prisma.vehicle.findMany({ include: { type: true } }),
      this.prisma.fuelLog.findMany({ where: { at: { gte: r.start, lt: r.end } } }),
      this.prisma.repair.findMany({ where: { status: 'done', endAt: { gte: r.start, lt: r.end } } }),
      this.prisma.maintenanceRecord.findMany({ where: { doneAt: { gte: new Date(`${r.from}T00:00:00Z`), lte: new Date(`${r.to}T00:00:00Z`) }, cost: { not: null }, repairId: null } }),
      this.prisma.vehicleDocument.findMany({ where: { startDate: { gte: new Date(`${r.from}T00:00:00Z`), lte: new Date(`${r.to}T00:00:00Z`) }, premium: { not: null } } }),
      this.prisma.incident.findMany({ where: { at: { gte: r.start, lt: r.end } } }),
    ]);
    const sum = <T>(list: T[], vid: string, f: (x: T) => number) => Math.round(list.filter((x: any) => x.vehicleId === vid).reduce((s, x) => s + f(x), 0) * 100) / 100;
    const rows = vs
      .map((v) => {
        const row = {
          vehicleId: v.id, name: v.name, registration: v.registration, type: v.type?.name ?? null, status: v.status,
          fuel: sum(fuel, v.id, (x) => n(x.amount)),
          repair: sum(repairs, v.id, (x) => n(x.total)),
          maintenance: sum(maint, v.id, (x) => n(x.cost)),
          documents: sum(docs, v.id, (x) => n(x.premium)),
          incidents: sum(inc, v.id, (x) => (x.paidBy === 'company' || !x.paidBy ? n(x.fine) + n(x.deductible) : 0)),
        };
        return { ...row, total: Math.round((row.fuel + row.repair + row.maintenance + row.documents + row.incidents) * 100) / 100 };
      })
      .filter((x) => x.total > 0 || x.status !== 'sold')
      .sort((a, b) => b.total - a.total);
    return { from: r.from, to: r.to, rows };
  }

  // ระยะทางต่อคัน/คนขับ: จากงานคนขับใน core (ไมล์ออก/กลับ) — งานมีหลายคนขับ แบ่งระยะเท่ากัน
  @Get('reports/distance')
  @Can('report.view')
  async distance(@Query() q: any) {
    const r = range(q);
    const trips: any[] = await this.core.feed('trips', { from: r.from, to: r.to });
    const vs = await this.prisma.vehicle.findMany({ where: { coreCarId: { not: null } } });
    const byCar = new Map<string, any>(), byDriver = new Map<string, any>();
    let skipped = 0;
    for (const t of trips) {
      const km = t.milesStart !== null && t.milesEnd !== null ? t.milesEnd - t.milesStart : null;
      if (km === null || km < 0 || km > 3000) {
        skipped++;
        continue;
      }
      const v = vs.find((x) => x.coreCarId === t.carId);
      const ck = v?.id || t.carId;
      const c = byCar.get(ck) || { vehicleId: v?.id ?? null, name: v?.name ?? t.carId, registration: v?.registration ?? null, trips: 0, km: 0 };
      c.trips++;
      c.km += km;
      byCar.set(ck, c);
      const ds: any[] = Array.isArray(t.drivers) && t.drivers.length ? t.drivers : [{ userId: null, name: 'ไม่ระบุ' }];
      for (const d of ds) {
        const k = d.userId || d.name;
        const x = byDriver.get(k) || { userId: d.userId, name: d.name, trips: 0, km: 0 };
        x.trips++;
        x.km = Math.round((x.km + km / ds.length) * 10) / 10;
        byDriver.set(k, x);
      }
    }
    const sort = (m: Map<string, any>) => Array.from(m.values()).sort((a, b) => b.km - a.km);
    return { from: r.from, to: r.to, byVehicle: sort(byCar), byDriver: sort(byDriver), trips: trips.length, skipped };
  }

  // รถถึงรอบ/เลยรอบ (บำรุง + เอกสาร) ณ วันนี้
  @Get('reports/due')
  @Can('report.view')
  async due() {
    const alerts = await this.fleet.alerts();
    return { rows: alerts.filter((a) => (a.kind === 'maintenance' || a.kind === 'document' || a.kind === 'license') && a.level !== 'ok') };
  }

  @Get('reports/repairs')
  @Can('report.view')
  async repairs(@Query() q: any) {
    const r = range(q);
    const rows = await this.prisma.repair.findMany({ where: { reportedAt: { gte: r.start, lt: r.end }, ...(q.vehicleId ? { vehicleId: String(q.vehicleId) } : {}) }, orderBy: { reportedAt: 'desc' } });
    const vs = await this.prisma.vehicle.findMany({ select: { id: true, name: true, registration: true } });
    return { from: r.from, to: r.to, rows: rows.map((x) => ({ ...x, vehicle: vs.find((v) => v.id === x.vehicleId) })), total: Math.round(rows.filter((x) => x.status === 'done').reduce((s, x) => s + n(x.total), 0) * 100) / 100 };
  }

  @Get('reports/fuel')
  @Can('report.view')
  async fuel(@Query() q: any) {
    const r = range(q);
    const vs = await this.prisma.vehicle.findMany({ where: { status: { not: 'sold' } } });
    // ช่วงสิ้นเปลืองต้องใช้ครั้งเต็มถังก่อนช่วง จึงดึงย้อน 60 วัน แล้วกรองช่วงที่จบในช่วงรายงาน
    const logs = await this.prisma.fuelLog.findMany({ where: { at: { gte: new Date(r.start.getTime() - 60 * 864e5), lt: r.end } }, orderBy: { at: 'asc' } });
    const rows = vs.map((v) => {
      const mine = logs.filter((f) => f.vehicleId === v.id);
      const inRange = mine.filter((f) => f.at >= r.start);
      const eff = fuelEfficiency(mine.map((f) => ({ at: f.at, mileage: f.mileage, liters: f.liters === null ? null : n(f.liters), fullTank: f.fullTank }))).filter((e) => e.at >= r.start);
      const km = eff.reduce((s, e) => s + e.km, 0), lit = eff.reduce((s, e) => s + e.liters, 0);
      return {
        vehicleId: v.id, name: v.name, registration: v.registration, fills: inRange.length,
        amount: Math.round(inRange.reduce((s, f) => s + n(f.amount), 0) * 100) / 100,
        liters: Math.round(inRange.reduce((s, f) => s + n(f.liters), 0) * 100) / 100,
        missingLiters: inRange.filter((f) => f.liters === null).length,
        kmPerL: lit > 0 ? Math.round((km / lit) * 100) / 100 : null,
        segments: eff,
      };
    });
    return { from: r.from, to: r.to, rows: rows.filter((x) => x.fills > 0).sort((a, b) => b.amount - a.amount) };
  }
}
