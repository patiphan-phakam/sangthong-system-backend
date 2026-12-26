// ใบกำกับภาษีเต็มรูป (ม.86/4) — ออกจากบิลขายหน้าร้านที่ชำระแล้วตามที่ลูกค้าขอ (ตอนชำระหรือย้อนหลัง) — 1 ใบรวมได้หลายบิล (tax_invoice_sale)
// ยอด/รายการ/VAT มาจากบิลเดิม (ใบอย่างย่อ) · ผู้ซื้อเก็บเป็น snapshot · แก้ไม่ได้ ยกเลิกแล้วออกใหม่ (เลขใหม่)
import { attachPaymentNet } from './payment-fix';
import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { Actor, Can, CurrentActor } from './common/auth';
import { audit } from './common/audit';
import { need, str } from './common/http';
import { PrismaService } from './common/prisma.service';
import { checkBuyer, r2 } from './rules';

const MAX_BILLS = 100;
import { found, isUuid, MasterClient, nextDocNo } from './support';

@Controller()
export class TaxInvoiceController {
  constructor(private prisma: PrismaService, private master: MasterClient) {}

  @Post('sales/:id/tax-invoice')
  @Can('pos.sell')
  issueOne(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    return this.issue([id], b, a);
  }

  // ใบเดียวรวมหลายบิล (ลูกค้าขอรวม เช่น ซื้อหลายครั้งในเดือน) — บิลชำระแล้ว มี VAT สาขาเดียวกัน ยังไม่มีใบเต็มรูปใช้อยู่
  @Post('tax-invoices')
  @Can('pos.sell')
  issueMany(@Body() b: any, @CurrentActor() a: Actor) {
    const ids: string[] = Array.from(new Set<string>((Array.isArray(b?.saleIds) ? b.saleIds : []).map(String)));
    need(ids.length >= 1, 'ต้องเลือกบิลอย่างน้อย 1 บิล (saleIds)');
    need(ids.length <= MAX_BILLS, `รวมได้ไม่เกิน ${MAX_BILLS} บิลต่อใบ`);
    need(ids.every(isUuid), 'saleIds ไม่ถูกต้อง');
    return this.issue(ids, b, a);
  }

  private async issue(ids: string[], b: any, a: Actor) {
    const c = checkBuyer(b);
    need(!c.error, c.error!);
    const now = new Date();
    const ti = await this.prisma.$transaction(async (tx) => {
      // ล็อกบิลตามลำดับ id กันออกซ้อน/ยกเลิกบิลพร้อมกัน
      await tx.$queryRawUnsafe('SELECT 1 FROM "sale" WHERE "id" = ANY($1::uuid[]) ORDER BY "id" FOR UPDATE', ids);
      const sales = await tx.sale.findMany({ where: { id: { in: ids } }, orderBy: [{ paidAt: 'asc' }, { docNo: 'asc' }] });
      need(sales.length === ids.length, 'ไม่พบบิลบางใบ');
      for (const s of sales) {
        need(s.status === 'paid', s.status === 'voided' ? `บิล ${s.docNo} ยกเลิกแล้ว ออกใบกำกับภาษีไม่ได้` : 'ออกได้เฉพาะบิลที่ชำระแล้ว');
        need(s.vatMode !== 'none', `บิล ${s.docNo} ขายแบบไม่มี VAT — ออกใบกำกับภาษีไม่ได้`);
        need((s as any).docKind !== 'delivery', `${s.docNo} เป็นใบส่งสินค้า — ใบที่มี VAT เป็นใบกำกับภาษีอยู่แล้ว ออกซ้ำไม่ได้`);
      }
      need(new Set(sales.map((s) => s.branchId)).size === 1, 'รวมได้เฉพาะบิลสาขาเดียวกัน');
      const first = sales[0];
      const branch = found(await tx.branch.findUnique({ where: { id: first.branchId } }), 'สาขา');
      need(branch.taxId && branch.legalName, 'ยังไม่ได้ตั้งชื่อนิติบุคคล/เลขประจำตัวผู้เสียภาษีของสาขา (ตั้งค่า > หัวใบเสร็จ / สาขา)');
      const taken = await tx.taxInvoiceSale.findMany({ where: { saleId: { in: ids }, taxInvoice: { status: 'issued' } }, include: { taxInvoice: { select: { docNo: true } }, sale: { select: { docNo: true } } } });
      need(!taken.length, taken.length === 1 && ids.length === 1
        ? `บิลนี้ออกใบกำกับภาษีเต็มรูปไปแล้ว (${taken[0].taxInvoice.docNo}) — ยกเลิกใบเดิมก่อนออกใหม่`
        : `บิลที่มีใบกำกับเต็มรูปอยู่แล้ว: ${taken.map((x) => `${x.sale.docNo} (${x.taxInvoice.docNo})`).join(', ')}`);
      const custs = new Set(sales.map((s) => s.customerId));
      const customerId = isUuid(b.customerId) ? b.customerId : custs.size === 1 ? first.customerId : null;
      const { seriesId, docNo } = await nextDocNo(tx, first.branchId, first.terminalId, 'TAX_INVOICE_FULL', now);
      const row = await tx.taxInvoice.create({
        data: { saleId: first.id, branchId: first.branchId, docNo, seriesId, customerId, ...c.data!, issuedBy: a.username, issuedAt: now, sales: { create: sales.map((s, idx) => ({ saleId: s.id, idx })) } },
      });
      const total = r2(sales.reduce((x, s) => x + Number(s.total), 0));
      await audit(tx, a.username, 'TAX_INVOICE', docNo, 'ออกใบกำกับภาษีเต็มรูป', { sale: first.docNo, ...(sales.length > 1 ? { sales: sales.map((s) => s.docNo) } : {}), buyer: c.data!.buyerName, buyerTaxId: c.data!.buyerTaxId, total }, ['TERMINAL', first.terminalId]);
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
  async list(@Query() q: any) {
    const where: any = {};
    if (q.status) where.status = q.status;
    if (q.from || q.to) where.issuedAt = { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lt: new Date(q.to) } : {}) };
    if (q.q) where.OR = [{ docNo: { contains: String(q.q), mode: 'insensitive' } }, { buyerName: { contains: String(q.q), mode: 'insensitive' } }, { buyerTaxId: String(q.q).replace(/\D/g, '') || undefined }, { sales: { some: { sale: { docNo: { equals: String(q.q), mode: 'insensitive' } } } } }];
    const rows = await this.prisma.taxInvoice.findMany({ where, include: { sales: { orderBy: { idx: 'asc' }, include: { sale: { select: { docNo: true, total: true, vatAmount: true, paidAt: true, status: true } } } } }, orderBy: { issuedAt: 'desc' }, take: Math.min(Number(q.take) || 100, 500) });
    // sale = บิลแรก (เข้ากันกับของเดิม), bills = ทุกบิล, total/vatAmount = รวมทุกบิล
    return rows.map(({ sales, ...t }: any) => {
      const bills = sales.map((x: any) => x.sale);
      return { ...t, sale: bills[0], bills, total: r2(bills.reduce((s: number, x: any) => s + Number(x.total), 0)), vatAmount: r2(bills.reduce((s: number, x: any) => s + Number(x.vatAmount), 0)) };
    });
  }

  // ข้อมูลพิมพ์ (A4): ใบกำกับ + บิลเดิม (รายการ/ยอด/VAT/การชำระ) + หัวสาขา
  @Get('tax-invoices/:id')
  @Can('pos.sell')
  async get(@Param('id') id: string) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    const ti: any = found(await this.prisma.taxInvoice.findUnique({ where: { id }, include: { sales: { orderBy: { idx: 'asc' }, include: { sale: { include: { lines: { orderBy: { idx: 'asc' } }, payments: true } } } } } }), 'ใบกำกับภาษี');
    const branch = await this.prisma.branch.findUnique({ where: { id: ti.branchId } });
    const { sales, ...t } = ti;
    const bills = await attachPaymentNet(this.prisma, await Promise.all(sales.map(async (x: any) => ({ ...x.sale, lines: await this.master.attachShelf(x.sale.lines) }))));
    const sum = (k: string) => r2(bills.reduce((s: number, x: any) => s + Number(x[k] || 0), 0));
    // totals = รวมทุกบิล (ใบ 1 บิล = ยอดบิลนั้น) · sale = บิลแรก (เข้ากันกับของเดิม)
    const totals = { itemsTotal: sum('itemsTotal'), discount: r2(sum('billDiscount') + sum('pointsDiscount') + sum('promoDiscount')), beforeVat: sum('beforeVat'), vatAmount: sum('vatAmount'), exemptAmount: sum('exemptAmount'), total: sum('total'), rounding: sum('rounding') };
    return { ...t, sale: bills[0], bills, totals, branch };
  }
}
