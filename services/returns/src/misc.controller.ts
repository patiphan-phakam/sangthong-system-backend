// ค่าตั้ง, dashboard (§24), ค้นหา (§26) ของระบบคืนสินค้า
import { Body, Controller, Get, Put, Query } from '@nestjs/common';
import { Actor, Can, CurrentActor } from './common/auth';
import { audit } from './common/audit';
import { need, num } from './common/http';
import { PrismaService } from './common/prisma.service';
import { DEFAULT_SETTINGS, srOverdue } from './rules';
import { loadSettings } from './support';

@Controller()
export class MiscController {
  constructor(private prisma: PrismaService) {}

  @Get('settings')
  settings() {
    return loadSettings(this.prisma);
  }

  @Can('settings.manage')
  @Put('settings')
  async putSettings(@Body() b: any, @CurrentActor() a: Actor) {
    const keys = Object.keys(DEFAULT_SETTINGS).filter((k) => b[k] !== undefined);
    need(keys.length, 'ไม่มีค่าที่แก้');
    await this.prisma.$transaction(async (tx) => {
      for (const k of keys) {
        const v = num(b[k], k, { min: 0 });
        await tx.appSetting.upsert({ where: { key: k }, create: { key: k, value: v, updatedBy: a.username }, update: { value: v, updatedBy: a.username } });
      }
      await audit(tx, a.username, 'SETTING', 'returns', 'แก้ค่าตั้งระบบคืนสินค้า', Object.fromEntries(keys.map((k) => [k, b[k]])));
    });
    return loadSettings(this.prisma);
  }

  @Get('dashboard')
  async dashboard() {
    const s = await loadSettings(this.prisma);
    const today = new Date(new Date().toDateString());
    const [byStatus, todayCount, closed, total, srs, policies, cnc, deliveries, staleArrived] = await Promise.all([
      this.prisma.customerReturnLine.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.customerReturn.count({ where: { receivedAt: { gte: today } } }),
      this.prisma.customerReturn.count({ where: { closedAt: { not: null } } }),
      this.prisma.customerReturn.count(),
      this.prisma.supplierReturn.findMany({ where: { status: { in: ['sent', 'ack', 'partial', 'decided'] } }, include: { lines: true } }),
      this.prisma.supplierReturnPolicy.findMany({ where: { validTo: null } }),
      this.prisma.customerCredit.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.fulfillment.count({ where: { status: 'pending' } }),
      this.prisma.customerReturnLine.count({ where: { status: 'arrived', rt: { arrivedAt: { lt: new Date(Date.now() - s.stale_inspect_days * 864e5) } } } }),
    ]);
    const st = (k: string) => byStatus.find((x) => x.status === k)?._count._all || 0;
    const overdue = srs.filter((r) => srOverdue(r.sentAt, policies.find((p) => p.supplierId === r.supplierId)?.slaDays ?? 14, r.status === 'decided'));
    const waitGoods = srs.filter((r) => r.lines.some((l) => ['same', 'other'].includes(l.compType || '') && Number(l.compReceivedBase) < Number(l.approvedBase))).length;
    return {
      today: todayCount,
      needItems: st('need_items'),
      toInspect: st('received') + st('arrived'),
      staleInspect: staleArrived,
      pendingApproval: st('pending_restock') + st('pending_writeoff'),
      waitSupplier: st('wait_supplier'),
      atSupplier: srs.filter((r) => ['sent', 'ack'].includes(r.status)).length,
      waitCustomerChoice: st('wait_customer_choice'),
      cnPendingCheck: cnc.find((x) => x.status === 'pending_check')?._count._all || 0,
      cnPendingApproval: cnc.find((x) => x.status === 'pending_approval')?._count._all || 0,
      waitGoods,
      deliveries,
      overdue: overdue.map((r) => ({ id: r.id, no: r.no, supplierName: r.supplierName, sentAt: r.sentAt })),
      closed,
      total,
    };
  }

  // ค้น: RT, SR, เลขรับเรื่อง, เลข CN, ลูกค้า, สินค้า/รหัส, ล็อต, บิล
  @Get('search')
  async search(@Query('q') q = '') {
    const t = String(q).trim().slice(0, 100);
    if (t.length < 2) return { rts: [], srs: [], credits: [] };
    const like = { contains: t, mode: 'insensitive' as const };
    const [rts, srs, credits] = await Promise.all([
      this.prisma.customerReturn.findMany({
        where: { OR: [{ no: like }, { cusName: like }, { cusId: like }, { lines: { some: { OR: [{ proId: like }, { lotNo: like }, { billId: like }] } } }] },
        orderBy: { receivedAt: 'desc' },
        take: 50,
        include: { lines: true },
      }),
      this.prisma.supplierReturn.findMany({ where: { OR: [{ no: like }, { ackNo: like }, { supplierName: like }, { lines: { some: { cnNo: like } } }] }, orderBy: { createdAt: 'desc' }, take: 30 }),
      this.prisma.customerCredit.findMany({ where: { OR: [{ no: like }, { draftNo: like }, { cusName: like }] }, orderBy: { createdAt: 'desc' }, take: 30 }),
    ]);
    return { rts, srs, credits };
  }
}
