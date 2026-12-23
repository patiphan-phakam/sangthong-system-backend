// เรื่องที่รอทำ ให้ service notify ดึงไปทำกระดิ่งแจ้งเตือนกลาง — รูปแบบดู purchasing/src/alerts.internal.ts
// เจ้าหนี้รวมเป็น 2 เรื่อง: เลยกำหนด / ครบกำหนดใน soonDays วัน (ตั้งในหน้าตั้งค่าแจ้งเตือน ค่าเริ่ม 7) (rev = จำนวนใบ → เพิ่ม/ลดก็เด้งใหม่)
import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { InternalKeyGuard, Public } from './common/auth';
import { PrismaService } from './common/prisma.service';

const DAY = 864e5;

@Controller()
export class AlertsInternalController {
  constructor(private prisma: PrismaService) {}

  @Public()
  @UseGuards(InternalKeyGuard)
  @Get('internal/alerts')
  async alerts(@Query('soonDays') soonQ?: string) {
    const soonDays = Math.min(90, Math.max(1, Number(soonQ) || 7));
    const today = new Date(new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10) + 'T00:00:00Z');
    const rows = await this.prisma.payable.findMany({ where: { status: { in: ['open', 'partial'] }, dueDate: { lt: new Date(today.getTime() + (soonDays + 1) * DAY) } }, select: { dueDate: true, total: true } });
    const out: any[] = [];
    const sum = (xs: typeof rows) => xs.reduce((s, x) => s + Number(x.total), 0).toLocaleString('th-TH', { minimumFractionDigits: 2 });
    const over = rows.filter((r) => r.dueDate < today), soon = rows.filter((r) => r.dueDate >= today);
    if (over.length) out.push({ key: 'payables:overdue', kind: 'payable', level: 'overdue', rev: String(over.length), title: `เจ้าหนี้เลยกำหนดจ่าย ${over.length} ใบ`, detail: `ยอดตามใบ ${sum(over)} บาท`, link: '/page/finance/payables', permission: 'payment.create' });
    if (soon.length) out.push({ key: 'payables:soon', kind: 'payable', level: 'soon', rev: String(soon.length), title: `เจ้าหนี้ครบกำหนดใน ${soonDays} วัน ${soon.length} ใบ`, detail: `ยอดตามใบ ${sum(soon)} บาท`, link: '/page/finance/payables', permission: 'payment.create' });
    // ลูกหนี้: รับเงินรอยืนยัน (R16-A3)
    const wait = await this.prisma.arReceipt.aggregate({ where: { status: 'recorded' }, _count: true, _sum: { amount: true } });
    if (wait._count) out.push({ key: 'ar:receipts:pending', kind: 'ar_receipt', level: 'todo', rev: String(wait._count), title: `รับเงินลูกหนี้รอยืนยัน ${wait._count} รายการ`, detail: `ยอด ${Number(wait._sum.amount || 0).toLocaleString('th-TH', { minimumFractionDigits: 2 })} บาท`, link: '/page/ar/receipts', permission: 'ar.receipt.confirm' });
    // คืนเงินลูกค้ารออนุมัติ (พี่แจ็ค — R17-A5)
    const refunds = await this.prisma.arSettlement.aggregate({ where: { kind: 'refund', status: 'requested' }, _count: true, _sum: { amount: true } });
    if (refunds._count) out.push({ key: 'ar:refunds:pending', kind: 'ar_refund', level: 'todo', rev: String(refunds._count), title: `คืนเงินลูกค้ารออนุมัติ ${refunds._count} รายการ`, detail: `ยอด ${Number(refunds._sum.amount || 0).toLocaleString('th-TH', { minimumFractionDigits: 2 })} บาท`, link: '/page/ar/adjustments', permission: 'ar.refund.approve' });
    // ขอเปิดบิลเครดิต (ร้านค้างเกินกำหนด/เกินวงเงิน/ถูกพัก) รออนุมัติ — BR-AR-001
    const cr = await this.prisma.arCreditApproval.aggregate({ where: { status: 'requested' }, _count: true, _sum: { amount: true } });
    if (cr._count) out.push({ key: 'ar:credit:pending', kind: 'ar_credit', level: 'todo', rev: String(cr._count), title: `ขออนุมัติขายเชื่อ ${cr._count} รายการ`, detail: `ยอด ${Number(cr._sum.amount || 0).toLocaleString('th-TH', { minimumFractionDigits: 2 })} บาท`, link: '/page/ar/credit-approvals', permission: 'ar.credit.approve' });
    return out;
  }
}
