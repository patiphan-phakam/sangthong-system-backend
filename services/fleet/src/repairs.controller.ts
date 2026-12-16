import { Body, Controller, Get, NotFoundException, Param, Patch, Post, Query } from '@nestjs/common';
import { audit } from './common/audit';
import { Actor, Can, CurrentActor } from './common/auth';
import { need, optStr, str } from './common/http';
import { PrismaService } from './common/prisma.service';
import { nextDocNo } from './common/doc-number';
import { FleetService } from './fleet.service';
import { canMove, lineTotal } from './rules';

// แจ้งซ่อม → อนุมัติ (สิทธิ์ repair.approve, ค่าเริ่มพี่แจ็ค) → ส่งซ่อม (รถสถานะ repair, ขึ้นสายส่งไม่ได้) → เสร็จ (รถกลับใช้งาน)
const ids = (v: any) => (Array.isArray(v) ? v.map(String).filter((x) => /^[0-9a-f-]{36}$/.test(x)).slice(0, 20) : []);

function lines(v: any) {
  need(Array.isArray(v), 'รายการซ่อมต้องเป็นรายการ');
  need(v.length <= 100, 'รายการซ่อมเกิน 100 บรรทัด');
  return v.map((l: any, i: number) => {
    const desc = str(l?.desc, `รายการที่ ${i + 1}`, 200);
    const kind = ['part', 'labor', 'other'].includes(l?.kind) ? l.kind : 'other';
    const qty = Number(l?.qty ?? 1), price = Number(l?.price ?? 0);
    need(Number.isFinite(qty) && qty > 0 && Number.isFinite(price) && price >= 0, `จำนวน/ราคา รายการที่ ${i + 1} ไม่ถูกต้อง`);
    return { desc, kind, qty, price };
  });
}

@Controller()
export class RepairsController {
  constructor(private prisma: PrismaService, private fleet: FleetService) {}

  @Get('repairs')
  @Can('fleet.view')
  async list(@Query() q: any) {
    const where: any = {};
    if (q.status) where.status = { in: String(q.status).split(',') };
    if (q.vehicleId) where.vehicleId = String(q.vehicleId);
    const rows = await this.prisma.repair.findMany({ where, orderBy: { reportedAt: 'desc' }, take: Math.min(Number(q.take) || 200, 500) });
    const vs = await this.prisma.vehicle.findMany({ where: { id: { in: Array.from(new Set(rows.map((r) => r.vehicleId))) } }, select: { id: true, name: true, registration: true } });
    return rows.map((r) => ({ ...r, vehicle: vs.find((v) => v.id === r.vehicleId) }));
  }

  @Get('repairs/:id')
  @Can('fleet.view')
  async get(@Param('id') id: string) {
    const r = await this.prisma.repair.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('ไม่พบใบแจ้งซ่อม');
    return { ...r, vehicle: await this.prisma.vehicle.findUnique({ where: { id: r.vehicleId } }) };
  }

  @Post('vehicles/:id/repairs')
  @Can('repair.request')
  async report(@Param('id') vehicleId: string, @Body() b: any, @CurrentActor() a: Actor) {
    const v = await this.fleet.vehicle(vehicleId);
    const mileage = b.mileage === undefined || b.mileage === '' || b.mileage === null ? null : Number(b.mileage);
    if (mileage !== null) need(Number.isInteger(mileage) && mileage >= 0, 'เลขไมล์ไม่ถูกต้อง');
    return this.prisma.$transaction(async (tx) => {
      const no = await nextDocNo(tx, 'RP', 5);
      const row = await tx.repair.create({ data: { no, vehicleId, symptom: str(b.symptom, 'อาการ/สิ่งที่ต้องซ่อม', 2000), mileage, reportedBy: a.username, photoIds: ids(b.photoIds) } });
      await audit(tx, a.username, 'REPAIR', row.id, 'แจ้งซ่อม', { no, vehicle: v.name });
      return row;
    });
  }

  @Post('repairs/:id/decide')
  @Can('repair.approve')
  async decide(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const r = await this.prisma.repair.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('ไม่พบใบแจ้งซ่อม');
    const to = b.approve === true ? 'approved' : 'rejected';
    need(canMove(r.status, to), `ใบนี้สถานะ ${r.status} แล้ว`);
    const note = optStr(b.note, 1000);
    if (to === 'rejected') need(note, 'ใส่เหตุผลที่ไม่อนุมัติ');
    return this.prisma.$transaction(async (tx) => {
      const n = await tx.repair.updateMany({ where: { id, status: r.status }, data: { status: to, decidedBy: a.username, decidedAt: new Date(), decisionNote: note } });
      need(n.count === 1, 'ใบนี้ถูกเปลี่ยนสถานะไปแล้ว — โหลดใหม่');
      await audit(tx, a.username, 'REPAIR', id, to === 'approved' ? 'อนุมัติซ่อม' : 'ไม่อนุมัติซ่อม', { no: r.no, note });
      return tx.repair.findUnique({ where: { id } });
    });
  }

  // บันทึกใบซ่อม: อู่ รายการ อะไหล่/ค่าแรง ใบเสร็จ วันเข้า-ออก · status: in_repair (รถ → ซ่อม) | done (รถ → ใช้งาน) | cancelled
  @Patch('repairs/:id')
  @Can('repair.manage')
  async update(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const r = await this.prisma.repair.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('ไม่พบใบแจ้งซ่อม');
    need(!['done', 'rejected', 'cancelled'].includes(r.status) || b.status === undefined, `ใบนี้ปิดแล้ว (${r.status})`);
    const data: any = {};
    if (b.shop !== undefined) data.shop = optStr(b.shop, 120);
    if (b.note !== undefined) data.note = optStr(b.note, 2000);
    if (b.receiptIds !== undefined) data.receiptIds = ids(b.receiptIds);
    if (b.lines !== undefined) {
      data.lines = lines(b.lines);
      data.total = lineTotal(data.lines);
    }
    const to: string | undefined = b.status;
    if (to !== undefined) {
      need(['in_repair', 'done', 'cancelled'].includes(to) && canMove(r.status, to), `เปลี่ยนจาก ${r.status} เป็น ${to} ไม่ได้`);
      data.status = to;
      if (to === 'in_repair') data.startAt = r.startAt ?? new Date();
      if (to === 'done') {
        data.endAt = new Date();
        data.startAt = r.startAt ?? data.endAt;
      }
    }
    const itemIds: string[] = to === 'done' && Array.isArray(b.maintenanceItemIds) ? b.maintenanceItemIds.map(String) : [];
    const doneMileage = to === 'done' && b.mileage !== undefined && b.mileage !== '' ? Number(b.mileage) : null;
    if (doneMileage !== null) need(Number.isInteger(doneMileage) && doneMileage >= 0, 'เลขไมล์ไม่ถูกต้อง');
    const res = await this.prisma.$transaction(async (tx) => {
      const n = await tx.repair.updateMany({ where: { id, status: r.status }, data });
      need(n.count === 1, 'ใบนี้ถูกเปลี่ยนสถานะไปแล้ว — โหลดใหม่');
      let push = false;
      if (to === 'in_repair') {
        await tx.vehicle.update({ where: { id: r.vehicleId }, data: { status: 'repair' } });
        push = true;
      }
      if (to === 'done' || (to === 'cancelled' && r.status === 'in_repair')) {
        const other = await tx.repair.count({ where: { vehicleId: r.vehicleId, status: 'in_repair', id: { not: id } } });
        const v = await tx.vehicle.findUnique({ where: { id: r.vehicleId } });
        if (!other && v?.status === 'repair') {
          await tx.vehicle.update({ where: { id: r.vehicleId }, data: { status: 'active' } });
          push = true;
        }
      }
      // ซ่อมที่เป็นการบำรุงตามรอบด้วย (เช่นเปลี่ยนน้ำมันเครื่อง) → บันทึกบำรุง นับรอบใหม่
      if (itemIds.length) {
        const items = await tx.maintenanceItem.findMany({ where: { id: { in: itemIds } } });
        const day = new Date(new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10) + 'T00:00:00Z');
        for (const it of items) await tx.maintenanceRecord.create({ data: { vehicleId: r.vehicleId, itemId: it.id, doneAt: day, mileage: doneMileage ?? r.mileage, shop: data.shop ?? r.shop, note: `จากใบซ่อม ${r.no}`, repairId: id, createdBy: a.username } });
      }
      if (doneMileage !== null) push = (await this.fleet.recordMileage(tx, r.vehicleId, doneMileage, new Date(), 'repair', a.username, { confirm: b.confirm === true })).raised || push;
      await audit(tx, a.username, 'REPAIR', id, to ? { in_repair: 'ส่งซ่อม', done: 'ซ่อมเสร็จ', cancelled: 'ยกเลิกใบซ่อม' }[to] : 'แก้ใบซ่อม', { no: r.no, total: data.total, items: itemIds.length });
      return { row: await tx.repair.findUnique({ where: { id } }), push };
    });
    if (res.push) await this.fleet.pushCar(r.vehicleId);
    return res.row;
  }
}
