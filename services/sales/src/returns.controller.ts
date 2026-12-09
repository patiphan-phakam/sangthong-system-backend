// รับคืนสินค้าบางรายการจากบิลที่ชำระแล้ว → ใบลดหนี้ (ชุดเลขที่ VOID_NOTE) + คืนเงิน + คืนสต๊อก (sale.returned) + ถอน/คืนแต้ม
import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { Actor, Can, CurrentActor } from './common/auth';
import { audit } from './common/audit';
import { need, optStr, str } from './common/http';
import { PrismaService, Tx } from './common/prisma.service';
import { Events } from './outbox';
import { consumeLots, lockCustomer } from './loyalty';
import { r2 } from './rules';
import { restoreUses, returnTotals, sumPrior } from './returns';
import { effectiveSettings } from './settings';
import { found, isUuid, nextDocNo } from './support';

const RET_INCLUDE = { lines: true, refunds: true };

@Controller()
export class ReturnsController {
  constructor(private prisma: PrismaService, private events: Events) {}

  private async load(db: Tx | PrismaService, id: string) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    const sale = found(await (db as any).sale.findUnique({ where: { id }, include: { lines: { orderBy: { idx: 'asc' } }, returns: { include: RET_INCLUDE, orderBy: { createdAt: 'asc' } } } }), 'บิล');
    need(sale.status === 'paid', sale.status === 'voided' ? 'บิลนี้ยกเลิกไปแล้ว — คืนสินค้าไม่ได้' : 'คืนได้เฉพาะบิลที่ชำระแล้ว');
    return sale;
  }

  private calc(sale: any, lines: any[]) {
    const n = (v: any) => Number(v || 0);
    return returnTotals(
      {
        vatMode: sale.vatMode, itemsTotal: n(sale.itemsTotal), billDiscount: n(sale.billDiscount), pointsDiscount: n(sale.pointsDiscount),
        beforeVat: n(sale.beforeVat), vatAmount: n(sale.vatAmount), exemptAmount: n(sale.exemptAmount), total: n(sale.total),
        pointsEarned: n(sale.pointsEarned), pointsRedeemed: n(sale.pointsRedeemed),
        lines: sale.lines.map((l: any) => ({ id: l.id, qty: n(l.qty), qtyBase: n(l.qtyBase), unitPrice: n(l.unitPrice), discountPerUnit: n(l.discountPerUnit), lineTotal: n(l.lineTotal), vatRate: n(l.vatRate) })),
      },
      (Array.isArray(lines) ? lines : []).map((l: any) => ({ saleLineId: String(l?.saleLineId || ''), qty: Number(l?.qty) })),
      sumPrior(sale.returns),
    );
  }

  // คำนวณยอดคืน (ไม่บันทึก)
  @Post('sales/:id/returns/preview')
  @Can('sale.return')
  async preview(@Param('id') id: string, @Body() b: any) {
    const sale = await this.load(this.prisma, id);
    const r: any = this.calc(sale, b?.lines);
    need(!r.error, r.error);
    return r;
  }

  @Post('sales/:id/returns')
  @Can('sale.return')
  async create(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const reason = str(b?.reason, 'เหตุผลที่คืน', 300);
    need(isUuid(b?.terminalId), 'ต้องเลือกเครื่องที่รับคืน (terminalId)');
    const t = found(await this.prisma.terminal.findUnique({ where: { id: b.terminalId } }), 'เครื่องขาย');
    need(t.active, `เครื่อง ${t.code} ปิดใช้งานอยู่`);
    const s = await effectiveSettings(this.prisma as any, t.branchId, t.id);
    need(Array.isArray(b.refunds), 'refunds ต้องเป็นรายการ');
    const methods = await this.prisma.paymentMethod.findMany({ where: { code: { in: b.refunds.map((p: any) => String(p.method || '').toUpperCase()) } } });
    const refunds = b.refunds
      .map((p: any) => {
        const m = methods.find((x) => x.code === String(p.method || '').toUpperCase());
        need(m && m.active, `ไม่รู้จักช่องทางคืนเงิน ${p.method}`);
        const amount = r2(Number(p.amount));
        need(amount >= 0, 'ยอดคืนเงินต้องไม่ติดลบ');
        return { m, amount, ref: optStr(p.ref, 100) };
      })
      .filter((p: any) => p.amount > 0);
    const now = new Date();

    const ret = await this.prisma.$transaction(async (tx) => {
      // ล็อกบิลกันคืนซ้อน (สองเครื่องคืนบิลเดียวกันพร้อมกัน)
      await tx.$queryRawUnsafe('SELECT 1 FROM "sale" WHERE "id" = $1::uuid FOR UPDATE', id);
      const sale = await this.load(tx, id);
      need(sale.branchId === t.branchId, 'คืนได้เฉพาะเครื่องในสาขาเดียวกับบิล');
      const r: any = this.calc(sale, b.lines);
      need(!r.error, r.error);
      const paid = r2(refunds.reduce((x: number, p: any) => x + p.amount, 0));
      need(paid === r.total, `ยอดคืนเงินรวม ${paid} ต้องเท่ากับยอดคืน ${r.total}`);
      const shift = await tx.shift.findFirst({ where: { terminalId: t.id, status: 'open' } });
      if (s.require_shift) need(shift, `เครื่อง ${t.code} ยังไม่ได้เปิดกะ — เปิดกะก่อนคืนเงิน`);
      const { seriesId, docNo } = await nextDocNo(tx, t.branchId, t.id, 'VOID_NOTE', now);
      const restock = new Map<string, boolean>((b.lines as any[]).map((l: any) => [String(l.saleLineId), l.restock !== false]));
      const created = await tx.saleReturn.create({
        data: {
          saleId: sale.id, saleDocNo: sale.docNo, branchId: sale.branchId, terminalId: t.id, shiftId: shift?.id ?? null, docNo, seriesId, customerId: sale.customerId, reason,
          itemsTotal: r.itemsTotal, discount: r.discount, beforeVat: r.beforeVat, vatAmount: r.vatAmount, exemptAmount: r.exemptAmount, total: r.total,
          pointsReversed: sale.customerId ? r.pointsReversed : 0, pointsRestored: sale.customerId ? r.pointsRestored : 0, createdBy: a.username,
          lines: {
            create: r.lines.map((x: any) => {
              const sl = sale.lines.find((l: any) => l.id === x.saleLineId);
              return { saleLineId: sl.id, lineIdx: sl.idx, productId: sl.productId, productCode: sl.productCode, stockProId: sl.stockProId, name: sl.name, unitName: sl.unitName, qty: x.qty, qtyBase: x.qtyBase, netPrice: x.netPrice, lineTotal: x.lineTotal, vatRate: x.vatRate, restock: restock.get(sl.id) !== false };
            }),
          },
          refunds: { create: refunds.map((p: any) => ({ methodCode: p.m.code, methodName: p.m.name, kind: p.m.kind, amount: p.amount, ref: p.ref })) },
        },
        include: RET_INCLUDE,
      });
      if (sale.customerId) await this.points(tx, sale, created, a.username);
      await audit(tx, a.username, 'SALE', sale.docNo, 'รับคืนสินค้า', {
        returnDocNo: docNo, reason, total: r.total, full: r.full, terminal: t.code,
        lines: created.lines.map((l: any) => ({ line: l.lineIdx + 1, product: l.productCode, qty: Number(l.qty), restock: l.restock })),
        refunds: refunds.map((p: any) => ({ method: p.m.code, amount: p.amount })),
        points: sale.customerId && (r.pointsReversed || r.pointsRestored) ? { reversed: r.pointsReversed, restored: r.pointsRestored } : undefined,
      }, ['TERMINAL', t.id]);
      await this.events.emit(tx, 'sale.returned', created.id, 1, {
        ref: sale.docNo, returnRef: docNo, priorReturnRefs: sale.returns.map((x: any) => x.docNo), actor: a.username, at: now.toISOString(),
        lines: created.lines.map((l: any) => ({ proId: l.stockProId, qtyBase: Number(l.qtyBase), restock: l.restock })),
      });
      return created;
    });
    return ret;
  }

  // แต้ม: ถอนแต้มที่ได้จากบิลตามสัดส่วน (ตัดก้อนของบิลก่อน ที่เหลือตัดก้อนอื่น) + คืนแต้มที่ใช้เข้าก้อนเดิม
  private async points(tx: Tx, sale: any, ret: any, by: string) {
    const rev = Number(ret.pointsReversed), res = Number(ret.pointsRestored);
    if (!(rev > 0) && !(res > 0)) return;
    await lockCustomer(tx, sale.customerId);
    const why = `คืนสินค้า ${sale.docNo}`;
    if (rev > 0) {
      const earn = await tx.loyaltyLedger.findFirst({ where: { saleId: sale.id, kind: 'earn' } });
      const lot = earn?.lotId ? await tx.loyaltyLot.findUnique({ where: { id: earn.lotId } }) : null;
      const fromLot = lot ? Math.min(Number(lot.remaining), rev) : 0;
      if (fromLot > 0) await tx.loyaltyLot.update({ where: { id: lot!.id }, data: { remaining: { decrement: fromLot } } });
      if (rev - fromLot > 0) await consumeLots(tx, sale.customerId, r2(rev - fromLot));
      await tx.loyaltyLedger.create({ data: { customerId: sale.customerId, kind: 'reverse_earn', points: -rev, saleId: sale.id, docNo: ret.docNo, reason: why, by } });
    }
    if (res > 0) {
      const redeem = await tx.loyaltyLedger.findFirst({ where: { saleId: sale.id, kind: 'redeem' } });
      const before = await tx.loyaltyLedger.findMany({ where: { saleId: sale.id, kind: 'restore_redeem' } });
      const plan = restoreUses((redeem?.uses as any[]) || [], before.flatMap((x: any) => (x.uses as any[]) || []), res);
      for (const u of plan.uses) await tx.loyaltyLot.update({ where: { id: u.lotId }, data: { remaining: { increment: u.points } } });
      await tx.loyaltyLedger.create({ data: { customerId: sale.customerId, kind: 'restore_redeem', points: res, saleId: sale.id, docNo: ret.docNo, uses: plan.uses, reason: why, by } });
    }
  }

  @Get('sale-returns')
  @Can('pos.sell')
  async list(@Query() q: any) {
    const where: any = {};
    if (isUuid(q.terminalId)) where.terminalId = q.terminalId;
    if (isUuid(q.shiftId)) where.shiftId = q.shiftId;
    if (isUuid(q.saleId)) where.saleId = q.saleId;
    if (q.from || q.to) where.createdAt = { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lt: new Date(q.to) } : {}) };
    if (q.q) where.OR = [{ docNo: { contains: String(q.q), mode: 'insensitive' } }, { saleDocNo: { contains: String(q.q), mode: 'insensitive' } }];
    const take = Math.min(Number(q.take) || 100, 500);
    const [total, rows] = await Promise.all([this.prisma.saleReturn.count({ where }), this.prisma.saleReturn.findMany({ where, include: RET_INCLUDE, orderBy: { createdAt: 'desc' }, take, skip: Number(q.skip) || 0 })]);
    return { total, rows };
  }

  @Get('sale-returns/:id')
  @Can('pos.sell')
  async get(@Param('id') id: string) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    const r = found(await this.prisma.saleReturn.findUnique({ where: { id }, include: { ...RET_INCLUDE, sale: { select: { docNo: true, paidAt: true, customerName: true, customerCode: true, vatMode: true } } } }), 'ใบรับคืน');
    const terminal = await this.prisma.terminal.findUnique({ where: { id: r.terminalId }, include: { branch: true } });
    return { ...r, terminal };
  }
}
