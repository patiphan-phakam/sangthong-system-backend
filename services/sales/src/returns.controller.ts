// รับคืนสินค้าบางรายการจากบิลที่ชำระแล้ว → ใบลดหนี้ (ชุดเลขที่ VOID_NOTE) + คืนเงิน + คืนสต๊อก (sale.returned) + ถอน/คืนแต้ม
import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { Actor, Can, CurrentActor } from './common/auth';
import { audit } from './common/audit';
import { need, optStr, str } from './common/http';
import { PrismaService, Tx } from './common/prisma.service';
import { Events } from './outbox';
import { AR_RETURN_SOURCE, ArLink, thDate } from './ar-link';
import { availableBalance, consumeLots, lockCustomer } from './loyalty';
import { r2 } from './rules';
import { PromoCtx, restoreUses, returnTotals, sumPrior } from './returns';
import { effectiveSettings } from './settings';
import { found, isUuid, nextDocNo } from './support';

const RET_INCLUDE = { lines: true, refunds: true, voided: true };
const active = (rets: any[]) => (rets || []).filter((x: any) => !x.voided);

@Controller()
export class ReturnsController {
  constructor(private prisma: PrismaService, private events: Events, private ar: ArLink) {}

  private async load(db: Tx | PrismaService, id: string) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    const sale = found(await (db as any).sale.findUnique({ where: { id }, include: { lines: { orderBy: { idx: 'asc' } }, payments: true, revisions: { select: { settle: true, arDelta: true } }, returns: { include: RET_INCLUDE, orderBy: { createdAt: 'asc' } } } }), 'บิล');
    need(sale.status === 'paid', sale.status === 'voided' ? 'บิลนี้ยกเลิกไปแล้ว — คืนสินค้าไม่ได้' : 'คืนได้เฉพาะบิลที่ชำระแล้ว');
    sale.promos = await (db as any).salePromotion.findMany({ where: { saleId: id } });
    return sale;
  }

  private calc(sale: any, lines: any[]) {
    const n = (v: any) => Number(v || 0);
    return returnTotals(
      {
        vatMode: sale.vatMode, itemsTotal: n(sale.itemsTotal), billDiscount: n(sale.billDiscount), pointsDiscount: n(sale.pointsDiscount), promoDiscount: n(sale.promoDiscount),
        beforeVat: n(sale.beforeVat), vatAmount: n(sale.vatAmount), exemptAmount: n(sale.exemptAmount), total: n(sale.total),
        pointsEarned: n(sale.pointsEarned), pointsRedeemed: n(sale.pointsRedeemed),
        lines: sale.lines.map((l: any) => ({ id: l.id, qty: n(l.qty), qtyBase: n(l.qtyBase), unitPrice: n(l.unitPrice), discountPerUnit: n(l.discountPerUnit), lineTotal: n(l.lineTotal), vatRate: n(l.vatRate) })),
      },
      (Array.isArray(lines) ? lines : []).map((l: any) => ({ saleLineId: String(l?.saleLineId || ''), qty: Number(l?.qty) })),
      sumPrior(active(sale.returns)),
      this.promoCtx(sale),
    );
  }

  // โปรที่บิลได้ (ของแถม) + ทุนของแถม → ใช้คิดหักมูลค่าของแถมเมื่อคืนแล้วไม่ถึงเกณฑ์
  private promoCtx(sale: any): PromoCtx | undefined {
    const promos = (sale.promos || []).filter((p: any) => p.rule && p.sets > 0);
    if (!promos.length) return undefined;
    const priorDeduct: Record<string, number> = {};
    for (const r of active(sale.returns)) for (const d of (r.freeDeductDetail as any[]) || []) priorDeduct[d.promotionId] = r2((priorDeduct[d.promotionId] || 0) + Number(d.value || 0));
    return {
      promos: promos.map((p: any) => ({ promotionId: p.promotionId, promoNo: p.promoNo, sets: p.sets, rule: p.rule })),
      lines: sale.lines.map((l: any) => ({ id: l.id, lineType: l.lineType, promotionId: l.promotionId, stockProId: l.stockProId, qtyBase: Number(l.qtyBase), lineTotal: Number(l.lineTotal), costPerBase: l.avgCostPerBase === null ? null : Number(l.avgCostPerBase) })),
      priorDeduct,
    };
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
      // บิลขายเชื่อ: คืนแบบลงบัญชี (ลดหนี้) ได้ไม่เกินยอดที่ลงบัญชีไว้ · คืนเงินจริงได้ไม่เกินยอดที่ลูกค้าจ่ายจริง (หักใบคืนก่อนหน้า)
      const isCr = (k: any) => k === 'credit';
      // แก้ไขบิล: ส่วนต่างที่ลงลูกหนี้ (arDelta) / รับ-คืนเงินจริง (settle) นับรวมด้วย
      const revCr = r2((sale.revisions || []).reduce((x: number, r: any) => x + Number(r.arDelta || 0), 0));
      const revReal = r2((sale.revisions || []).flatMap((r: any) => (r.settle as any[]) || []).reduce((x: number, p: any) => x + Number(p.amount), 0));
      const crPaid = r2((sale.payments || []).filter((p: any) => isCr(p.kind)).reduce((x: number, p: any) => x + Number(p.amount), 0) + revCr);
      const crBack = r2(refunds.filter((p: any) => isCr(p.m.kind)).reduce((x: number, p: any) => x + p.amount, 0));
      const prior = active(sale.returns).flatMap((x: any) => x.refunds || []);
      const priorCr = r2(prior.filter((p: any) => isCr(p.kind)).reduce((x: number, p: any) => x + Number(p.amount), 0));
      need(crBack <= r2(crPaid - priorCr) + 0.005, crPaid > 0 ? `คืนแบบลงบัญชีได้ไม่เกิน ${r2(crPaid - priorCr)} บาท (ยอดขายเชื่อของบิลที่ยังไม่คืน)` : 'บิลนี้ไม่ได้ขายเชื่อ — คืนแบบลงบัญชีไม่ได้');
      if (crPaid > 0) {
        const realPaid = r2((sale.payments || []).filter((p: any) => !isCr(p.kind)).reduce((x: number, p: any) => x + Number(p.amount), 0) - Number(sale.change || 0) + revReal);
        const priorReal = r2(prior.filter((p: any) => !isCr(p.kind)).reduce((x: number, p: any) => x + Number(p.amount), 0));
        need(r2(paid - crBack) <= r2(realPaid - priorReal) + 0.005, `บิลขายเชื่อ: คืนเงินจริงได้ไม่เกิน ${r2(realPaid - priorReal)} บาท ที่เหลือต้องคืนแบบลงบัญชี (ลดหนี้)`);
      }
      const shift = await tx.shift.findFirst({ where: { terminalId: t.id, status: 'open' } });
      if (s.require_shift) need(shift, `เครื่อง ${t.code} ยังไม่ได้เปิดกะ — เปิดกะก่อนคืนเงิน`);
      const { seriesId, docNo } = await nextDocNo(tx, t.branchId, t.id, 'VOID_NOTE', now);
      const restock = new Map<string, boolean>((b.lines as any[]).map((l: any) => [String(l.saleLineId), l.restock !== false]));
      const created = await tx.saleReturn.create({
        data: {
          saleId: sale.id, saleDocNo: sale.docNo, branchId: sale.branchId, terminalId: t.id, shiftId: shift?.id ?? null, docNo, seriesId, customerId: sale.customerId, reason,
          itemsTotal: r.itemsTotal, discount: r.discount, beforeVat: r.beforeVat, vatAmount: r.vatAmount, exemptAmount: r.exemptAmount, total: r.total,
          pointsReversed: sale.customerId ? r.pointsReversed : 0, pointsRestored: sale.customerId ? r.pointsRestored : 0, createdBy: a.username,
          freeDeduct: r.freeDeduct, freeDeductDetail: r.freeDeductDetail,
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
        freeDeduct: r.freeDeduct > 0 ? { value: r.freeDeduct, promos: r.freeDeductDetail.map((d: any) => ({ promo: d.promoNo, lostSets: d.lostSets, value: d.value })) } : undefined,
        lines: created.lines.map((l: any) => ({ line: l.lineIdx + 1, product: l.productCode, qty: Number(l.qty), restock: l.restock })),
        refunds: refunds.map((p: any) => ({ method: p.m.code, amount: p.amount })),
        points: sale.customerId && (r.pointsReversed || r.pointsRestored) ? { reversed: r.pointsReversed, restored: r.pointsRestored } : undefined,
      }, ['TERMINAL', t.id]);
      await this.events.emit(tx, 'sale.returned', created.id, 1, {
        ref: sale.docNo, returnRef: docNo, priorReturnRefs: active(sale.returns).map((x: any) => x.docNo), actor: a.username, at: now.toISOString(),
        lines: created.lines.map((l: any) => ({ proId: l.stockProId, qtyBase: Number(l.qtyBase), restock: l.restock })),
      });
      if (crBack > 0)
        await this.events.emit(tx, 'ar.credit', created.id, 1, {
          source: AR_RETURN_SOURCE, sourceRef: created.id, docNo, date: thDate(now), amount: crBack, customerId: sale.customerId, customerCode: sale.customerCode, customerName: sale.customerName || 'ลูกค้า', by: a.username,
        }, [this.ar.target]);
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
      // ใบคืนที่ถูกยกเลิกแล้ว แต้มที่เคยคืนถูกตัดกลับไปแล้ว → ไม่นับ
      const voidedDocs = (sale.returns || []).filter((x: any) => x.voided).map((x: any) => x.docNo);
      const before = await tx.loyaltyLedger.findMany({ where: { saleId: sale.id, kind: 'restore_redeem', ...(voidedDocs.length ? { docNo: { notIn: voidedDocs } } : {}) } });
      const plan = restoreUses((redeem?.uses as any[]) || [], before.flatMap((x: any) => (x.uses as any[]) || []), res);
      for (const u of plan.uses) await tx.loyaltyLot.update({ where: { id: u.lotId }, data: { remaining: { increment: u.points } } });
      await tx.loyaltyLedger.create({ data: { customerId: sale.customerId, kind: 'restore_redeem', points: res, saleId: sale.id, docNo: ret.docNo, uses: plan.uses, reason: why, by } });
    }
  }

  // ยกเลิกใบรับคืน (คืนผิด/ลูกค้าเปลี่ยนใจ): ยกเลิกได้เฉพาะใบล่าสุดของบิล และกะที่รับคืนยังเปิดอยู่ (เงินคืนยังไม่ถูกนับปิดกะ)
  // ผล = เหมือนไม่เคยคืน: ลูกค้าคืนเงินให้ร้าน (กะไม่หักเงินคืนใบนี้), ตัดสต๊อกที่รับคืนกลับ (sale.return_voided), แต้มกลับเป็นเหมือนเดิม
  @Post('sale-returns/:id/void')
  @Can('sale.void')
  async void(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    const reason = str(b?.reason, 'เหตุผลที่ยกเลิก', 300);
    const now = new Date();
    // ใบคืนที่ลดหนี้ไว้: ลูกหนี้หักเครดิตนี้ไปแล้ว = ยกเลิกไม่ได้
    const crRefund = await this.prisma.saleReturnRefund.findFirst({ where: { returnId: id, kind: 'credit' } });
    if (crRefund) {
      const u = await this.ar.used(AR_RETURN_SOURCE, id);
      need(!(u.used > 0.005), `ใบคืนนี้ลดหนี้ไว้และถูกหักกับบิลแล้ว ${u.used} บาท — ยกเลิกการหักที่ลูกหนี้ก่อน`);
    }
    return this.prisma.$transaction(async (tx) => {
      const head = found(await tx.saleReturn.findUnique({ where: { id } }), 'ใบรับคืน');
      await tx.$queryRawUnsafe('SELECT 1 FROM "sale" WHERE "id" = $1::uuid FOR UPDATE', head.saleId);
      const sale = found(await tx.sale.findUnique({ where: { id: head.saleId }, include: { returns: { include: RET_INCLUDE, orderBy: { createdAt: 'asc' } } } }), 'บิล');
      const ret: any = sale.returns.find((x: any) => x.id === id);
      need(!ret.voided, `ใบรับคืน ${ret.docNo} ถูกยกเลิกไปแล้ว`);
      need(sale.status === 'paid', 'บิลนี้ยกเลิกไปแล้ว');
      const act = active(sale.returns);
      need(act[act.length - 1]?.id === id, `ยกเลิกได้เฉพาะใบรับคืนล่าสุดของบิล (${act[act.length - 1]?.docNo}) — ยกเลิกใบหลังก่อน`);
      if (ret.shiftId) {
        const sh = await tx.shift.findUnique({ where: { id: ret.shiftId } });
        need(sh?.status === 'open', 'กะที่รับคืนปิดไปแล้ว — ยกเลิกใบรับคืนไม่ได้ (เงินคืนถูกนับในการปิดกะแล้ว)');
      }
      if (sale.customerId) await this.unpoints(tx, sale, ret, a.username);
      const v = await tx.saleReturnVoid.create({ data: { returnId: id, terminalId: ret.terminalId, shiftId: ret.shiftId, reason, voidedBy: a.username, voidedAt: now } });
      await audit(tx, a.username, 'SALE', sale.docNo, 'ยกเลิกใบรับคืน', {
        returnDocNo: ret.docNo, reason, total: Number(ret.total),
        refunds: ret.refunds.map((p: any) => ({ method: p.methodCode, amount: Number(p.amount) })),
      }, ['TERMINAL', ret.terminalId]);
      await this.events.emit(tx, 'sale.return_voided', id, 1, { ref: sale.docNo, returnRef: ret.docNo, actor: a.username, at: now.toISOString() });
      if (crRefund) await this.events.emit(tx, 'ar.credit.void', id, 2, { source: AR_RETURN_SOURCE, sourceRef: id, reason: `ยกเลิกใบรับคืน ${ret.docNo}: ${reason}`.slice(0, 500), by: a.username }, [this.ar.target]);
      return { ...ret, voided: v };
    });
  }

  // แต้มกลับเป็นเหมือนก่อนคืน: แต้มที่คืนให้ (restore_redeem) ตัดกลับจากก้อนเดิม, แต้มที่ถอน (reverse_earn) ให้กลับเข้าก้อนของบิล
  private async unpoints(tx: Tx, sale: any, ret: any, by: string) {
    const rev = Number(ret.pointsReversed), res = Number(ret.pointsRestored);
    if (!(rev > 0) && !(res > 0)) return;
    await lockCustomer(tx, sale.customerId);
    const why = `ยกเลิกใบรับคืน ${ret.docNo}`;
    if (res > 0) {
      const bal = await availableBalance(tx, sale.customerId, new Date());
      need(bal >= res, `ลูกค้าใช้แต้มที่ได้คืนจากใบนี้ไปแล้ว (เหลือ ${bal} ต้องตัดกลับ ${res}) — ยกเลิกใบรับคืนไม่ได้`);
      const led = await tx.loyaltyLedger.findFirst({ where: { saleId: sale.id, kind: 'restore_redeem', docNo: ret.docNo } });
      const uses: { lotId: string; points: number }[] = [];
      let left = res;
      for (const u of ((led?.uses as any[]) || [])) {
        const lot = await tx.loyaltyLot.findUnique({ where: { id: u.lotId } });
        const cut = r2(Math.min(Number(lot?.remaining || 0), Number(u.points), left));
        if (cut > 0) { await tx.loyaltyLot.update({ where: { id: u.lotId }, data: { remaining: { decrement: cut } } }); uses.push({ lotId: u.lotId, points: cut }); left = r2(left - cut); }
      }
      if (left > 0) uses.push(...(await consumeLots(tx, sale.customerId, left)));
      await tx.loyaltyLedger.create({ data: { customerId: sale.customerId, kind: 'void_restore', points: -res, saleId: sale.id, docNo: ret.docNo, uses, reason: why, by } });
    }
    if (rev > 0) {
      const earn = await tx.loyaltyLedger.findFirst({ where: { saleId: sale.id, kind: 'earn' } });
      const lot = earn?.lotId ? await tx.loyaltyLot.findUnique({ where: { id: earn.lotId } }) : null;
      let lotId = lot?.id;
      if (lot) await tx.loyaltyLot.update({ where: { id: lot.id }, data: { remaining: { increment: rev } } });
      else lotId = (await tx.loyaltyLot.create({ data: { customerId: sale.customerId, points: rev, remaining: rev, saleId: sale.id } })).id;
      await tx.loyaltyLedger.create({ data: { customerId: sale.customerId, kind: 'void_reverse', points: rev, saleId: sale.id, docNo: ret.docNo, lotId, reason: why, by } });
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
    return { ...r, terminal, fullInvoice: await this.fullInvoice(r) };
  }

  // บิลที่มีใบกำกับภาษีเต็มรูป (ใช้อยู่ ณ เวลาที่รับคืน) → ข้อมูลใบลดหนี้เต็มรูป ม.86/10 (เลขเดียวกับใบคืน):
  // ผู้ซื้อ + อ้างใบกำกับเดิม, มูลค่าเดิม (ทุกบิลในใบ ไม่รวม VAT), ลดหนี้ก่อนหน้า (ใบคืนหลังออกใบกำกับ ก่อนใบนี้ ที่ยังไม่ยกเลิก), มูลค่าที่ถูกต้อง, ผลต่าง = ใบนี้
  private async fullInvoice(r: any) {
    const links = await this.prisma.taxInvoiceSale.findMany({ where: { saleId: r.saleId }, include: { taxInvoice: { include: { sales: { orderBy: { idx: 'asc' }, include: { sale: { select: { id: true, docNo: true, paidAt: true, total: true, vatAmount: true } } } } } } } });
    const at = +new Date(r.createdAt);
    const t: any = links.map((l) => l.taxInvoice)
      .filter((x: any) => +new Date(x.issuedAt) <= at && (x.status === 'issued' || (x.voidedAt && +new Date(x.voidedAt) > at)))
      .sort((x: any, y: any) => +new Date(y.issuedAt) - +new Date(x.issuedAt))[0];
    if (!t) return null;
    const bills = t.sales.map((x: any) => x.sale);
    const ex = (x: any) => Number(x.total) - Number(x.vatAmount);
    const prior = await this.prisma.saleReturn.findMany({ where: { saleId: { in: bills.map((b: any) => b.id) }, voided: null, id: { not: r.id }, createdAt: { gte: t.issuedAt, lt: r.createdAt } }, select: { docNo: true, total: true, vatAmount: true } });
    const originalValue = r2(bills.reduce((s: number, b: any) => s + ex(b), 0));
    const priorValue = r2(prior.reduce((s, x) => s + ex(x), 0));
    const diffValue = r2(ex(r));
    return {
      id: t.id, docNo: t.docNo, issuedAt: t.issuedAt, status: t.status, buyerName: t.buyerName, buyerAddress: t.buyerAddress, buyerTaxId: t.buyerTaxId, buyerBranchNo: t.buyerBranchNo,
      bills: bills.map((b: any) => ({ docNo: b.docNo, paidAt: b.paidAt })),
      originalValue, originalVat: r2(bills.reduce((s: number, b: any) => s + Number(b.vatAmount), 0)),
      priorNotes: prior.map((x) => x.docNo), priorValue,
      correctValue: r2(originalValue - priorValue - diffValue), diffValue, diffVat: Number(r.vatAmount),
    };
  }
}
