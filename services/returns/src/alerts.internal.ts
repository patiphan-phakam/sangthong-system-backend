// เรื่องที่รอทำ ให้ service notify ดึงไปทำกระดิ่งแจ้งเตือนกลาง — รูปแบบดู purchasing/src/alerts.internal.ts
// query จาก notify: noCnDays = ส่งคืนบริษัทแล้วกี่วันยังไม่ได้ CN จึงเตือน
import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { InternalKeyGuard, Public } from './common/auth';
import { PrismaService } from './common/prisma.service';

@Controller()
export class AlertsInternalController {
  constructor(private prisma: PrismaService) {}

  @Public()
  @UseGuards(InternalKeyGuard)
  @Get('internal/alerts')
  async alerts(@Query('noCnDays') daysQ?: string) {
    const noCnDays = Math.min(365, Math.max(1, Number(daysQ) || 30));
    const [rows, arrived, srs] = await Promise.all([
      this.prisma.customerCredit.findMany({ where: { status: { in: ['pending_check', 'pending_approval'] } }, take: 300 }),
      // ของคืนจากลูกค้าถึงคลังแล้ว รอตรวจ — รวมต่อใบ RT
      (this.prisma.customerReturnLine as any).groupBy({ by: ['rtId'], where: { status: 'arrived' }, _count: { _all: true } }) as Promise<{ rtId: string; _count: { _all: number } }[]>,
      // ส่งคืนบริษัทแล้ว ยังไม่ได้ผล/CN เกิน noCnDays วัน
      this.prisma.supplierReturn.findMany({ where: { status: { in: ['sent', 'ack', 'partial', 'decided'] }, sentAt: { lt: new Date(Date.now() - noCnDays * 864e5) } }, take: 300 }),
    ]);
    const rts = arrived.length ? await this.prisma.customerReturn.findMany({ where: { id: { in: arrived.map((a) => a.rtId) } }, select: { id: true, no: true, cusName: true } }) : [];
    const lines = new Map(arrived.map((a) => [a.rtId, a._count._all]));
    const extra = [
      ...rts.map((r) => ({ key: `rt-inspect:${r.id}`, kind: 'return_inspect', level: 'due', rev: String(lines.get(r.id)), title: `ของคืน ${r.no} รอตรวจ ${lines.get(r.id)} รายการ`, detail: r.cusName, link: '/page/returns/inspect', permission: 'rt.inspect' })),
      ...srs.map((x) => {
        const days = Math.floor((Date.now() - x.sentAt!.getTime()) / 864e5);
        return { key: `sr-no-cn:${x.id}`, kind: 'supplier_no_cn', level: 'overdue', title: `${x.no} ส่งคืนบริษัท ${days} วัน ยังไม่ได้ CN`, detail: x.supplierName, link: '/page/returns/supplier', permission: 'sr.followup' };
      }),
    ];
    return [...extra, ...rows.map((c) => {
      const approve = c.status === 'pending_approval';
      return {
        key: `cn:${c.id}`, kind: 'credit', level: 'due', rev: c.status,
        title: `CN ${c.draftNo} ${approve ? 'รออนุมัติ' : 'รอตรวจ'}`,
        detail: `${c.cusName} · ${Number(c.amount).toLocaleString('th-TH', { minimumFractionDigits: 2 })} บาท`,
        link: '/page/returns/credits', permission: approve ? 'credit.approve' : 'credit.check',
      };
    })];
  }
}
