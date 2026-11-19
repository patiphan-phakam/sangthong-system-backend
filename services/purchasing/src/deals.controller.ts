import { Body, ConflictException, Controller, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { Actor, CurrentActor, Roles } from './common/auth';
import { attach, parsePhotos } from './common/attach';
import { audit } from './common/audit';
import { date, n, need, num, str } from './common/http';
import { PrismaService } from './common/prisma.service';
import { dealInfo } from './deal-calc';
import { dealInclude, parseDeal, toDef } from './deals';
import { attachmentsOf } from './agreements.controller';

// ดีลรายสินค้า (spec 3.8) — ผู้จัดซื้อ/ผู้อนุมัติแก้ได้; ดีลจากผู้แทนต้องตรวจก่อนใช้
@Controller()
export class DealsController {
  constructor(private prisma: PrismaService) {}

  // ดีลของสินค้า หรือของผู้ขาย (ผ่านการตั้งค่าสินค้า) — all=1 รวมที่ปิด/หมดช่วง
  @Get('deals')
  async list(@Query('proId') proId?: string, @Query('supplierId') supplierId?: string, @Query('all') all?: string) {
    let proIds: string[] | undefined;
    if (supplierId) proIds = (await this.prisma.productPurchaseSetting.findMany({ where: { supplierId }, select: { proId: true } })).map((s) => s.proId);
    const rows = await this.prisma.deal.findMany({
      where: { ...(proId ? { proId } : {}), ...(proIds ? { proId: { in: proIds } } : {}), ...(all ? {} : { active: true }) },
      orderBy: [{ proId: 'asc' }, { minQty: 'asc' }],
      include: dealInclude,
      take: 1000,
    });
    return rows.map((d) => ({ ...d, def: toDef(d) }));
  }

  // คำนวณสด: จำนวน (หน่วยย่อย) + ราคา/หน่วยย่อย + ตัวเลือกดีล → ราคาสุทธิ แถม ดีลถัดไป
  @Post('deals/preview')
  async preview(@Body() b: any) {
    const proId = str(b.proId, 'สินค้า', 100);
    const rows = await this.prisma.deal.findMany({ where: { proId }, include: dealInclude });
    return dealInfo(proId, rows.map(toDef), num(b.qtyBase, 'จำนวน', { min: 0 }), num(b.price ?? 0, 'ราคา', { min: 0 }), b.sel || 'auto');
  }

  @Roles('buyer', 'approver')
  @Post('deals')
  create(@Body() b: any, @CurrentActor() a: Actor) {
    const proId = str(b.proId, 'สินค้า', 100);
    const { deal, frees, discounts } = parseDeal(b);
    return this.prisma.$transaction(async (tx) => {
      const dup = await tx.deal.findUnique({ where: { proId_name: { proId, name: deal.name } } });
      if (dup) throw new ConflictException(`สินค้านี้มีดีลชื่อ "${deal.name}" แล้ว`);
      const row = await tx.deal.create({
        data: { ...deal, proId, createdBy: a.username, frees: { create: frees }, discounts: { create: discounts } } as any,
        include: dealInclude,
      });
      await audit(tx, a.username, 'DEAL', proId, 'เพิ่มดีล', { name: deal.name, def: toDef(row) });
      return row;
    });
  }

  @Roles('buyer', 'approver')
  @Put('deals/:id')
  update(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const { deal, frees, discounts } = parseDeal(b);
    return this.prisma.$transaction(async (tx) => {
      const old = await tx.deal.findUnique({ where: { id }, include: dealInclude });
      if (!old) throw new NotFoundException('ไม่พบดีล');
      if (deal.name !== old.name) {
        const dup = await tx.deal.findUnique({ where: { proId_name: { proId: old.proId, name: deal.name } } });
        if (dup) throw new ConflictException(`สินค้านี้มีดีลชื่อ "${deal.name}" แล้ว`);
      }
      await tx.dealFree.deleteMany({ where: { dealId: id } });
      await tx.dealDiscount.deleteMany({ where: { dealId: id } });
      const row = await tx.deal.update({
        where: { id },
        data: { ...deal, active: b.active === undefined ? old.active : !!b.active, frees: { create: frees }, discounts: { create: discounts } } as any,
        include: dealInclude,
      });
      await audit(tx, a.username, 'DEAL', old.proId, 'แก้ดีล', { before: toDef(old), after: toDef(row) });
      return row;
    });
  }

  // ปิดใช้ (ไม่ลบ — PO เก่ายังอ้างถึงได้)
  @Roles('buyer', 'approver')
  @Post('deals/:id/active')
  async setActive(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.deal.update({ where: { id }, data: { active: !!b.active } });
      await audit(tx, a.username, 'DEAL', row.proId, b.active ? 'เปิดใช้ดีล' : 'ปิดใช้ดีล', { name: row.name });
      return row;
    });
  }

  // ---------- ดีลที่ผู้แทนเสนอ (ร้านตรวจก่อนใช้ — VAL-0008) ----------
  @Get('deal-submissions')
  async submissions(@Query('status') status = 'pending') {
    const rows = await this.prisma.dealSubmission.findMany({ where: status === 'all' ? {} : { status: status as any }, orderBy: { createdAt: 'desc' }, take: 300 });
    const repIds = Array.from(new Set(rows.map((r) => r.repId)));
    const reps = await this.prisma.salesRep.findMany({ where: { id: { in: repIds } }, include: { department: { include: { supplier: true } } } });
    const targets = await this.prisma.deal.findMany({ where: { id: { in: rows.map((r) => r.targetDealId).filter(Boolean) as string[] } }, include: dealInclude });
    return rows.map((r) => {
      const rep = reps.find((x) => x.id === r.repId);
      const t = targets.find((x) => x.id === r.targetDealId);
      return { ...r, rep: rep && { name: rep.name, department: rep.department.name, supplier: rep.department.supplier.name }, current: t ? toDef(t) : null };
    });
  }

  @Roles('buyer', 'approver')
  @Post('deal-submissions/:id/approve')
  approve(@Param('id') id: string, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      const s = await tx.dealSubmission.findUnique({ where: { id } });
      need(s && s.status === 'pending', 'ไม่พบรายการหรือตัดสินแล้ว');
      if (s.action === 'remove') {
        need(s.targetDealId, 'ไม่พบดีลที่ขอยกเลิก');
        await tx.deal.update({ where: { id: s.targetDealId }, data: { active: false } });
      } else {
        const { deal, frees, discounts } = parseDeal(s.payload as any);
        const data = { ...deal, source: 'rep', approvedBy: a.username, active: true } as any;
        if (s.action === 'edit' && s.targetDealId) {
          await tx.dealFree.deleteMany({ where: { dealId: s.targetDealId } });
          await tx.dealDiscount.deleteMany({ where: { dealId: s.targetDealId } });
          await tx.deal.update({ where: { id: s.targetDealId }, data: { ...data, frees: { create: frees }, discounts: { create: discounts } } });
        } else {
          const dup = await tx.deal.findUnique({ where: { proId_name: { proId: s.proId, name: deal.name } } });
          need(!dup, `สินค้านี้มีดีลชื่อ "${deal.name}" แล้ว — ให้ผู้แทนใช้ชื่ออื่น หรือแก้ดีลเดิม`);
          await tx.deal.create({ data: { ...data, proId: s.proId, createdBy: `rep:${s.repId}`, frees: { create: frees }, discounts: { create: discounts } } });
        }
      }
      await tx.dealSubmission.update({ where: { id }, data: { status: 'approved', decidedBy: a.username, decidedAt: new Date() } });
      await audit(tx, a.username, 'DEAL', s.proId, 'ใช้ดีลจากผู้แทน', { submission: id, action: s.action });
      return { ok: true };
    });
  }

  @Roles('buyer', 'approver')
  @Post('deal-submissions/:id/reject')
  reject(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const reason = str(b.reason, 'เหตุผล (ผู้แทนเห็น)', 500);
    return this.prisma.$transaction(async (tx) => {
      const s = await tx.dealSubmission.findUnique({ where: { id } });
      need(s && s.status === 'pending', 'ไม่พบรายการหรือตัดสินแล้ว');
      await tx.dealSubmission.update({ where: { id }, data: { status: 'rejected', decidedBy: a.username, decidedAt: new Date(), reason } });
      await audit(tx, a.username, 'DEAL', s.proId, 'ไม่รับดีลจากผู้แทน', { submission: id, reason });
      return { ok: true };
    });
  }

  // ---------- rebate (เป้ายอดซื้อในช่วง → % คืน) ----------
  @Get('rebates')
  rebates(@Query('supplierId') supplierId?: string) {
    return rebateRows(this.prisma, supplierId);
  }

  @Post('rebates')
  addRebate(@Body() b: any, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.rebate.create({
        data: {
          supplierId: str(b.supplierId, 'ผู้ขาย', 60),
          fromDate: date(b.fromDate, 'วันเริ่ม'),
          toDate: date(b.toDate, 'วันสิ้นสุด'),
          target: num(b.target, 'เป้ายอดซื้อ', { min: 0 }),
          pct: num(b.pct, '% คืน', { min: 0 }),
          note: b.note ? String(b.note).slice(0, 500) : null,
        },
      });
      await attach(tx, 'rebate', r.id, parsePhotos(b.photos).map((p) => ({ ...p, kind: 'rebate' })), a.username);
      await audit(tx, a.username, 'REBATE', r.id, 'ตั้ง rebate', { supplierId: r.supplierId, target: n(r.target), pct: n(r.pct) });
      return r;
    });
  }
}

// เป้ายอดซื้อ + ยอดซื้อสะสม (ใบรับในช่วง ก่อน VAT) + ไฟล์แนบ — ใช้ทั้งหน้าดีลและแผงข้อมูลบนหน้า PO
export async function rebateRows(prisma: any, supplierId?: string) {
  const rows = await prisma.rebate.findMany({ where: supplierId ? { supplierId } : {}, orderBy: { fromDate: 'desc' } });
  const att = await attachmentsOf(prisma, 'rebate', rows.map((r: any) => r.id));
  return Promise.all(
    rows.map(async (r: any) => {
      const lines = await prisma.goodsReceiptLine.findMany({
        where: { receipt: { supplierId: r.supplierId, receivedAt: { gte: r.fromDate, lte: new Date(r.toDate.getTime() + 864e5 - 1) } } },
        select: { qtyBase: true, unitPrice: true },
      });
      const bought = Math.round(lines.reduce((s: number, l: any) => s + n(l.qtyBase) * n(l.unitPrice), 0) * 100) / 100;
      return { ...r, bought, pctOfTarget: n(r.target) ? Math.round((bought / n(r.target)) * 1000) / 10 : 0, attachments: att[r.id] || [] };
    })
  );
}
