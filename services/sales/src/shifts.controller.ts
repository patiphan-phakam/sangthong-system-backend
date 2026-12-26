// กะ: เปิด (เงินทอนตั้งต้น) → เงินเข้า/ออกระหว่างกะ → ปิด (นับเงินแยกช่องทาง เทียบยอดระบบ)
import { Body, Controller, ForbiddenException, Get, Param, Post, Query } from '@nestjs/common';
import { Actor, Can, CurrentActor, can } from './common/auth';
import { audit } from './common/audit';
import { n, need, num, optStr, str } from './common/http';
import { PrismaService, Tx } from './common/prisma.service';
import { r2 } from './rules';
import { effectiveSettings } from './settings';
import { found, isUuid } from './support';

@Controller('shifts')
export class ShiftsController {
  constructor(private prisma: PrismaService) {}

  // ยอดที่ระบบคิดของกะ: แยกช่องทาง (ไม่รวมบิลที่ยกเลิก, หักเงินที่คืนจากใบรับคืนในกะนี้) + เงินสด = ตั้งต้น + ขายเงินสด − คืนเงินสด + เข้า − ออก
  async expected(db: Tx | PrismaService, shiftId: string) {
    const shift = found(await (db as any).shift.findUnique({ where: { id: shiftId }, include: { cash: true } }), 'กะ');
    const pays: any[] = await (db as any).salePayment.findMany({ where: { sale: { shiftId, status: 'paid' } } });
    const sales: any[] = await (db as any).sale.findMany({ where: { shiftId, status: { in: ['paid', 'voided'] } }, select: { status: true, total: true, vatAmount: true, billDiscount: true } });
    const byMethod: Record<string, { name: string; amount: number; count: number }> = {};
    for (const p of pays) {
      const x = (byMethod[p.methodCode] ||= { name: p.methodName, amount: 0, count: 0 });
      x.amount = r2(x.amount + n(p.amount));
      x.count++;
    }
    // ใบรับคืนที่จ่ายเงินคืนในกะนี้ (บิลเดิมอาจอยู่กะอื่น) — หักออกจากช่องทางที่คืน
    const rets: any[] = await (db as any).saleReturn.findMany({ where: { shiftId, voided: null }, include: { refunds: true } });
    const refundBy: Record<string, number> = {};
    for (const r of rets)
      for (const p of r.refunds) {
        const x = (byMethod[p.methodCode] ||= { name: p.methodName, amount: 0, count: 0 });
        x.amount = r2(x.amount - n(p.amount));
        (x as any).refund = r2(((x as any).refund || 0) + n(p.amount));
        refundBy[p.methodCode] = r2((refundBy[p.methodCode] || 0) + n(p.amount));
      }
    // เงินส่วนต่างจากแก้ไขบิลที่รับ/คืนในกะนี้ (บิลเดิมอาจอยู่กะอื่น; บิลที่ยกเลิกภายหลังไม่นับ — เหมือนเงินของบิลนั้น)
    const revs: any[] = await (db as any).saleRevision.findMany({ where: { shiftId, sale: { status: 'paid' } }, select: { settle: true } });
    const edit = { count: 0, collect: 0, refund: 0 };
    for (const r of revs) {
      edit.count++;
      for (const p of (r.settle as any[]) || []) {
        const x = (byMethod[p.method] ||= { name: p.name, amount: 0, count: 0 });
        x.amount = r2(x.amount + n(p.amount));
        if (n(p.amount) < 0) {
          (x as any).refund = r2(((x as any).refund || 0) - n(p.amount));
          refundBy[p.method] = r2((refundBy[p.method] || 0) - n(p.amount));
          edit.refund = r2(edit.refund - n(p.amount));
        } else edit.collect = r2(edit.collect + n(p.amount));
      }
    }
    // แก้ประเภทการชำระที่ลงกะนี้ (บิลเดิมอาจอยู่กะอื่นที่ปิดแล้ว): ช่องทางเดิม − / ช่องทางใหม่ + · บิลที่ยกเลิกภายหลังไม่นับ
    const fx0: any[] = await (db as any).salePaymentFix.findMany({ where: { shiftId } });
    const paidIds = new Set<string>(fx0.length ? (await (db as any).sale.findMany({ where: { id: { in: [...new Set(fx0.map((f) => f.saleId))] }, status: 'paid' }, select: { id: true } })).map((x: any) => x.id) : []);
    const fix = { count: 0, amount: 0 };
    const fixBy: Record<string, number> = {};
    for (const f of fx0) {
      if (!paidIds.has(f.saleId)) continue;
      fix.count++;
      fix.amount = r2(fix.amount + n(f.amount));
      const a = (byMethod[f.fromMethod] ||= { name: f.fromName, amount: 0, count: 0 });
      a.amount = r2(a.amount - n(f.amount));
      const b = (byMethod[f.toMethod] ||= { name: f.toName, amount: 0, count: 0 });
      b.amount = r2(b.amount + n(f.amount));
      fixBy[f.fromMethod] = r2((fixBy[f.fromMethod] || 0) - n(f.amount));
      fixBy[f.toMethod] = r2((fixBy[f.toMethod] || 0) + n(f.amount));
    }
    const cashIn = r2(shift.cash.filter((c: any) => c.kind === 'in').reduce((s: number, c: any) => s + n(c.amount), 0));
    const cashOut = r2(shift.cash.filter((c: any) => c.kind === 'out').reduce((s: number, c: any) => s + n(c.amount), 0));
    const cashRefund = refundBy.CASH || 0;
    const cashSales = r2((byMethod.CASH?.amount || 0) + cashRefund);
    const paid = sales.filter((s) => s.status === 'paid');
    return {
      shift,
      byMethod,
      cash: { opening: n(shift.openingCash), sales: cashSales, refund: cashRefund, in: cashIn, out: cashOut, expected: r2(n(shift.openingCash) + cashSales - cashRefund + cashIn - cashOut) },
      bills: paid.length,
      voided: sales.length - paid.length,
      edits: edit,
      paymentFixes: { ...fix, byMethod: fixBy },
      returns: { count: rets.length, total: r2(rets.reduce((s, x) => s + n(x.total), 0)), vat: r2(rets.reduce((s, x) => s + n(x.vatAmount), 0)) },
      total: r2(paid.reduce((s, x) => s + n(x.total), 0)),
      vat: r2(paid.reduce((s, x) => s + n(x.vatAmount), 0)),
      discount: r2(paid.reduce((s, x) => s + n(x.billDiscount), 0)),
    };
  }

  @Get('current')
  @Can('pos.sell')
  async current(@Query('terminalId') terminalId: string) {
    need(isUuid(terminalId), 'terminalId ไม่ถูกต้อง');
    const s = await this.prisma.shift.findFirst({ where: { terminalId, status: 'open' } });
    return s ? this.expected(this.prisma, s.id) : null;
  }

  @Get()
  @Can('pos.sell')
  async list(@Query() q: any, @CurrentActor() a: Actor) {
    const where: any = {};
    if (isUuid(q.terminalId)) where.terminalId = q.terminalId;
    if (q.status) where.status = q.status;
    if (!can(a, 'shift.manage')) where.openedBy = a.username;
    return this.prisma.shift.findMany({ where, orderBy: { openedAt: 'desc' }, take: Math.min(Number(q.take) || 50, 200) });
  }

  @Get(':id')
  @Can('pos.sell')
  get(@Param('id') id: string) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    return this.expected(this.prisma, id);
  }

  @Post('open')
  @Can('pos.sell')
  async open(@Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(b?.terminalId), 'ต้องเลือกเครื่องขาย');
    const t = found(await this.prisma.terminal.findUnique({ where: { id: b.terminalId } }), 'เครื่องขาย');
    const s = await effectiveSettings(this.prisma as any, t.branchId, t.id);
    let templateId: string | null = null;
    if (s.shift_mode === 'template') {
      need(isUuid(b.templateId), 'ต้องเลือกช่วงกะ (เช้า/บ่าย/ดึก)');
      const tpl = found(await this.prisma.shiftTemplate.findUnique({ where: { id: b.templateId } }), 'ช่วงกะ');
      need(tpl.active && tpl.branchId === t.branchId, 'ช่วงกะนี้ใช้ไม่ได้');
      templateId = tpl.id;
    }
    const openingCash = b.openingCash === undefined || b.openingCash === '' ? 0 : num(b.openingCash, 'เงินทอนตั้งต้น', { allowZero: true });
    return this.prisma.$transaction(async (tx) => {
      const exists = await tx.shift.findFirst({ where: { terminalId: t.id, status: 'open' } });
      need(!exists, `เครื่อง ${t.code} มีกะเปิดอยู่แล้ว (เปิดโดย ${exists?.openedBy})`);
      const shift = await tx.shift.create({ data: { branchId: t.branchId, terminalId: t.id, templateId, openedBy: a.username, openingCash } });
      await audit(tx, a.username, 'SHIFT', shift.id, 'เปิดกะ', { terminal: t.code, openingCash, templateId }, ['TERMINAL', t.id]);
      return shift;
    });
  }

  @Post(':id/cash')
  @Can('pos.sell')
  async cash(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(['in', 'out'].includes(b?.kind), 'kind ต้องเป็น in หรือ out');
    const amount = num(b.amount, 'จำนวนเงิน');
    const reason = str(b.reason, 'เหตุผล', 200);
    return this.prisma.$transaction(async (tx) => {
      const shift = await this.openShift(tx, id, a);
      const m = await tx.cashMovement.create({ data: { shiftId: shift.id, kind: b.kind, amount, reason, by: a.username } });
      await audit(tx, a.username, 'SHIFT', shift.id, b.kind === 'in' ? 'นำเงินเข้าลิ้นชัก' : 'นำเงินออกจากลิ้นชัก', { amount, reason }, ['TERMINAL', shift.terminalId]);
      return m;
    });
  }

  private async openShift(tx: Tx, id: string, a: Actor) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    const shift = found(await tx.shift.findUnique({ where: { id } }), 'กะ');
    need(shift.status === 'open', 'กะนี้ปิดแล้ว');
    if (shift.openedBy !== a.username && !can(a, 'shift.manage')) throw new ForbiddenException(`กะนี้เปิดโดย ${shift.openedBy} — ปิด/แก้แทนต้องมีสิทธิ์ shift.manage`);
    return shift;
  }

  // ปิดกะ: counted = ยอดที่นับได้แยกช่องทาง เช่น { CASH: 5230 } (ไม่ส่งช่องทางไหน = ถือว่าตรงกับระบบ)
  @Post(':id/close')
  @Can('pos.sell')
  async close(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      const shift = await this.openShift(tx, id, a);
      const s = await effectiveSettings(tx, shift.branchId, shift.terminalId);
      const held = await tx.sale.count({ where: { terminalId: shift.terminalId, status: 'held' } });
      const e = await this.expected(tx, shift.id);
      const expected: Record<string, number> = { CASH: e.cash.expected };
      for (const [k, v] of Object.entries(e.byMethod)) if (k !== 'CASH') expected[k] = v.amount;
      const counted: Record<string, number> = {};
      const input = b?.counted && typeof b.counted === 'object' ? b.counted : {};
      if (s.shift_cash_count) need(input.CASH !== undefined && input.CASH !== '', 'ต้องนับเงินสดในลิ้นชักก่อนปิดกะ');
      for (const k of Object.keys(expected)) counted[k] = input[k] === undefined || input[k] === '' ? expected[k] : num(input[k], `ยอดนับ ${k}`, { allowZero: true });
      const diffTotal = r2(Object.keys(expected).reduce((sum, k) => sum + counted[k] - expected[k], 0));
      const closed = await tx.shift.update({ where: { id: shift.id }, data: { status: 'closed', closedBy: a.username, closedAt: new Date(), expected, counted, diffTotal, note: optStr(b?.note, 500) } });
      await audit(tx, a.username, 'SHIFT', shift.id, 'ปิดกะ', { expected, counted, diffTotal, bills: e.bills, total: e.total, heldLeft: held }, ['TERMINAL', shift.terminalId]);
      return { ...closed, summary: e, heldLeft: held };
    });
  }
}
