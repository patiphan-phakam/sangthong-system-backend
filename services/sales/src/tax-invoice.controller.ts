// ใบกำกับภาษีเต็มรูป (ม.86/4) — ออกจากบิลขายหน้าร้านที่ชำระแล้วตามที่ลูกค้าขอ (ตอนชำระหรือย้อนหลัง)
// ยอด/รายการ/VAT มาจากบิลเดิม (ใบอย่างย่อ) · ผู้ซื้อเก็บเป็น snapshot · แก้ไม่ได้ ยกเลิกแล้วออกใหม่ (เลขใหม่)
import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { Actor, Can, CurrentActor } from './common/auth';
import { audit } from './common/audit';
import { need, str } from './common/http';
import { PrismaService } from './common/prisma.service';
import { checkBuyer } from './rules';
import { found, isUuid, nextDocNo } from './support';

@Controller()
export class TaxInvoiceController {
  constructor(private prisma: PrismaService) {}

  @Post('sales/:id/tax-invoice')
  @Can('pos.sell')
  async issue(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    const c = checkBuyer(b);
    need(!c.error, c.error!);
    const now = new Date();
    const ti = await this.prisma.$transaction(async (tx) => {
      const sale = found(await tx.sale.findUnique({ where: { id } }), 'บิล');
      need(sale.status === 'paid', sale.status === 'voided' ? 'บิลนี้ยกเลิกแล้ว ออกใบกำกับภาษีไม่ได้' : 'ออกได้เฉพาะบิลที่ชำระแล้ว');
      need(sale.vatMode !== 'none', 'บิลนี้ขายแบบไม่มี VAT — ออกใบกำกับภาษีไม่ได้');
      const branch = found(await tx.branch.findUnique({ where: { id: sale.branchId } }), 'สาขา');
      need(branch.taxId && branch.legalName, 'ยังไม่ได้ตั้งชื่อนิติบุคคล/เลขประจำตัวผู้เสียภาษีของสาขา (ตั้งค่า > หัวใบเสร็จ / สาขา)');
      const exists = await tx.taxInvoice.findFirst({ where: { saleId: id, status: 'issued' } });
      need(!exists, `บิลนี้ออกใบกำกับภาษีเต็มรูปไปแล้ว (${exists?.docNo}) — ยกเลิกใบเดิมก่อนออกใหม่`);
      const { seriesId, docNo } = await nextDocNo(tx, sale.branchId, sale.terminalId, 'TAX_INVOICE_FULL', now);
      const row = await tx.taxInvoice.create({ data: { saleId: id, branchId: sale.branchId, docNo, seriesId, customerId: isUuid(b.customerId) ? b.customerId : sale.customerId, ...c.data!, issuedBy: a.username, issuedAt: now } });
      await audit(tx, a.username, 'TAX_INVOICE', docNo, 'ออกใบกำกับภาษีเต็มรูป', { sale: sale.docNo, buyer: c.data!.buyerName, buyerTaxId: c.data!.buyerTaxId, total: Number(sale.total) }, ['TERMINAL', sale.terminalId]);
      return row;
    });
    return this.get(ti.id);
  }

  @Post('tax-invoices/:id/void')
  @Can('sale.void')
  async void(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    const reason = str(b?.reason, 'เหตุผล', 300);
    await this.prisma.$transaction(async (tx) => {
      const ti = found(await tx.taxInvoice.findUnique({ where: { id }, include: { sale: { select: { docNo: true, terminalId: true } } } }), 'ใบกำกับภาษี');
      need(ti.status === 'issued', 'ใบนี้ยกเลิกไปแล้ว');
      await tx.taxInvoice.update({ where: { id }, data: { status: 'voided', voidedAt: new Date(), voidedBy: a.username, voidReason: reason } });
      await audit(tx, a.username, 'TAX_INVOICE', ti.docNo, 'ยกเลิกใบกำกับภาษีเต็มรูป', { sale: ti.sale.docNo, reason }, ['TERMINAL', ti.sale.terminalId]);
    });
    return this.get(id);
  }

  @Get('tax-invoices')
  @Can('pos.sell')
  list(@Query() q: any) {
    const where: any = {};
    if (q.status) where.status = q.status;
    if (q.from || q.to) where.issuedAt = { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lt: new Date(q.to) } : {}) };
    if (q.q) where.OR = [{ docNo: { contains: String(q.q), mode: 'insensitive' } }, { buyerName: { contains: String(q.q), mode: 'insensitive' } }, { buyerTaxId: String(q.q).replace(/\D/g, '') || undefined }, { sale: { docNo: String(q.q) } }];
    return this.prisma.taxInvoice.findMany({ where, include: { sale: { select: { docNo: true, total: true, vatAmount: true, paidAt: true, status: true } } }, orderBy: { issuedAt: 'desc' }, take: Math.min(Number(q.take) || 100, 500) });
  }

  // ข้อมูลพิมพ์ (A4): ใบกำกับ + บิลเดิม (รายการ/ยอด/VAT/การชำระ) + หัวสาขา
  @Get('tax-invoices/:id')
  @Can('pos.sell')
  async get(@Param('id') id: string) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    const ti = found(await this.prisma.taxInvoice.findUnique({ where: { id }, include: { sale: { include: { lines: { orderBy: { idx: 'asc' } }, payments: true } } } }), 'ใบกำกับภาษี');
    const branch = await this.prisma.branch.findUnique({ where: { id: ti.branchId } });
    return { ...ti, branch };
  }
}
