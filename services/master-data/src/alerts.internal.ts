// เรื่องที่รอทำ ให้ service notify ดึงไปทำกระดิ่งแจ้งเตือนกลาง — รูปแบบดู purchasing/src/alerts.internal.ts
// แจ้งเตือนราคามีได้หลายร้อย จึงรวมเป็นเรื่องเดียวต่อชนิด (rev = รายการล่าสุด → มีใหม่ก็เด้งเป็นยังไม่อ่าน)
import { Controller, Get, UseGuards } from '@nestjs/common';
import { InternalKeyGuard, Public } from './common/auth';
import { PrismaService } from './common/prisma.service';

const PRICE_KIND: Record<string, string> = { below_cost: 'ราคาขายต่ำกว่าทุน', special_above_level: 'ราคาพิเศษแพงกว่าราคาปกติ' };

@Controller()
export class AlertsInternalController {
  constructor(private prisma: PrismaService) {}

  @Public()
  @UseGuards(InternalKeyGuard)
  @Get('internal/alerts')
  async alerts() {
    const [pos, groups, banks, reqs] = await Promise.all([
      // ขายต่ำกว่าทุนที่หน้าร้าน (ระบบขายบันทึก refType POS) แยกเป็นเรื่องของตัวเอง
      this.prisma.priceAlert.aggregate({ where: { ackAt: null, refType: 'POS' }, _count: { _all: true }, _max: { createdAt: true } }),
      this.prisma.priceAlert.groupBy({ by: ['kind'], where: { ackAt: null, NOT: { refType: 'POS' } }, _count: { _all: true }, _max: { createdAt: true } }),
      this.prisma.supplierBankAccount.findMany({ where: { status: 'pending', active: true }, include: { supplier: { select: { displayName: true } } }, take: 100 }),
      this.prisma.customerRequest.groupBy({ by: ['kind'], where: { status: 'pending' }, _count: { _all: true }, _max: { createdAt: true } }),
    ]);
    const REQ: Record<string, string> = { signup: 'ลูกค้าสมัครใหม่รออนุมัติ', update: 'ลูกค้าขอแก้ข้อมูลรอยืนยัน' };
    return [
      ...(pos._count._all ? [{ key: 'pos-below-cost', kind: 'pos_below_cost', level: 'due', rev: pos._max.createdAt?.toISOString() || '', title: `ขายต่ำกว่าทุนหน้าร้าน ${pos._count._all} รายการ`, detail: 'ยังไม่รับทราบ', link: '/page/master/price-alerts', permission: 'price_alert.ack' }] : []),
      ...groups.map((g) => ({
        key: `price-alert:${g.kind}`, kind: 'price', level: 'soon', rev: g._max.createdAt?.toISOString() || '',
        title: `แจ้งเตือนราคา: ${PRICE_KIND[g.kind] || g.kind} ${g._count._all} รายการ`, detail: 'ยังไม่รับทราบ',
        link: '/page/master/price-alerts', permission: 'price_alert.ack',
      })),
      ...reqs.map((g) => ({
        key: `customer-request:${g.kind}`, kind: 'customer_request', level: 'due', rev: g._max.createdAt?.toISOString() || '',
        title: `${REQ[g.kind] || g.kind} ${g._count._all} ราย`, detail: 'ข้อมูลหลัก → ลูกค้า → รออนุมัติ', link: '/page/master/customer-requests', permission: 'customer.approve',
      })),
      ...banks.map((b) => ({
        key: `bank:${b.id}`, kind: 'supplier_bank', level: 'due', title: 'บัญชีธนาคารผู้ขายรออนุมัติ',
        detail: `${b.supplier?.displayName || ''} · ${b.bankCode} ${b.accountNo}`, link: `/page/master/suppliers/${b.supplierId}`, permission: 'supplier_bank.approve',
      })),
    ];
  }
}
