// ข้อมูลประกอบการตัดสินใจสั่งซื้อ/อนุมัติ PO (ขอจากพี่แจ็คตอนทดสอบ UAT 2026-11-19):
// ข้อตกลงกับบริษัท, ดีล, โปรโมชั่นที่กำลังจัดอยู่, rebate, เอกสารแนบของ PO — รวมให้หน้าเว็บเรียกครั้งเดียว
// (ยอดขายย้อนหลัง/สต๊อก/สินค้าทุกตัวในแผนก ใช้ GET /reorder?supplierId&departmentId เดิม)
import { Controller, Get, NotFoundException, Param } from '@nestjs/common';
import { n } from './common/http';
import { PrismaService } from './common/prisma.service';
import { attachmentsOf } from './agreements.controller';
import { dealInclude, toDef } from './deals';
import { rebateRows } from './deals.controller';

@Controller('pos')
export class PoContextController {
  constructor(private prisma: PrismaService) {}

  @Get(':id/context')
  async context(@Param('id') id: string) {
    const po = await this.prisma.purchaseOrder.findUnique({ where: { id }, include: { lines: true, supplier: true } });
    if (!po) throw new NotFoundException('ไม่พบ PO');
    const today = new Date(new Date().toISOString().slice(0, 10));
    const deptProIds = (await this.prisma.productPurchaseSetting.findMany({ where: { supplierId: po.supplierId, ...(po.departmentId ? { departmentId: po.departmentId } : {}) }, select: { proId: true } })).map((s) => s.proId);
    const proIds = Array.from(new Set([...po.lines.map((l) => l.proId), ...deptProIds]));

    const [agreements, rebates, deals, promos, poAtt] = await Promise.all([
      this.prisma.supplierAgreement.findMany({
        where: { supplierId: po.supplierId, active: true, ...(po.departmentId ? { OR: [{ departmentId: po.departmentId }, { departmentId: null }] } : {}) },
        orderBy: { createdAt: 'desc' },
      }),
      rebateRows(this.prisma, po.supplierId),
      this.prisma.deal.findMany({ where: { proId: { in: proIds }, active: true }, include: dealInclude, orderBy: [{ proId: 'asc' }, { minQty: 'asc' }], take: 500 }),
      this.prisma.promotion.findMany({ where: { status: 'approved', startDate: { lte: today }, endDate: { gte: today } }, orderBy: { endDate: 'asc' }, take: 5000 }),
      attachmentsOf(this.prisma, 'po', [po.id]),
    ]);
    const agrAtt = await attachmentsOf(this.prisma, 'supplier_agreement', agreements.map((a) => a.id));
    // โปรที่เกี่ยวกับ PO นี้: ขอบเขตเป็นสินค้า (มีสินค้าใน PO/แผนก), ผู้ขาย, หรือแผนกนี้
    const mine = promos.filter((p) => {
      const ids = (Array.isArray(p.scopeIds) ? p.scopeIds : []) as string[];
      if (p.scopeType === 'products') return ids.some((x) => proIds.includes(x));
      if (p.scopeType === 'supplier') return ids.includes(po.supplierId);
      if (p.scopeType === 'department') return !!po.departmentId && ids.includes(po.departmentId);
      return false;
    });
    return {
      supplier: { id: po.supplier.id, code: po.supplier.code, name: po.supplier.name, creditDays: po.supplier.creditDays, payMode: po.supplier.payMode, vat: po.supplier.vat, minExpiryMonths: po.supplier.minExpiryMonths },
      agreements: agreements.map((a) => ({ ...a, attachments: agrAtt[a.id] || [] })),
      rebates: rebates.filter((r: any) => r.toDate >= today),
      deals: deals.map((d) => ({ id: d.id, proId: d.proId, def: toDef(d) })),
      promotions: mine.map((p) => ({ id: p.id, no: p.no, name: p.name, startDate: p.startDate, endDate: p.endDate, scopeType: p.scopeType, minValue: n(p.minValue), countBy: p.countBy, rewardType: p.rewardType, freeItems: p.freeItems, discountAmt: p.discountAmt === null ? null : n(p.discountAmt), repeat: p.repeat, note: p.note })),
      attachments: poAtt[po.id] || [],
      deptProIds,
    };
  }
}
