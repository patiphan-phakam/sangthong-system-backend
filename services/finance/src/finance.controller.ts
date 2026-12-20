import { Body, Controller, Get, NotFoundException, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import { Actor, Can, CurrentActor, InternalKeyGuard, Public } from './common/auth';
import { audit } from './common/audit';
import { nextDocNo } from './common/doc-number';
import { date, n, need, num, optStr, str } from './common/http';
import { PrismaService, Tx } from './common/prisma.service';
import { checkAllocations, dueDate, periodRange, round2 } from './rules';
import { ArService } from './ar.service';

const VAT = 0.07;
const TOPICS = ['supplier_return', 'rebate', 'promo_claim', 'price_protection', 'other'];

@Controller()
export class FinanceController {
  constructor(private prisma: PrismaService, private ar: ArService) {}

  // ---------- เหตุการณ์ ----------
  // goods.received → ตั้งหนี้ตาม Invoice (Invoice เดียวรับหลายครั้ง รวมเป็นรายการเดียว)
  @Public()
  @UseGuards(InternalKeyGuard)
  @Post('internal/events')
  async event(@Body() b: any) {
    need(b && b.eventId && b.type, 'event ไม่ครบ');
    if (b.type === 'supplier_return.credit') return this.supplierReturnCredit(b);
    if (b.type === 'goods.adjusted') return this.goodsAdjusted(b);
    // ลูกหนี้ (AR-DESIGN-v1 §2): บิลเครดิตจากหน้าร้าน/บิลส่ง/เว็บ — ซ้ำ (source+sourceRef) = ข้าม
    if (b.type === 'ar.invoice') return this.ar.invoiceEvent(b);
    if (b.type === 'ar.invoice.void') return this.ar.invoiceVoidEvent(b);
    if (b.type === 'ar.credit') return this.ar.creditEvent(b);
    if (b.type === 'ar.credit.void') return this.ar.creditVoidEvent(b);
    if (b.type !== 'goods.received') return { ok: true, ignored: b.type };
    return this.prisma.$transaction(async (tx) => {
      if (await tx.processedEvent.findUnique({ where: { eventId: b.eventId } })) return { ok: true, duplicate: true };
      const p = b.payload;
      const { subtotal, cashDisc, vat } = amounts(p.lines, p.payCash, p.cashDiscPct, p.vat);
      const received = new Date(p.receivedAt);
      const invoiceNo = p.invoiceNo || p.grnNo;
      const old = await tx.payable.findUnique({ where: { supplierId_invoiceNo: { supplierId: p.supplierId, invoiceNo } } });
      const row = old
        ? await tx.payable.update({
            where: { id: old.id },
            data: { grnNos: { push: p.grnNo }, subtotal: { increment: subtotal }, cashDisc: { increment: cashDisc }, vat: { increment: vat }, total: { increment: round2(subtotal - cashDisc + vat) } },
          })
        : await tx.payable.create({
            data: {
              supplierId: p.supplierId, invoiceNo, invoiceDate: received, dueDate: dueDate(received, p.creditDays || 0, p.payMode), poNo: p.poNo, grnNos: [p.grnNo],
              subtotal, cashDisc, vat, total: round2(subtotal - cashDisc + vat), eventId: b.eventId,
            },
          });
      await tx.processedEvent.create({ data: { eventId: b.eventId, type: b.type } });
      await audit(tx, 'system', 'PAYABLE', invoiceNo, old ? 'เพิ่มใบรับเข้าเจ้าหนี้เดิม' : 'ตั้งหนี้จากใบรับ', { grnNo: p.grnNo, subtotal, cashDisc, vat });
      return { ok: true, payableId: row.id };
    });
  }

  // ยอดที่จ่าย/หัก CN ไปแล้วของ Invoice — purchasing ถามก่อนแก้ใบรับ (จ่ายแล้ว = ไม่ให้แก้ยอด)
  @Public()
  @UseGuards(InternalKeyGuard)
  @Post('internal/payable-paid')
  async payablePaid(@Body() b: any) {
    need(b?.supplierId && b?.invoiceNo, 'ต้องมี supplierId และ invoiceNo');
    const p = await this.prisma.payable.findUnique({ where: { supplierId_invoiceNo: { supplierId: String(b.supplierId), invoiceNo: String(b.invoiceNo) } }, include: { allocations: true, credits: true } });
    if (!p) return { paid: 0, found: false };
    return { paid: round2(n(p.total) - remaining(p)), found: true, status: p.status };
  }

  // ยอดที่ลูกหนี้หักเครดิตจากแหล่งภายนอกไปแล้ว — ระบบคืนถามก่อนยกเลิก CN ลูกค้า (AR_OWNS_CN)
  @Public()
  @UseGuards(InternalKeyGuard)
  @Post('internal/ar-credit-used')
  async arCreditUsed(@Body() b: any) {
    need(b?.source && b?.sourceRef, 'ต้องมี source และ sourceRef');
    return this.ar.creditUsed(String(b.source), String(b.sourceRef));
  }

  // goods.adjusted (แก้ใบรับก่อนตรวจ): ถอนยอดเดิมออกจาก Invoice เดิม แล้วใส่ยอดใหม่เข้า Invoice ใหม่ (เลขเดิมหรือที่แก้)
  // Invoice เดิมเหลือ 0 และไม่มีใบรับอื่น = void
  private goodsAdjusted(b: any) {
    const p = b.payload || {};
    need(p.grnNo && p.supplierId && p.before?.lines && p.after?.lines, 'goods.adjusted ไม่ครบ');
    return this.prisma.$transaction(async (tx) => {
      if (await tx.processedEvent.findUnique({ where: { eventId: b.eventId } })) return { ok: true, duplicate: true };
      const old = amounts(p.before.lines, p.payCash, p.cashDiscPct, p.before.vat);
      const nw = amounts(p.after.lines, p.payCash, p.cashDiscPct, p.after.vat);
      const oldInv = p.before.invoiceNo || p.grnNo;
      const newInv = p.after.invoiceNo || p.grnNo;
      const prev = await tx.payable.findUnique({ where: { supplierId_invoiceNo: { supplierId: p.supplierId, invoiceNo: oldInv } } });
      need(prev, `ไม่พบเจ้าหนี้ Invoice ${oldInv} — เหตุการณ์รับสินค้ายังไม่ถึง (ลองใหม่ภายหลัง)`);
      const moved = oldInv !== newInv;
      const left = await tx.payable.update({
        where: { id: prev.id },
        data: {
          subtotal: { decrement: old.subtotal - (moved ? 0 : nw.subtotal) },
          cashDisc: { decrement: old.cashDisc - (moved ? 0 : nw.cashDisc) },
          vat: { decrement: old.vat - (moved ? 0 : nw.vat) },
          total: { decrement: round2(old.total - (moved ? 0 : nw.total)) },
          ...(moved ? { grnNos: prev.grnNos.filter((g) => g !== p.grnNo) } : {}),
        },
      });
      if (moved) {
        if (!left.grnNos.length && Math.abs(n(left.total)) < 0.005) await tx.payable.update({ where: { id: left.id }, data: { status: 'void' } });
        const dest = await tx.payable.findUnique({ where: { supplierId_invoiceNo: { supplierId: p.supplierId, invoiceNo: newInv } } });
        const received = new Date(p.receivedAt);
        if (dest)
          await tx.payable.update({ where: { id: dest.id }, data: { grnNos: { push: p.grnNo }, subtotal: { increment: nw.subtotal }, cashDisc: { increment: nw.cashDisc }, vat: { increment: nw.vat }, total: { increment: nw.total } } });
        else
          await tx.payable.create({ data: { supplierId: p.supplierId, invoiceNo: newInv, invoiceDate: received, dueDate: dueDate(received, p.creditDays || 0, p.payMode), poNo: p.poNo, grnNos: [p.grnNo], subtotal: nw.subtotal, cashDisc: nw.cashDisc, vat: nw.vat, total: nw.total } });
      }
      for (const inv of moved ? [oldInv, newInv] : [oldInv]) {
        const row = await tx.payable.findUnique({ where: { supplierId_invoiceNo: { supplierId: p.supplierId, invoiceNo: inv } } });
        if (row && row.status !== 'void') await refreshStatus(tx, row.id);
      }
      await tx.processedEvent.create({ data: { eventId: b.eventId, type: b.type } });
      await audit(tx, p.by || 'system', 'PAYABLE', newInv, `แก้ใบรับ ${p.grnNo} ครั้งที่ ${p.editNo ?? '-'}`, { reason: p.reason, from: { invoiceNo: oldInv, ...old }, to: { invoiceNo: newInv, ...nw } });
      return { ok: true };
    });
  }

  // CN จากบริษัทตามผลใบส่งคืน (service returns) → หักเจ้าหนี้ได้เหมือน CN อื่น (BR-AP-002)
  private supplierReturnCredit(b: any) {
    const p = b.payload || {};
    need(p.supplierId && p.srNo && Number(p.amount) > 0, 'ข้อมูล CN ไม่ครบ');
    return this.prisma.$transaction(async (tx) => {
      if (await tx.processedEvent.findUnique({ where: { eventId: b.eventId } })) return { ok: true, duplicate: true };
      const c = await tx.supplierCredit.create({
        data: {
          supplierId: p.supplierId, topic: 'supplier_return', supplierCnNo: p.cnNo || null, cnDate: p.cnDate ? new Date(p.cnDate) : new Date(),
          refType: 'SR', refNo: p.srNo, expected: p.expected === undefined || p.expected === null ? null : Number(p.expected),
          amount: Number(p.amount), vat: Number(p.vat) || 0, createdBy: p.actor || 'system',
        },
      });
      await tx.processedEvent.create({ data: { eventId: b.eventId, type: b.type } });
      await audit(tx, p.actor || 'system', 'SUPPLIER_CN', p.cnNo || c.id, 'รับ CN จากใบส่งคืนบริษัท', { srNo: p.srNo, amount: Number(p.amount) });
      return { ok: true, creditId: c.id };
    });
  }

  // ---------- เจ้าหนี้ ----------
  @Can('payable.view')
  @Get('payables')
  async payables(@Query('status') status?: string, @Query('supplierId') supplierId?: string, @Query('q') q?: string) {
    // q = invoice no. contains, all suppliers (SRC-0101 B2)
    const term = typeof q === 'string' ? q.trim().slice(0, 50) : '';
    const rows = await this.prisma.payable.findMany({
      where: { ...(status ? { status: status as any } : { status: { in: ['open', 'partial'] } }), ...(supplierId ? { supplierId } : {}), ...(term ? { invoiceNo: { contains: term, mode: 'insensitive' as const } } : {}) },
      orderBy: { dueDate: 'asc' },
      take: 500,
      include: { allocations: true, credits: true },
    });
    return rows.map((r) => ({ ...r, remaining: remaining(r) }));
  }

  // จ่าย 1 ครั้งตัดได้หลายใบ — หลักฐานตามชนิดแนบผ่าน attachment (รอบถัดไป: ระบบเก็บรูปบน server)
  @Can('payment.create')
  @Post('payments')
  pay(@Body() b: any, @CurrentActor() a: Actor) {
    need(['cash', 'transfer', 'cheque'].includes(b.method), 'เลือกวิธีจ่าย เงินสด/โอน/เช็ค');
    const amount = num(b.amount, 'ยอดจ่าย', { min: 0.01 });
    need(Array.isArray(b.allocations), 'เลือกใบที่จ่าย');
    return this.prisma.$transaction(async (tx) => {
      const ids = b.allocations.map((x: any) => String(x.payableId));
      const rows = await tx.payable.findMany({ where: { id: { in: ids } }, include: { allocations: true, credits: true } });
      const allocs = b.allocations.map((x: any) => {
        const r = rows.find((p) => p.id === x.payableId);
        need(r && r.status !== 'paid' && r.status !== 'void', 'ใบที่เลือกปิดแล้วหรือไม่พบ');
        need(!b.supplierId || r.supplierId === b.supplierId, 'ทุกใบต้องเป็นผู้ขายเดียวกัน');
        return { payableId: r.id, amount: Number(x.amount), remaining: remaining(r) };
      });
      need(new Set(rows.map((r) => r.supplierId)).size === 1, 'ทุกใบต้องเป็นผู้ขายเดียวกัน');
      const err = checkAllocations(amount, allocs);
      need(!err, err);
      const no = await nextDocNo(tx, 'PV');
      const pay = await tx.payment.create({
        data: { no, supplierId: rows[0].supplierId, method: b.method, amount, paidAt: b.paidAt ? new Date(b.paidAt) : new Date(), paidBy: a.username, note: optStr(b.note), allocations: { create: allocs.map((x) => ({ payableId: x.payableId, amount: x.amount })) } },
        include: { allocations: true },
      });
      for (const x of allocs) await refreshStatus(tx, x.payableId);
      // จ่ายตามใบวางบิล → ปิดใบ (ผูกเลขจ่าย)
      if (b.billingNoteId) {
        const note = await tx.billingNote.findUnique({ where: { id: String(b.billingNoteId) } });
        need(note && note.status === 'open' && note.supplierId === rows[0].supplierId, 'ใบวางบิลไม่ถูกต้องหรือปิดแล้ว');
        await tx.billingNote.update({ where: { id: note.id }, data: { status: 'paid', paymentId: pay.id } });
      }
      await audit(tx, a.username, 'PAYMENT', no, 'จ่ายเงิน', { method: b.method, amount, invoices: allocs.length, billingNoteId: b.billingNoteId || null });
      return pay;
    });
  }

  @Can('payment.view')
  @Get('payments')
  payments(@Query('supplierId') supplierId?: string) {
    return this.prisma.payment.findMany({
      where: supplierId ? { supplierId } : {},
      orderBy: { paidAt: 'desc' },
      take: 200,
      include: { allocations: { include: { payable: { select: { invoiceNo: true } } } } },
    }).then(async (rows) => {
      const files = await this.prisma.attachment.groupBy({ by: ['entityId'], where: { entityType: 'payment', entityId: { in: rows.map((r) => r.id) } }, _count: true });
      return rows.map((r) => ({ ...r, attachments: files.find((f) => f.entityId === r.id)?._count || 0 }));
    });
  }

  // ใบเดียว — หน้าพิมพ์ใบยืนยันการชำระ (SRC-0101 B4): บิลที่ตัด + ไฟล์แนบ (รวมลายเซ็นผู้แทน kind signature)
  @Can('payment.view')
  @Get('payments/:id')
  async payment(@Param('id') id: string) {
    need(/^[0-9a-f-]{36}$/.test(id), 'id ไม่ถูกต้อง');
    const p = await this.prisma.payment.findUnique({
      where: { id },
      include: { allocations: { include: { payable: { select: { invoiceNo: true, invoiceDate: true, dueDate: true, total: true, poNo: true } } } } },
    });
    if (!p) throw new NotFoundException('ไม่พบการจ่าย');
    const files = await this.prisma.attachment.findMany({ where: { entityType: 'payment', entityId: id }, orderBy: { uploadedAt: 'asc' } });
    return { ...p, files };
  }

  // ---------- CN บริษัท (SRC-0071) ----------
  @Can('supplier_credit.view')
  @Get('supplier-credits')
  async credits(@Query('supplierId') supplierId?: string, @Query('status') status?: string) {
    const rows = await this.prisma.supplierCredit.findMany({
      where: { ...(supplierId ? { supplierId } : {}), ...(status ? { status: status as any } : {}) },
      orderBy: { cnDate: 'desc' },
      take: 200,
      include: { allocations: { include: { payable: { select: { invoiceNo: true } } } } },
    });
    return rows.map((c) => ({ ...c, left: round2(n(c.amount) - c.allocations.reduce((s, x) => s + n(x.amount), 0)) }));
  }

  @Can('supplier_credit.create')
  @Post('supplier-credits')
  addCredit(@Body() b: any, @CurrentActor() a: Actor) {
    need(TOPICS.includes(b.topic), 'หัวข้อ CN ต้องเป็น ' + TOPICS.join(' / '));
    return this.prisma.$transaction(async (tx) => {
      const c = await tx.supplierCredit.create({
        data: {
          supplierId: str(b.supplierId, 'ผู้ขาย', 60), topic: b.topic, supplierCnNo: optStr(b.supplierCnNo, 60), cnDate: date(b.cnDate, 'วันที่ CN'),
          refType: optStr(b.refType, 20), refNo: optStr(b.refNo, 60), expected: b.expected === undefined ? null : num(b.expected, 'ยอดที่ควรได้', { min: 0 }),
          amount: num(b.amount, 'ยอด CN', { min: 0.01 }), vat: b.vat ? num(b.vat, 'VAT', { min: 0 }) : 0, createdBy: a.username,
        },
      });
      await audit(tx, a.username, 'SUPPLIER_CN', c.supplierCnNo || c.id, 'รับ CN บริษัท', { topic: c.topic, amount: n(c.amount), expected: c.expected === null ? null : n(c.expected) });
      return c;
    });
  }

  @Can('supplier_credit.allocate')
  @Post('supplier-credits/:id/allocate')
  allocate(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const amount = num(b.amount, 'ยอดที่หัก', { min: 0.01 });
    return this.prisma.$transaction(async (tx) => {
      const c = await tx.supplierCredit.findUnique({ where: { id }, include: { allocations: true } });
      if (!c) throw new NotFoundException('ไม่พบ CN');
      const left = round2(n(c.amount) - c.allocations.reduce((s, x) => s + n(x.amount), 0));
      need(amount <= left + 0.005, `CN เหลือ ${left}`);
      const p = await tx.payable.findUnique({ where: { id: str(b.payableId, 'ใบแจ้งหนี้', 60) }, include: { allocations: true, credits: true } });
      need(p && p.supplierId === c.supplierId, 'ใบแจ้งหนี้ต้องเป็นของผู้ขายเดียวกัน');
      need(amount <= remaining(p) + 0.005, 'หักเกินยอดค้างของใบ');
      await tx.creditAllocation.create({ data: { creditId: id, payableId: p.id, amount, by: a.username } });
      await tx.supplierCredit.update({ where: { id }, data: { status: amount >= left - 0.005 ? 'used' : 'partially_used' } });
      await refreshStatus(tx, p.id);
      await audit(tx, a.username, 'SUPPLIER_CN', c.supplierCnNo || c.id, 'หัก CN จากเจ้าหนี้', { invoiceNo: p.invoiceNo, amount });
      return { ok: true };
    });
  }

  // ได้ CN น้อยกว่าที่ควรได้ → ปิดพร้อมเหตุผล พี่แจ็คอนุมัติ (SRC-0071)
  @Can('supplier_credit.close_short')
  @Post('supplier-credits/:id/close-short')
  closeShort(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const reason = str(b.reason, 'เหตุผล', 500);
    return this.prisma.$transaction(async (tx) => {
      const c = await tx.supplierCredit.update({ where: { id }, data: { status: 'closed_short', shortReason: reason, approvedBy: a.username } });
      await audit(tx, a.username, 'SUPPLIER_CN', c.supplierCnNo || c.id, 'ปิด CN ที่ได้น้อยกว่าควรได้', { expected: c.expected === null ? null : n(c.expected), amount: n(c.amount), reason });
      return c;
    });
  }

  // ---------- งบเงินสด (BR-PURCHASE-013) ----------
  @Can('budget.view')
  @Get('budgets')
  budgets() {
    return this.prisma.budget.findMany({ orderBy: { effectiveFrom: 'desc' } });
  }

  @Can('budget.manage')
  @Put('budgets')
  setBudget(@Body() b: any, @CurrentActor() a: Actor) {
    need(['all', 'supplier'].includes(b.scope), 'scope ต้องเป็น all หรือ supplier');
    need(['day', 'week', 'month'].includes(b.period), 'period ต้องเป็น day / week / month');
    if (b.scope === 'supplier') need(b.supplierId, 'เลือกผู้ขาย');
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.budget.create({
        data: { scope: b.scope, supplierId: b.scope === 'supplier' ? b.supplierId : null, period: b.period, amount: num(b.amount, 'งบ', { min: 0 }), effectiveFrom: b.effectiveFrom ? date(b.effectiveFrom, 'วันเริ่ม') : new Date(), updatedBy: a.username },
      });
      await audit(tx, a.username, 'BUDGET', row.id, 'ตั้งงบ', { scope: row.scope, supplierId: row.supplierId, period: row.period, amount: n(row.amount) });
      return row;
    });
  }

  // ยอดใช้งบของรอบที่มีวันที่ at = เจ้าหนี้ที่ครบกำหนดในรอบนั้น (ยอดคาดการณ์จาก PO อ่านจาก purchasing — รอบถัดไป)
  @Can('budget.view')
  @Get('budgets/usage')
  async usage(@Query('at') at?: string) {
    const when = at ? date(at, 'วันที่') : new Date();
    const budgets = await this.prisma.budget.findMany({ where: { effectiveFrom: { lte: when } }, orderBy: { effectiveFrom: 'desc' } });
    const latest = new Map<string, any>();
    budgets.forEach((x) => { const k = `${x.scope}|${x.supplierId || ''}|${x.period}`; if (!latest.has(k)) latest.set(k, x); });
    const out = [];
    for (const bud of latest.values()) {
      const r = periodRange(when, bud.period);
      const agg = await this.prisma.payable.aggregate({
        _sum: { total: true },
        where: { status: { not: 'void' }, dueDate: { gte: r.from, lte: r.to }, ...(bud.scope === 'supplier' ? { supplierId: bud.supplierId } : {}) },
      });
      const used = n(agg._sum.total);
      out.push({ ...bud, from: r.from, to: r.to, used, left: round2(n(bud.amount) - used), over: used > n(bud.amount) });
    }
    return out;
  }
}

// ยอดของใบรับ: ก่อน VAT − ส่วนลดเงินสด + VAT
function amounts(lines: any[], payCash: boolean, cashDiscPct: number | null, vat: boolean) {
  const subtotal = round2(lines.reduce((s: number, l: any) => s + Number(l.amount), 0));
  const cashDisc = payCash && cashDiscPct ? round2((subtotal * cashDiscPct) / 100) : 0;
  const v = vat ? round2((subtotal - cashDisc) * VAT) : 0;
  return { subtotal, cashDisc, vat: v, total: round2(subtotal - cashDisc + v) };
}

export function remaining(p: any): number {
  const paid = (p.allocations || []).reduce((s: number, x: any) => s + n(x.amount), 0);
  const cn = (p.credits || []).reduce((s: number, x: any) => s + n(x.amount), 0);
  return round2(n(p.total) - paid - cn);
}

export async function refreshStatus(tx: Tx, payableId: string) {
  const p = await (tx as any).payable.findUnique({ where: { id: payableId }, include: { allocations: true, credits: true } });
  const left = remaining(p);
  const status = left <= 0.005 ? 'paid' : left < n(p.total) - 0.005 ? 'partial' : 'open';
  if (status !== p.status) await (tx as any).payable.update({ where: { id: payableId }, data: { status } });
}
