import { Body, Controller, Get, NotFoundException, Param, Patch, Post, Query } from '@nestjs/common';
import { audit } from './common/audit';
import { Actor, Can, CurrentActor } from './common/auth';
import { date, n, need, optStr, str } from './common/http';
import { PrismaService } from './common/prisma.service';
import { nextDocNo } from './common/doc-number';
import { FleetService } from './fleet.service';
import { fuelEfficiency } from './rules';

const STATUSES = ['active', 'repair', 'inactive', 'sold'];
const OWNERSHIP = ['own', 'rent', 'partner'];
const optInt = (v: any, field: string) => {
  if (v === undefined || v === null || v === '') return null;
  const x = Number(v);
  need(Number.isInteger(x) && x >= 0, `${field} ต้องเป็นจำนวนเต็มไม่ติดลบ`);
  return x;
};
const optNum = (v: any, field: string) => {
  if (v === undefined || v === null || v === '') return null;
  const x = Number(v);
  need(Number.isFinite(x) && x >= 0, `${field} ต้องเป็นตัวเลขไม่ติดลบ`);
  return x;
};
const optDate = (v: any, field: string) => (v === undefined || v === null || v === '' ? null : date(v, field));
const at = (v: any) => {
  if (v === undefined || v === null || v === '') return new Date();
  const d = new Date(String(v));
  need(!isNaN(d.getTime()), 'วันเวลาไม่ถูกต้อง');
  need(d.getTime() <= Date.now() + 3600e3, 'วันเวลาอยู่ในอนาคต');
  return d;
};
const ids = (v: any) => (Array.isArray(v) ? v.map(String).filter((x) => /^[0-9a-f-]{36}$/.test(x)).slice(0, 20) : []);

function vehicleData(b: any, partial: boolean) {
  const d: any = {};
  if (!partial || b.name !== undefined) d.name = str(b.name, 'ชื่อรถ', 100);
  const opt = (k: string, max = 100) => {
    if (b[k] !== undefined) d[k] = optStr(b[k], max);
  };
  ['registration', 'brand', 'model', 'color', 'chassisNo', 'engineNo', 'fuelType'].forEach((k) => opt(k));
  if (b.note !== undefined) d.note = optStr(b.note, 2000);
  if (b.typeId !== undefined) d.typeId = b.typeId || null;
  if (b.ownership !== undefined) {
    need(OWNERSHIP.includes(b.ownership), 'การครอบครองต้องเป็น own | rent | partner');
    d.ownership = b.ownership;
  }
  if (b.year !== undefined) d.year = optInt(b.year, 'ปีรถ');
  if (b.payloadKg !== undefined) d.payloadKg = optInt(b.payloadKg, 'น้ำหนักบรรทุก');
  if (b.crateCapacity !== undefined) d.crateCapacity = optInt(b.crateCapacity, 'จำนวนลังที่ขนได้');
  if (b.acquiredAt !== undefined) d.acquiredAt = optDate(b.acquiredAt, 'วันที่ได้รถ');
  if (b.purchasePrice !== undefined) d.purchasePrice = optNum(b.purchasePrice, 'ราคาซื้อ');
  if (b.photoFileIds !== undefined) d.photoFileIds = ids(b.photoFileIds);
  if (b.status !== undefined) {
    need(STATUSES.includes(b.status), 'สถานะไม่ถูกต้อง');
    d.status = b.status;
  }
  return d;
}

@Controller()
export class VehiclesController {
  constructor(private prisma: PrismaService, private fleet: FleetService) {}

  @Get('vehicles')
  @Can('fleet.view')
  async list(@Query() q: any) {
    const where: any = {};
    if (q.status) where.status = String(q.status);
    else where.status = { not: 'sold' };
    if (q.typeId) where.typeId = String(q.typeId);
    if (q.q) where.OR = ['name', 'registration', 'brand', 'model'].map((k) => ({ [k]: { contains: String(q.q), mode: 'insensitive' } }));
    const rows = await this.prisma.vehicle.findMany({ where, include: { type: true }, orderBy: [{ status: 'asc' }, { name: 'asc' }] });
    const alerts = await this.fleet.alerts();
    return rows.map((v) => {
      const mine = alerts.filter((a) => a.vehicleId === v.id);
      const worst = mine.find((a) => a.level === 'overdue') ? 'overdue' : mine.find((a) => a.level === 'due') ? 'due' : mine.find((a) => a.level === 'soon') ? 'soon' : 'ok';
      return { ...v, alertCount: mine.filter((a) => a.level !== 'info').length, alertLevel: worst, alerts: mine.slice(0, 5) };
    });
  }

  @Get('vehicles/:id')
  @Can('fleet.view')
  async detail(@Param('id') id: string) {
    const v = await this.fleet.vehicle(id);
    const type = v.typeId ? await this.prisma.vehicleType.findUnique({ where: { id: v.typeId } }) : null;
    const [documents, records, mileage, repairs, fuel, inspections, incidents] = await Promise.all([
      this.prisma.vehicleDocument.findMany({ where: { vehicleId: id }, orderBy: [{ typeCode: 'asc' }, { expiryDate: 'desc' }, { createdAt: 'desc' }] }),
      this.prisma.maintenanceRecord.findMany({ where: { vehicleId: id }, orderBy: { doneAt: 'desc' }, take: 100 }),
      this.prisma.mileageReading.findMany({ where: { vehicleId: id }, orderBy: { at: 'desc' }, take: 60 }),
      this.prisma.repair.findMany({ where: { vehicleId: id }, orderBy: { reportedAt: 'desc' }, take: 50 }),
      this.prisma.fuelLog.findMany({ where: { vehicleId: id }, orderBy: { at: 'desc' }, take: 100 }),
      this.prisma.inspection.findMany({ where: { vehicleId: id }, orderBy: { at: 'desc' }, take: 30 }),
      this.prisma.incident.findMany({ where: { vehicleId: id }, orderBy: { at: 'desc' }, take: 50 }),
    ]);
    const items = await this.prisma.maintenanceItem.findMany();
    const iname = new Map(items.map((i) => [i.id, i.name]));
    const due = (await this.fleet.maintenanceFor([v])).get(v.id) || [];
    const efficiency = fuelEfficiency(fuel.map((f) => ({ at: f.at, mileage: f.mileage, liters: f.liters === null ? null : n(f.liters), fullTank: f.fullTank })));
    const alerts = (await this.fleet.alerts()).filter((a) => a.vehicleId === id);
    return { vehicle: { ...v, type }, alerts, documents, maintenance: { due, records: records.map((r) => ({ ...r, itemName: iname.get(r.itemId) })) }, mileage, repairs, fuel, efficiency, inspections, incidents };
  }

  @Post('vehicles')
  @Can('vehicle.manage')
  async create(@Body() b: any, @CurrentActor() a: Actor) {
    const d = vehicleData(b, false);
    if (d.typeId) need(await this.prisma.vehicleType.findUnique({ where: { id: d.typeId } }), 'ไม่พบประเภทรถ');
    const mileage = optInt(b.mileage, 'เลขไมล์') ?? 0;
    const v = await this.prisma.$transaction(async (tx) => {
      const row = await tx.vehicle.create({ data: { ...d, mileage, mileageAt: mileage ? new Date() : null } });
      if (mileage) await tx.mileageReading.create({ data: { vehicleId: row.id, at: new Date(), mileage, source: 'manual', note: 'ไมล์ตอนเพิ่มรถ', by: a.username } });
      await audit(tx, a.username, 'VEHICLE', row.id, 'เพิ่มรถ', { name: row.name, registration: row.registration });
      return row;
    });
    await this.fleet.pushCar(v.id);
    return this.prisma.vehicle.findUnique({ where: { id: v.id } });
  }

  @Patch('vehicles/:id')
  @Can('vehicle.manage')
  async update(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const old = await this.fleet.vehicle(id);
    const d = vehicleData(b, true);
    if (d.typeId) need(await this.prisma.vehicleType.findUnique({ where: { id: d.typeId } }), 'ไม่พบประเภทรถ');
    if (d.status === 'active' && old.status === 'repair') {
      const open = await this.prisma.repair.count({ where: { vehicleId: id, status: 'in_repair' } });
      need(!open, 'รถยังมีงานซ่อมค้าง — ปิดงานซ่อมก่อน');
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.vehicle.update({ where: { id }, data: d });
      const changed = Object.keys(d).filter((k) => JSON.stringify((old as any)[k]) !== JSON.stringify(d[k]));
      if (changed.length) await audit(tx, a.username, 'VEHICLE', id, 'แก้ข้อมูลรถ', { changed, ...(d.status ? { status: `${old.status} → ${d.status}` } : {}) });
    });
    await this.fleet.pushCar(id);
    return this.prisma.vehicle.findUnique({ where: { id } });
  }

  // ---------- เลขไมล์ ----------
  @Post('vehicles/:id/mileage')
  @Can('mileage.record')
  async mileage(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    await this.fleet.vehicle(id);
    const km = optInt(b.mileage, 'เลขไมล์');
    need(km !== null, 'กรอกเลขไมล์');
    const r = await this.prisma.$transaction(async (tx) => {
      const res = await this.fleet.recordMileage(tx, id, km!, at(b.at), 'manual', a.username, { confirm: b.confirm === true, note: optStr(b.note, 500) });
      await audit(tx, a.username, 'MILEAGE', id, 'บันทึกเลขไมล์', { mileage: km, anomaly: res.anomaly });
      return res;
    });
    if (r.raised) await this.fleet.pushCar(id);
    return r.row;
  }

  // ---------- เอกสาร (ภาษี พ.ร.บ. ประกัน ตรอ. ทะเบียน รูป อื่น ๆ) ----------
  // ฉบับใหม่ของชนิดที่มีวันหมด → ฉบับเดิมที่ยังใช้อยู่ถูกต่ออายุ (replacedBy) เก็บประวัติทุกปี
  @Post('vehicles/:id/documents')
  @Can('document.manage')
  async addDocument(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    await this.fleet.vehicle(id);
    const t = await this.prisma.documentType.findUnique({ where: { code: String(b.typeCode || '') } });
    need(t && t.active, 'ไม่พบชนิดเอกสาร');
    const expiryDate = optDate(b.expiryDate, 'วันหมดอายุ');
    if (t.hasExpiry) need(expiryDate, `${t.name} ต้องมีวันหมดอายุ`);
    const startDate = optDate(b.startDate, 'วันเริ่ม');
    if (startDate && expiryDate) need(expiryDate > startDate, 'วันหมดอายุต้องหลังวันเริ่ม');
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.vehicleDocument.create({
        data: { vehicleId: id, typeCode: t.code, docNo: optStr(b.docNo, 80), provider: optStr(b.provider, 120), coverClass: optStr(b.coverClass, 40), premium: optNum(b.premium, 'เบี้ย/ค่าธรรมเนียม'), startDate, expiryDate, fileIds: ids(b.fileIds), note: optStr(b.note, 1000), createdBy: a.username },
      });
      if (t.hasExpiry) await tx.vehicleDocument.updateMany({ where: { vehicleId: id, typeCode: t.code, replacedBy: null, id: { not: row.id }, expiryDate: { lte: expiryDate! } }, data: { replacedBy: row.id } });
      await audit(tx, a.username, 'DOCUMENT', row.id, `บันทึก${t.name}`, { vehicleId: id, expiryDate });
      return row;
    });
  }

  @Patch('documents/:docId')
  @Can('document.manage')
  async editDocument(@Param('docId') docId: string, @Body() b: any, @CurrentActor() a: Actor) {
    const d = await this.prisma.vehicleDocument.findUnique({ where: { id: docId } });
    if (!d) throw new NotFoundException('ไม่พบเอกสาร');
    const data: any = {};
    for (const [k, max] of [['docNo', 80], ['provider', 120], ['coverClass', 40], ['note', 1000]] as const) if (b[k] !== undefined) data[k] = optStr(b[k], max);
    if (b.premium !== undefined) data.premium = optNum(b.premium, 'เบี้ย/ค่าธรรมเนียม');
    if (b.startDate !== undefined) data.startDate = optDate(b.startDate, 'วันเริ่ม');
    if (b.expiryDate !== undefined) data.expiryDate = optDate(b.expiryDate, 'วันหมดอายุ');
    if (b.fileIds !== undefined) data.fileIds = ids(b.fileIds);
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.vehicleDocument.update({ where: { id: docId }, data });
      await audit(tx, a.username, 'DOCUMENT', docId, 'แก้เอกสาร', { fields: Object.keys(data) });
      return row;
    });
  }

  // ---------- บำรุงตามรอบ ----------
  @Post('vehicles/:id/maintenance')
  @Can('maintenance.record')
  async addMaintenance(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    await this.fleet.vehicle(id);
    const itemIds: string[] = Array.isArray(b.itemIds) ? b.itemIds.map(String) : b.itemId ? [String(b.itemId)] : [];
    need(itemIds.length, 'เลือกรายการบำรุง');
    const items = await this.prisma.maintenanceItem.findMany({ where: { id: { in: itemIds } } });
    need(items.length === itemIds.length, 'ไม่พบรายการบำรุงบางรายการ');
    const doneAt = date(b.doneAt || new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10), 'วันที่ทำ');
    const mileage = optInt(b.mileage, 'เลขไมล์');
    const cost = optNum(b.cost, 'ค่าใช้จ่าย');
    const res = await this.prisma.$transaction(async (tx) => {
      const rows = [];
      for (const [i, it] of items.entries()) {
        rows.push(await tx.maintenanceRecord.create({ data: { vehicleId: id, itemId: it.id, doneAt, mileage, cost: i === 0 ? cost : null, shop: optStr(b.shop, 120), note: optStr(b.note, 1000), fileIds: ids(b.fileIds), createdBy: a.username } }));
      }
      let raised = false;
      if (mileage !== null) raised = (await this.fleet.recordMileage(tx, id, mileage, new Date(`${doneAt.toISOString().slice(0, 10)}T12:00:00+07:00`), 'maintenance', a.username, { confirm: b.confirm === true })).raised;
      await audit(tx, a.username, 'MAINTENANCE', id, 'บันทึกบำรุงตามรอบ', { items: items.map((x) => x.name), mileage, cost });
      return { rows, raised };
    });
    if (res.raised) await this.fleet.pushCar(id);
    return res.rows;
  }

  // ---------- น้ำมัน ----------
  @Post('vehicles/:id/fuel')
  @Can('fuel.record')
  async addFuel(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    await this.fleet.vehicle(id);
    const amount = optNum(b.amount, 'ยอดเงิน');
    need(amount !== null && amount > 0, 'กรอกยอดเงิน');
    const liters = optNum(b.liters, 'ลิตร');
    const mileage = optInt(b.mileage, 'เลขไมล์');
    const when = at(b.at);
    const res = await this.prisma.$transaction(async (tx) => {
      const row = await tx.fuelLog.create({ data: { vehicleId: id, at: when, liters, amount, mileage, fullTank: b.fullTank !== false, station: optStr(b.station, 120), driverName: optStr(b.driverName, 100), slipFileIds: ids(b.slipFileIds), by: a.username } });
      let raised = false;
      if (mileage !== null) raised = (await this.fleet.recordMileage(tx, id, mileage, when, 'fuel', a.username, { confirm: b.confirm === true })).raised;
      await audit(tx, a.username, 'FUEL', row.id, 'บันทึกเติมน้ำมัน', { vehicleId: id, liters, amount, mileage });
      return { row, raised };
    });
    if (res.raised) await this.fleet.pushCar(id);
    return res.row;
  }

  // แก้รายการเติมน้ำมัน (เช่น เติมลิตรให้รายการที่ดึงมาจากหน้าคนขับ)
  @Patch('fuel/:fuelId')
  @Can('fuel.record')
  async editFuel(@Param('fuelId') fuelId: string, @Body() b: any, @CurrentActor() a: Actor) {
    const f = await this.prisma.fuelLog.findUnique({ where: { id: fuelId } });
    if (!f) throw new NotFoundException('ไม่พบรายการเติมน้ำมัน');
    const data: any = {};
    if (b.liters !== undefined) data.liters = optNum(b.liters, 'ลิตร');
    if (b.amount !== undefined) data.amount = optNum(b.amount, 'ยอดเงิน');
    if (b.fullTank !== undefined) data.fullTank = b.fullTank === true;
    if (b.station !== undefined) data.station = optStr(b.station, 120);
    if (b.slipFileIds !== undefined) data.slipFileIds = ids(b.slipFileIds);
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.fuelLog.update({ where: { id: fuelId }, data });
      await audit(tx, a.username, 'FUEL', fuelId, 'แก้รายการเติมน้ำมัน', data);
      return row;
    });
  }

  // ---------- ตรวจก่อนออก (ไม่บังคับ) — ข้อไม่ผ่านสร้างใบแจ้งซ่อม ----------
  @Post('vehicles/:id/inspections')
  @Can('inspection.record')
  async inspect(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const v = await this.fleet.vehicle(id);
    const items = await this.prisma.checklistItem.findMany({ where: { active: true }, orderBy: { sortOrder: 'asc' } });
    const given: any[] = Array.isArray(b.results) ? b.results : [];
    const results = items.map((it) => {
      const r = given.find((x) => x && x.itemId === it.id) || {};
      return { itemId: it.id, name: it.name, ok: r.ok !== false, note: optStr(r.note, 300) };
    });
    const failed = results.filter((r) => !r.ok);
    const mileage = optInt(b.mileage, 'เลขไมล์');
    const res = await this.prisma.$transaction(async (tx) => {
      let repairId: string | null = null;
      if (failed.length && b.createRepair !== false) {
        const no = await nextDocNo(tx, 'RP', 5);
        const rp = await tx.repair.create({ data: { no, vehicleId: id, symptom: `ตรวจก่อนออกไม่ผ่าน: ${failed.map((f) => f.name + (f.note ? ` (${f.note})` : '')).join(', ')}`, mileage, reportedBy: a.username, photoIds: ids(b.photoIds) } });
        repairId = rp.id;
        await audit(tx, a.username, 'REPAIR', rp.id, 'แจ้งซ่อมจากการตรวจก่อนออก', { no, vehicle: v.name });
      }
      const row = await tx.inspection.create({ data: { vehicleId: id, mileage, results, passed: !failed.length, repairId, photoIds: ids(b.photoIds), by: a.username } });
      if (repairId) await tx.repair.update({ where: { id: repairId }, data: { inspectionId: row.id } });
      let raised = false;
      if (mileage !== null) raised = (await this.fleet.recordMileage(tx, id, mileage, new Date(), 'manual', a.username, { confirm: b.confirm === true, note: 'ตรวจก่อนออก' })).raised;
      return { row, raised };
    });
    if (res.raised) await this.fleet.pushCar(id);
    return res.row;
  }

  // ---------- อุบัติเหตุ / ใบสั่ง / ความเสียหาย ----------
  @Post('vehicles/:id/incidents')
  @Can('incident.manage')
  async addIncident(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    await this.fleet.vehicle(id);
    need(['accident', 'ticket', 'damage'].includes(b.kind), 'ชนิดต้องเป็น accident | ticket | damage');
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.incident.create({ data: { vehicleId: id, ...this.incidentData(b), kind: b.kind, at: at(b.at), description: str(b.description, 'รายละเอียด', 2000), by: a.username } });
      await audit(tx, a.username, 'INCIDENT', row.id, 'บันทึกอุบัติเหตุ/ใบสั่ง', { vehicleId: id, kind: b.kind });
      return row;
    });
  }

  @Patch('incidents/:incId')
  @Can('incident.manage')
  async editIncident(@Param('incId') incId: string, @Body() b: any, @CurrentActor() a: Actor) {
    const r = await this.prisma.incident.findUnique({ where: { id: incId } });
    if (!r) throw new NotFoundException('ไม่พบรายการ');
    const data: any = this.incidentData(b);
    if (b.description !== undefined) data.description = str(b.description, 'รายละเอียด', 2000);
    if (b.status !== undefined) {
      need(['open', 'closed'].includes(b.status), 'สถานะต้องเป็น open | closed');
      data.status = b.status;
    }
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.incident.update({ where: { id: incId }, data });
      await audit(tx, a.username, 'INCIDENT', incId, 'แก้อุบัติเหตุ/ใบสั่ง', { fields: Object.keys(data) });
      return row;
    });
  }

  private incidentData(b: any) {
    const d: any = {};
    if (b.place !== undefined) d.place = optStr(b.place, 200);
    if (b.driverUserId !== undefined) d.driverUserId = optStr(b.driverUserId, 100);
    if (b.driverName !== undefined) d.driverName = optStr(b.driverName, 100);
    if (b.fine !== undefined) d.fine = optNum(b.fine, 'ค่าปรับ');
    if (b.damageCost !== undefined) d.damageCost = optNum(b.damageCost, 'ค่าเสียหาย');
    if (b.claimNo !== undefined) d.claimNo = optStr(b.claimNo, 60);
    if (b.deductible !== undefined) d.deductible = optNum(b.deductible, 'ค่าเสียหายส่วนแรก');
    if (b.paidBy !== undefined) {
      need(b.paidBy === null || b.paidBy === '' || ['company', 'driver', 'insurance', 'other'].includes(b.paidBy), 'ผู้จ่ายไม่ถูกต้อง');
      d.paidBy = b.paidBy || null;
    }
    if (b.fileIds !== undefined) d.fileIds = ids(b.fileIds);
    return d;
  }
}
