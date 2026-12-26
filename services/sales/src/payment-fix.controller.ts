// แก้ประเภทการชำระของบิลที่ชำระแล้ว (เลือกช่องทางผิด เช่น กดเงินสดแต่ลูกค้าโอน) — ผู้ใช้ยืนยัน 2026-12-26
// สิทธิ์เดียวกับแก้ไขบิล · การชำระเดิมไม่แก้ เพิ่มแถว sale_payment_fix · กะของบิลยังเปิด = ลงกะนั้น ไม่งั้นลงกะที่เปิดอยู่ของเครื่องที่แก้ (กะที่ปิดแล้วไม่เปลี่ยน)
import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { Actor, Can, CurrentActor } from './common/auth';
import { audit } from './common/audit';
import { need, optStr } from './common/http';
import { PrismaService, Tx } from './common/prisma.service';
import { checkFix, netByMethod } from './payment-fix';
import { found, isUuid } from './support';

@Controller()
export class PaymentFixController {
  constructor(private prisma: PrismaService) {}

  private async net(db: Tx | PrismaService, saleId: string) {
    const [pays, revs, fixes, methods] = await Promise.all([
      (db as any).salePayment.findMany({ where: { saleId } }),
      (db as any).saleRevision.findMany({ where: { saleId }, select: { settle: true } }),
      (db as any).salePaymentFix.findMany({ where: { saleId }, orderBy: { at: 'asc' } }),
      (db as any).paymentMethod.findMany({ select: { code: true, kind: true } }),
    ]);
    const kinds = Object.fromEntries(methods.map((m: any) => [m.code, m.kind]));
    return { net: netByMethod(pays, revs.flatMap((r: any) => (r.settle as any[]) || []), fixes, kinds), fixes };
  }

  // GET /sales/:id/payment-fixes → {net: ยอดสุทธิต่อช่องทาง, rows: ประวัติการแก้ (ใหม่ก่อน)}
  @Get('sales/:id/payment-fixes')
  @Can('pos.sell')
  async list(@Param('id') id: string) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    const { net, fixes } = await this.net(this.prisma, id);
    return { net, rows: fixes.map((f: any) => ({ ...f, amount: Number(f.amount) })).reverse() };
  }

  // POST /sales/:id/payment-fix {terminalId, from, to, amount, ref?, reason?}
  @Post('sales/:id/payment-fix')
  @Can('sale.edit')
  async fix(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    need(isUuid(b?.terminalId), 'ต้องเลือกเครื่องขาย (terminalId)');
    const from = String(b?.from || '').toUpperCase(), toCode = String(b?.to || '').toUpperCase();
    const amount = Number(b?.amount), ref = optStr(b?.ref, 100), reason = optStr(b?.reason, 300);
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM "sale" WHERE id = ${id}::uuid FOR UPDATE`;
      const sale = found(await tx.sale.findUnique({ where: { id } }), 'บิล');
      need(sale.status === 'paid', 'แก้การชำระได้เฉพาะบิลที่ชำระแล้ว');
      const t = found(await tx.terminal.findUnique({ where: { id: b.terminalId } }), 'เครื่องขาย');
      need(t.branchId === sale.branchId, 'แก้ได้เฉพาะเครื่องในสาขาเดียวกับบิล');
      const to = await tx.paymentMethod.findUnique({ where: { code: toCode } });
      const { net } = await this.net(tx, id);
      const err = checkFix(net, from, to ? { code: to.code, kind: to.kind, active: to.active, needsRef: to.needsRef } : null, amount, ref);
      need(!err, err!);
      // กะ: กะของบิลยังเปิด → ลงกะนั้น · ปิดแล้ว/ไม่มีกะ → กะที่เปิดอยู่ของเครื่องที่แก้
      const own = sale.shiftId ? await tx.shift.findUnique({ where: { id: sale.shiftId } }) : null;
      const shift = own?.status === 'open' ? own : await tx.shift.findFirst({ where: { terminalId: t.id, status: 'open' } });
      need(shift, `เครื่อง ${t.code} ยังไม่ได้เปิดกะ — เปิดกะก่อนแก้การชำระ (กะของบิลปิดไปแล้ว ส่วนต่างจะลงกะที่เปิดอยู่)`);
      const src = net.find((x) => x.method === from)!;
      const row = await tx.salePaymentFix.create({
        data: { saleId: id, shiftId: shift!.id, terminalId: t.id, fromMethod: from, fromName: src.name, toMethod: to!.code, toName: to!.name, amount, ref, reason, byUser: a.username },
      });
      await audit(tx, a.username, 'SALE', sale.docNo || id, 'แก้ประเภทการชำระ', { from, to: to!.code, amount, ref, reason, shiftId: shift!.id, sameShift: shift!.id === sale.shiftId }, ['TERMINAL', t.id]);
      return { ...row, amount: Number(row.amount), sameShift: shift!.id === sale.shiftId, shiftId: shift!.id };
    });
  }
}
