// บิลขายหน้าร้าน: คำนวณ / พักบิล / ชำระ / ยกเลิก
import { Body, ConflictException, Controller, Delete, Get, Param, Post, Put, Query } from '@nestjs/common';
import { Actor, Can, CurrentActor, can } from './common/auth';
import { audit } from './common/audit';
import { need, optStr, str } from './common/http';
import { PrismaService, Tx } from './common/prisma.service';
import { Events } from './outbox';
import { AR_SOURCE, ArLink, creditBlock, thDate } from './ar-link';
import { consumeLots, earnLot, expireDue, lockCustomer, availableBalance } from './loyalty';
import { checkControlInput } from './pharmacy';
import { checkBuyer, r2, settle } from './rules';
import { BillIn, SaleCalc } from './sales.service';
import { BelowCost } from './below-cost';
import { AR_EDIT_SOURCE } from './bill-edit.controller';
import { effectiveSettings } from './settings';
import { attachPaymentNet } from './payment-fix';
import { MasterClient, PromoClient, found, isUuid, nextDocNo } from './support';

const SALE_INCLUDE = { lines: { orderBy: { idx: 'asc' as const } }, payments: true, taxInvoiceLinks: { include: { taxInvoice: { include: { sales: { select: { saleId: true } } } } } }, returns: { include: { lines: true, refunds: true, voided: true }, orderBy: { createdAt: 'asc' as const } } };
// ใบกำกับเต็มรูปที่มีบิลนี้ (รวมใบที่รวมหลายบิล) → taxInvoices เรียงตามเวลาออก + billCount
const shape = (s: any) => {
  const { taxInvoiceLinks, ...rest } = s;
  const taxInvoices = (taxInvoiceLinks || []).map((l: any) => { const { sales, ...t } = l.taxInvoice; return { ...t, billCount: sales.length }; }).sort((x: any, y: any) => +new Date(x.issuedAt) - +new Date(y.issuedAt));
  return { ...rest, taxInvoices };
};

@Controller()
export class SalesController {
  constructor(private prisma: PrismaService, private calc: SaleCalc, private master: MasterClient, private events: Events, private ar: ArLink, private below: BelowCost, private stockClient: PromoClient) {}

  private async terminal(db: Tx | PrismaService, id: unknown) {
    need(isUuid(id), 'ต้องเลือกเครื่องขาย (terminalId)');
    const t = found(await (db as any).terminal.findUnique({ where: { id }, include: { branch: true } }), 'เครื่องขาย');
    need(t.active && t.branch.active, `เครื่อง ${t.code} ปิดใช้งานอยู่`);
    return t;
  }

  // ลูกค้า: ส่ง customerId มา → เก็บรหัส/ชื่อไว้ในบิล (snapshot)
  private customerFields(b: any) {
    return { customerId: isUuid(b.customerId) ? b.customerId : null, customerCode: optStr(b.customerCode, 20), customerName: optStr(b.customerName, 250) };
  }

  @Post('sales/quote')
  @Can('pos.sell')
  async quote(@Body() b: BillIn & { terminalId: string }, @CurrentActor() a: Actor) {
    const t = await this.terminal(this.prisma, (b as any).terminalId);
    const s = await effectiveSettings(this.prisma as any, t.branchId, t.id);
    return this.calc.quote(b, s, { canHealth: can(a, 'health.view') });
  }

  // พักบิล (สร้างใหม่ หรือส่ง saleId เดิมมาเพื่อแทนที่)
  @Post('sales/hold')
  @Can('pos.sell')
  async hold(@Body() b: any, @CurrentActor() a: Actor) {
    const t = await this.terminal(this.prisma, b.terminalId);
    const s = await effectiveSettings(this.prisma as any, t.branchId, t.id);
    const q = await this.calc.quote(b, s);
    need(q.lines.length, 'บิลว่าง — ไม่ต้องพัก');
    return this.prisma.$transaction(async (tx) => {
      if (b.saleId) await this.dropHeld(tx, b.saleId);
      const sale = await tx.sale.create({
        data: {
          branchId: t.branchId, terminalId: t.id, status: 'held', heldLabel: optStr(b.heldLabel, 60), ...this.customerFields(b), ...SaleCalc.headerTotals(q),
          seller: a.username, createdBy: a.username, note: optStr(b.note, 500), deliveryMethod: deliveryOf(b, s),
          lines: { create: SaleCalc.lineRows(q).filter((l: any) => l.productId) },
        } as any,
      });
      await audit(tx, a.username, 'SALE', sale.id, 'พักบิล', { terminal: t.code, lines: q.lines.length, total: q.totals.total, label: sale.heldLabel }, ['TERMINAL', t.id]);
      return sale;
    });
  }

  // ยกเลิกบิล: คืนแต้มที่ได้ (ตัดจากก้อนของบิลนี้ก่อน ที่เหลือตัดก้อนอื่น — ไม่พอ = ติดลบ) + คืนแต้มที่ใช้กลับเข้าก้อนเดิม
  private async reversePoints(tx: Tx, sale: any, voidDocNo: string, by: string) {
    const rows = await tx.loyaltyLedger.findMany({ where: { saleId: sale.id, kind: { in: ['earn', 'redeem'] } } });
    if (!rows.length) return;
    await lockCustomer(tx, sale.customerId);
    for (const r of rows) {
      const pts = Math.abs(Number(r.points));
      if (r.kind === 'earn') {
        const lot = r.lotId ? await tx.loyaltyLot.findUnique({ where: { id: r.lotId } }) : null;
        const fromLot = lot ? Math.min(Number(lot.remaining), pts) : 0;
        if (fromLot > 0) await tx.loyaltyLot.update({ where: { id: lot!.id }, data: { remaining: { decrement: fromLot } } });
        if (pts - fromLot > 0) await consumeLots(tx, sale.customerId, r2(pts - fromLot));
        await tx.loyaltyLedger.create({ data: { customerId: sale.customerId, kind: 'reverse_earn', points: -pts, saleId: sale.id, docNo: voidDocNo, reason: `ยกเลิกบิล ${sale.docNo}`, by } });
      } else {
        for (const u of ((r.uses as any[]) || [])) await tx.loyaltyLot.update({ where: { id: u.lotId }, data: { remaining: { increment: u.points } } });
        await tx.loyaltyLedger.create({ data: { customerId: sale.customerId, kind: 'restore_redeem', points: pts, saleId: sale.id, docNo: voidDocNo, reason: `ยกเลิกบิล ${sale.docNo}`, by } });
      }
    }
  }

  private async dropHeld(tx: Tx, id: string) {
    need(isUuid(id), 'saleId ไม่ถูกต้อง');
    const old = found(await tx.sale.findUnique({ where: { id } }), 'บิลที่พักไว้');
    need(old.status === 'held', 'บิลนี้ไม่ได้พักอยู่');
    await tx.saleLine.deleteMany({ where: { saleId: id } });
    await tx.sale.delete({ where: { id } });
    return old;
  }

  @Get('sales/held')
  @Can('pos.sell')
  held(@Query('terminalId') terminalId?: string) {
    return this.prisma.sale.findMany({ where: { status: 'held', ...(isUuid(terminalId) ? { terminalId } : {}) }, include: SALE_INCLUDE, orderBy: { createdAt: 'desc' }, take: 100 }).then((xs) => xs.map(shape));
  }

  @Delete('sales/:id')
  @Can('pos.sell')
  async removeHeld(@Param('id') id: string, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      const old = await this.dropHeld(tx, id);
      await audit(tx, a.username, 'SALE', id, 'ลบบิลที่พัก', { total: Number(old.total), label: old.heldLabel }, ['TERMINAL', old.terminalId]);
      return { ok: true };
    });
  }

  // รับชำระ → ออกเลขที่ → บันทึก → ส่งตัดสต๊อก (sale.completed)
  // สต๊อกขายได้ (หน่วยฐาน) ต่อ stockProId ให้หน้าคีย์บิลแสดง (SRC-0120) — inventory ไม่ตอบ = {} (ไม่บล็อกการขาย)
  @Post('stock')
  @Can('pos.sell')
  async stock(@Body() b: any) {
    const ids: string[] = Array.isArray(b?.proIds) ? Array.from(new Set(b.proIds.map(String).filter(Boolean))).slice(0, 300) as string[] : [];
    return { stock: await this.stockClient.sellable(ids) };
  }

  // ผู้มีสิทธิ์ยืนยันที่เครื่อง (เรียกด้วย token ของตัวเอง) → ticket ปลดล็อกราคาต่ำกว่าทุน 10 นาที (SRC-0120)
  @Post('below-cost/unlock')
  @Can('sale.below_cost')
  unlockBelowCost(@CurrentActor() a: Actor) {
    return this.below.issue(a);
  }

  @Post('sales/checkout')
  @Can('pos.sell')
  async checkout(@Body() b: any, @CurrentActor() a: Actor) {
    const t = await this.terminal(this.prisma, b.terminalId);
    const s = await effectiveSettings(this.prisma as any, t.branchId, t.id);
    const now = new Date();
    const q = await this.calc.quote(b, s, { canHealth: can(a, 'health.view'), now });
    need(q.lines.length, 'บิลว่าง');
    SaleCalc.assertSellable(q);
    SaleCalc.assertFreeGifts(q, can(a, 'pos.free_gift'));
    SaleCalc.assertPromo(q);
    const belowCostBy = await this.below.assert(a, q, b.belowCostTicket);
    need(!q.loyalty?.redeem?.error, `ใช้แต้มไม่ได้: ${q.loyalty?.redeem?.error}`);
    // ยาควบคุม: ตรวจช่องบังคับตามประเภทยา (กรอกครั้งเดียวต่อบิล ใช้กับทุกรายการที่เป็นยาควบคุม)
    let ctl: any = null;
    if (q.control) {
      const c = checkControlInput(q.control.fields!, b.control);
      need(!c.error, c.error!);
      ctl = c.data;
    }
    // ใบส่งสินค้าขายส่ง (VAL-0025 R23-S1/S2): ไม่รับเงิน — ลงบัญชีทั้งใบ ตรวจวงเงินเหมือนขายเชื่อ · มี VAT = ใบส่งสินค้า/ใบกำกับภาษี (ต้องมีข้อมูลผู้ซื้อ)
    const delivery = b.docKind === 'delivery';
    // เครื่องที่ปิดปุ่มชำระเงิน (ขายส่ง) รับเงินไม่ได้ — กันน้องคีย์ผิด (ผู้ใช้ขอ 2026-12-26)
    need(delivery || s.allow_payment !== false, `เครื่อง ${t.code} ปิดการรับชำระเงิน — บันทึกเป็นใบส่งสินค้าเท่านั้น (เปิดได้ที่ตั้งค่า POS → ค่าตั้ง "แสดงปุ่มชำระเงิน")`);
    need(b.docKind === undefined || b.docKind === null || ['pos', 'delivery'].includes(b.docKind), 'docKind ต้องเป็น pos / delivery');
    let buyer: any = null;
    if (delivery) {
      need(isUuid(b.customerId), 'ใบส่งสินค้าต้องเลือกลูกค้าที่มีเครดิต');
      need(q.totals.total > 0, 'ใบส่งสินค้ายอดต้องมากกว่า 0');
      const cm = await this.prisma.paymentMethod.findFirst({ where: { kind: 'credit' as any, active: true }, orderBy: { sortOrder: 'asc' } });
      need(cm, 'ยังไม่ได้เปิดช่องทาง "ลงบัญชี (ขายเชื่อ)" — เปิดที่ตั้งค่า POS ก่อนออกใบส่งสินค้า');
      b.payments = [{ method: cm!.code, amount: q.totals.total }];
      if (q.vatMode !== 'none') {
        const c = checkBuyer(b.buyer || {});
        need(!c.error, `ใบส่งสินค้า/ใบกำกับภาษี: ${c.error}`);
        need(t.branch.taxId && t.branch.legalName, 'ยังไม่ได้ตั้งชื่อนิติบุคคล/เลขประจำตัวผู้เสียภาษีของสาขา (ตั้งค่า > หัวใบเสร็จ / สาขา)');
        buyer = { name: c.data!.buyerName, address: c.data!.buyerAddress, taxId: c.data!.buyerTaxId, branchNo: c.data!.buyerBranchNo };
      } else buyer = { name: optStr(b.buyer?.buyerName, 250) || optStr(b.customerName, 250), address: optStr(b.buyer?.buyerAddress, 500), taxId: null, branchNo: null };
      buyer.code = optStr(b.customerCode, 20);
    }
    need(Array.isArray(b.payments), 'payments ต้องเป็นรายการ');
    const methods = await this.prisma.paymentMethod.findMany({ where: { code: { in: b.payments.map((p: any) => String(p.method || '').toUpperCase()) } } });
    const pays = b.payments.map((p: any) => {
      const m = methods.find((x) => x.code === String(p.method || '').toUpperCase());
      need(m && m.active, `ไม่รู้จักช่องทางชำระ ${p.method}`);
      const ref = optStr(p.ref, 100);
      need(!m.needsRef || ref, `${m.name}: ต้องกรอกเลขอ้างอิง`);
      return { m, amount: Number(p.amount), ref };
    });
    // ปัดเศษเงินสด: เฉพาะจ่ายเงินสดล้วน — ยอดบิล/VAT ไม่เปลี่ยน รับเงินตามยอดที่ปัดแล้ว เก็บส่วนต่างที่ rounding
    const allCash = pays.length > 0 && pays.every((p: any) => p.m.kind === 'cash');
    const payable = allCash ? q.cashPayable : q.totals.total;
    const st = settle(payable, pays.map((p: any) => ({ kind: p.m.kind, amount: p.amount })));
    need(!st.error, st.error!);
    const seller = optStr(b.seller, 100) || a.username;
    // ขายเชื่อ (ลงบัญชี): ต้องเป็นลูกค้าที่มีเครดิต + ผ่านการตรวจวงเงิน/ค้างชำระ หรือมีการอนุมัติที่ใช้ได้ (VAL-0021 R20-P3)
    const creditAmt = r2(pays.reduce((x: number, p: any, i: number) => x + (p.m.kind === 'credit' ? st.applied[i] : 0), 0));
    let credit: any = null;
    if (creditAmt > 0) {
      need(isUuid(b.customerId), 'ขายเชื่อต้องเลือกลูกค้าที่มีเครดิต');
      credit = await this.ar.check(b.customerId, creditAmt);
      const block = creditBlock(credit);
      if (block) throw new ConflictException({ message: block, code: 'CREDIT_BLOCKED', credit });
    }

    const sale = await this.prisma.$transaction(async (tx) => {
      let shiftId: string | null = null;
      const shift = await tx.shift.findFirst({ where: { terminalId: t.id, status: 'open' } });
      if (s.require_shift) need(shift, `เครื่อง ${t.code} ยังไม่ได้เปิดกะ — เปิดกะก่อนขาย`);
      shiftId = shift?.id ?? null;
      if (b.saleId) await this.dropHeld(tx, b.saleId);
      const { seriesId, docNo } = await nextDocNo(tx, t.branchId, t.id, delivery ? 'DELIVERY_NOTE' : 'TAX_INVOICE_ABB', now);
      const dueDate = delivery ? addDays(thDate(now), Number(credit?.credit?.creditDays) || 0) : null;
      const created = await tx.sale.create({
        data: {
          branchId: t.branchId, terminalId: t.id, shiftId, status: 'held', ...this.customerFields(b), ...SaleCalc.headerTotals(q),
          seller, createdBy: a.username, note: optStr(b.note, 500), deliveryMethod: deliveryOf(b, s), rounding: r2(payable - q.totals.total),
          docKind: delivery ? 'delivery' : 'pos', dueDate: dueDate ? new Date(`${dueDate}T00:00:00Z`) : null, buyer: buyer ?? undefined,
          lines: { create: SaleCalc.lineRows(q) },
          payments: { create: pays.map((p: any, i: number) => ({ methodCode: p.m.code, methodName: p.m.name, kind: p.m.kind, amount: st.applied[i], ref: p.ref })).filter((p: any) => p.amount > 0) },
        } as any,
      });
      for (const row of SaleCalc.promoRows(q, created.customerId ?? null)) await tx.salePromotion.create({ data: { ...row, saleId: created.id } as any });
      // ใส่รายการตอน held แล้วค่อยเปลี่ยนเป็น paid (trigger ห้ามแก้รายการของบิลที่ชำระแล้ว)
      const paid = await tx.sale.update({ where: { id: created.id }, data: { status: 'paid', docNo, seriesId, paidAt: now, received: st.received, change: st.change } });
      if (ctl)
        for (const l of q.lines.filter((x: any) => x.control))
          await tx.saleLineControl.create({ data: { saleId: paid.id, lineIdx: l.idx, docNo, legalClass: l.legalClass, productId: l.productId, productCode: l.productCode, name: String(l.name).slice(0, 250), qty: l.qty, unitName: String(l.unitName || '').slice(0, 60), ...ctl, by: a.username } });
      // แต้ม: ตัดแต้มที่ใช้ (ก้อนใกล้หมดอายุก่อน) + ลงแต้มที่ได้ — ล็อกตามลูกค้า ตรวจยอดซ้ำใน transaction
      const L = q.loyalty;
      if (created.customerId && L?.eligible && (L.redeem.points > 0 || L.earn > 0)) {
        await lockCustomer(tx, created.customerId);
        await expireDue(tx, created.customerId, now, a.username);
        if (L.redeem.points > 0) {
          const bal = await availableBalance(tx, created.customerId, now);
          need(bal + 1e-9 >= L.redeem.points, `แต้มไม่พอ (มี ${bal})`);
          const uses = await consumeLots(tx, created.customerId, L.redeem.points);
          await tx.loyaltyLedger.create({ data: { customerId: created.customerId, kind: 'redeem', points: -L.redeem.points, saleId: paid.id, docNo, uses, reason: `ส่วนลด ${L.redeem.discount} บาท`, by: a.username } });
        }
        if (L.earn > 0) {
          const prog = await tx.loyaltyProgram.findUnique({ where: { id: L.programId } });
          await earnLot(tx, { customerId: created.customerId, points: L.earn, program: prog, at: now, saleId: paid.id, docNo, kind: 'earn', by: a.username });
        }
      }
      await audit(tx, a.username, 'SALE', docNo, delivery ? 'ออกใบส่งสินค้า' : 'ขาย (ชำระแล้ว)', {
        docKind: delivery ? 'delivery' : undefined, dueDate: dueDate ?? undefined,
        terminal: t.code, shift: shiftId, total: q.totals.total, vatMode: q.vatMode, priceLevel: q.priceLevel, seller,
        payments: pays.map((p: any, i: number) => ({ method: p.m.code, amount: st.applied[i] })), change: st.change,
        credit: credit ? { amount: creditAmt, approvalId: credit.approval?.id, problems: credit.problems.map((x: any) => x.code) } : undefined, rounding: payable !== q.totals.total ? r2(payable - q.totals.total) : undefined,
        notable: SaleCalc.notable(q), belowCostBy: belowCostBy ?? undefined, controlled: ctl ? q.control!.lines.length : undefined, points: q.loyalty?.eligible ? { earned: q.loyalty.earn, redeemed: q.loyalty.redeem.points } : undefined,
      }, ['TERMINAL', t.id]);
      await this.events.emit(tx, 'sale.completed', paid.id, 1, {
        ref: docNo, actor: a.username, pickMode: s.lot_pick_mode, at: now.toISOString(),
        lines: q.lines.map((l: any) => ({ proId: String(l.stockProId), qtyBase: l.qtyBase, lotNo: l.lotNo })),
      });
      // ตั้งหนี้ที่ลูกหนี้ (ส่งเครดิตวันไปด้วย — ข้อมูลหลักเปลี่ยนภายหลังก็ยังเป็นหนี้ตามที่ขายไป)
      if (credit)
        await this.events.emit(tx, 'ar.invoice', paid.id, 1, {
          source: AR_SOURCE, sourceRef: paid.id, docNo, billDate: thDate(now), amount: creditAmt, customerId: credit.customer.id, customerCode: credit.customer.code,
          customerName: paid.customerName || credit.customer.name, creditDays: credit.credit?.creditDays, channel: delivery ? 'delivery' : 'pos', seller, by: a.username,
          approvalId: credit.approval?.kind === 'once' ? credit.approval.id : undefined,
        }, [this.ar.target]);
      return paid;
    });
    // ล็อกหน่วยที่ใช้ + บันทึกแจ้งเตือนขายต่ำกว่าทุน (ไม่สำเร็จไม่กระทบบิล)
    void this.master.afterSale(
      Array.from(new Set(q.lines.map((l: any) => l.productUnitId))),
      a.username,
      q.lines.some((l: any) => l.belowCost)
        ? { customerId: q.customerId ?? null, docNo: sale.docNo!, lines: q.lines.filter((l: any) => l.belowCost).map((l: any) => ({ productUnitId: l.productUnitId, priceSource: l.priceSource || 'MANUAL', pricePerBase: l.pricePerBaseExVat, costPerBase: Number(l.avgCostPerBase) })) }
        : null,
    );
    return this.get(sale.id);
  }

  @Post('sales/:id/void')
  @Can('sale.void')
  async void(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    const reason = str(b?.reason, 'เหตุผล', 300);
    const now = new Date();
    // บิลขายเชื่อ: ลูกค้าจ่ายหนี้บิลนี้ไปแล้ว = ยกเลิกไม่ได้ (ให้ยกเลิกใบเสร็จที่ลูกหนี้ก่อน)
    const creditPay = await this.prisma.salePayment.findFirst({ where: { saleId: id, kind: 'credit' as any } });
    if (creditPay) {
      const u = await this.ar.used(AR_SOURCE, id);
      need(!(u.used > 0.005), `บิลขายเชื่อนี้ลูกค้าชำระหนี้ไปแล้ว ${u.used} บาท — ยกเลิกใบเสร็จที่ลูกหนี้ก่อน`);
    }
    // หนี้ส่วนเพิ่ม/เครดิตจากการแก้ไขบิล (pos_edit) ต้องยังไม่ถูกตัด/หัก
    const edits = await this.prisma.saleRevision.findMany({ where: { saleId: id, NOT: { arDelta: 0 } } });
    for (const r of edits) {
      const u = await this.ar.used(AR_EDIT_SOURCE, `${id}:${r.revNo}`);
      need(!(u.used > 0.005), `ส่วนต่างจากแก้ไขบิลครั้งที่ ${r.revNo} ถูกตัดชำระ/หักไปแล้ว ${u.used} บาท ที่ลูกหนี้ — ยกเลิกใบเสร็จที่ลูกหนี้ก่อน`);
    }
    await this.prisma.$transaction(async (tx) => {
      const sale = found(await tx.sale.findUnique({ where: { id } }), 'บิล');
      need(sale.status === 'paid', sale.status === 'voided' ? 'บิลนี้ยกเลิกไปแล้ว' : 'ยกเลิกได้เฉพาะบิลที่ชำระแล้ว (บิลพักให้ลบ)');
      need(!(await tx.saleReturn.count({ where: { saleId: id, voided: null } })), 'บิลนี้มีการรับคืนสินค้าแล้ว — ยกเลิกทั้งบิลไม่ได้ ให้รับคืนรายการที่เหลือแทน');
      const { docNo } = await nextDocNo(tx, sale.branchId, sale.terminalId, 'VOID_NOTE', now);
      await tx.sale.update({ where: { id }, data: { status: 'voided', voidedAt: now, voidedBy: a.username, voidReason: reason, voidDocNo: docNo } });
      // ใบกำกับภาษีเต็มรูปของบิลนี้ยกเลิกตามไปด้วย
      // (ใบที่รวมหลายบิล ยกเลิกทั้งใบ — ออกใหม่ให้บิลที่เหลือได้)
      const ti = await tx.taxInvoice.findFirst({ where: { status: 'issued', sales: { some: { saleId: id } } } });
      if (ti) {
        await tx.taxInvoice.update({ where: { id: ti.id }, data: { status: 'voided', voidedAt: now, voidedBy: a.username, voidReason: `ยกเลิกบิล ${sale.docNo} (${docNo}): ${reason}`.slice(0, 300) } });
        await audit(tx, a.username, 'TAX_INVOICE', ti.docNo, 'ยกเลิกใบกำกับภาษีเต็มรูป (ยกเลิกบิล)', { sale: sale.docNo, voidDocNo: docNo }, ['TERMINAL', sale.terminalId]);
      }
      if (sale.customerId) await this.reversePoints(tx, sale, docNo, a.username);
      await audit(tx, a.username, 'SALE', sale.docNo!, 'ยกเลิกบิล', { reason, voidDocNo: docNo, total: Number(sale.total) }, ['TERMINAL', sale.terminalId]);
      await this.events.emit(tx, 'sale.voided', id, 2, { ref: sale.docNo, voidRef: docNo, actor: a.username });
      for (const r of edits) {
        const ref = `${id}:${r.revNo}`, why = `ยกเลิกบิล ${sale.docNo} (${docNo}): ${reason}`.slice(0, 500);
        if (Number(r.arDelta) > 0) await this.events.emit(tx, 'ar.invoice.void', ref, 2, { source: AR_EDIT_SOURCE, sourceRef: ref, reason: why, by: a.username }, [this.ar.target]);
        else await this.events.emit(tx, 'ar.credit.void', ref, 2, { source: AR_EDIT_SOURCE, sourceRef: ref, reason: why, by: a.username }, [this.ar.target]);
      }
      if (creditPay) await this.events.emit(tx, 'ar.invoice.void', id, 2, { source: AR_SOURCE, sourceRef: id, reason: `ยกเลิกบิล ${sale.docNo} (${docNo}): ${reason}`.slice(0, 500), by: a.username }, [this.ar.target]);
    });
    return this.get(id);
  }

  // ตรวจเครดิตก่อนเลือกจ่ายแบบลงบัญชี (หน้าขายแสดงยอดค้าง/วงเงิน/ปัญหา)
  @Post('sales/credit-check')
  @Can('pos.sell')
  creditCheck(@Body() b: any) {
    need(isUuid(b?.customerId), 'เลือกลูกค้า');
    const amount = r2(Number(b?.amount) || 0);
    need(amount >= 0, 'ยอดไม่ถูกต้อง');
    return this.ar.check(b.customerId, amount);
  }

  // ขออนุมัติขายเชื่อ (ร้านค้างเกินกำหนด/เกินวงเงิน/ถูกพัก) → กระดิ่งผู้อนุมัติ (ar.credit.approve)
  @Post('sales/credit-request')
  @Can('pos.sell')
  async creditRequest(@Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(b?.customerId), 'เลือกลูกค้า');
    const amount = r2(Number(b?.amount));
    need(amount > 0, 'ยอดต้องมากกว่า 0');
    const r = await this.ar.request(b.customerId, amount, a.username, optStr(b?.note, 500), optStr(b?.saleId, 100));
    await audit(this.prisma, a.username, 'CREDIT_REQUEST', r.customerCode, 'ขออนุมัติขายเชื่อ', { amount, approvalId: r.id });
    return r;
  }

  @Get('sales')
  @Can('pos.sell')
  async list(@Query() q: any, @CurrentActor() a: Actor) {
    const where: any = { status: q.status ? q.status : { in: ['paid', 'voided'] } };
    if (isUuid(q.terminalId)) where.terminalId = q.terminalId;
    if (isUuid(q.shiftId)) where.shiftId = q.shiftId;
    if (q.from || q.to) where.paidAt = { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lt: new Date(q.to) } : {}) };
    if (q.q) where.OR = [{ docNo: { contains: String(q.q), mode: 'insensitive' } }, { customerName: { contains: String(q.q), mode: 'insensitive' } }, { customerCode: { startsWith: String(q.q).trim() } }, { seller: String(q.q) }];
    if (isUuid(q.customerId)) where.customerId = q.customerId;
    // บิลที่ยังไม่มีใบกำกับเต็มรูปใช้อยู่ + มี VAT (เลือกบิลมารวมใบเดียว)
    if (q.noTaxInvoice) { where.taxInvoiceLinks = { none: { taxInvoice: { status: 'issued' } } }; where.vatMode = { not: 'none' }; where.docKind = 'pos'; }
    if (['pos', 'delivery'].includes(q.docKind)) where.docKind = q.docKind;
    if (!can(a, 'shift.manage') && !q.shiftId) where.seller = a.username;
    const take = Math.min(Number(q.take) || 100, 500);
    const [total, rows] = await Promise.all([this.prisma.sale.count({ where }), this.prisma.sale.findMany({ where, include: { payments: true, returns: { where: { voided: null }, select: { docNo: true, total: true } } }, orderBy: { paidAt: 'desc' }, take, skip: Number(q.skip) || 0 })]);
    return { total, rows: await attachPaymentNet(this.prisma, rows) };
  }

  @Get('sales/:id')
  @Can('pos.sell')
  async get(@Param('id') id: string) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    const sale = found(await this.prisma.sale.findUnique({ where: { id }, include: SALE_INCLUDE }), 'บิล');
    const terminal = await this.prisma.terminal.findUnique({ where: { id: sale.terminalId }, include: { branch: true } });
    const promotions = await this.prisma.salePromotion.findMany({ where: { saleId: id }, orderBy: { promoNo: 'asc' } });
    const shaped: any = shape(sale);
    shaped.lines = await this.master.attachShelf(shaped.lines || []);
    const [withNet] = await attachPaymentNet(this.prisma, [shaped]);
    return { ...withNet, terminal, promotions };
  }
}

// การจัดส่งของบิล (SRC-0115): ต้องอยู่ในรายการค่าตั้ง delivery_methods · ไม่ส่ง = null (ไม่ระบุ)
function deliveryOf(b: any, s: Record<string, any>): string | null {
  const v = optStr(b?.deliveryMethod, 40);
  if (!v) return null;
  const list: string[] = Array.isArray(s.delivery_methods) ? s.delivery_methods : [];
  need(list.includes(v), `ไม่รู้จักการจัดส่ง "${v}" — ตั้งรายการที่ตั้งค่า POS`);
  return v;
}

// YYYY-MM-DD + n วัน
function addDays(ymd: string, n: number) {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
