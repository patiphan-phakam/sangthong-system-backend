// เรื่องที่รอคนในร้านทำ ให้ service notify ดึงไปทำกระดิ่งแจ้งเตือนกลาง (ดึงทุก 1 นาที, header x-internal-key)
// รูปแบบเดียวกันทุก service: { key, kind, level, title, detail, link, permission, rev? }
//   key = ไม่ซ้ำและคงที่ต่อเรื่อง · หายจากรายการ = เรื่องจบ · rev เปลี่ยน = แจ้งใหม่ (กลับเป็นยังไม่อ่าน)
//   permission = สิทธิ์ใน service นี้ที่ต้องมีจึงเห็น · link = หน้าเว็บที่กดไป
//   query จาก notify (ตั้งได้ในหน้าตั้งค่าแจ้งเตือน): poLateDays = เลยวันนัดส่งกี่วันจึงเตือน PO ค้างส่ง
import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { Catalog } from './catalog';
import { InternalKeyGuard, Public } from './common/auth';
import { PrismaService } from './common/prisma.service';
import { ServiceConfig } from './config';
import { ReorderController, SalesSync } from './reorder.controller';

const DAY = 864e5;
const REORDER_TTL = 10 * 60_000; // คำนวณจุดสั่งหนัก (ทุกสินค้า + ถามสต๊อก) → คิดใหม่ทุก 10 นาที
const LATE_STATUSES = ['sent', 'replied', 'agreed', 'partially_received'];

@Controller()
export class AlertsInternalController {
  private reorder: ReorderController;
  private reorderCache?: { at: number; count: number };

  constructor(private prisma: PrismaService, config: ServiceConfig, sync: SalesSync, catalog: Catalog) {
    this.reorder = new ReorderController(prisma, config, sync, catalog);
  }

  // สินค้าที่ถึงจุดสั่งและยังไม่ได้สั่ง (alert = reorder) — ผิดพลาด = ไม่เตือนรอบนี้
  private async reorderCount(): Promise<number | null> {
    if (this.reorderCache && Date.now() - this.reorderCache.at < REORDER_TTL) return this.reorderCache.count;
    try {
      const r: any = await this.reorder.list(undefined, undefined, undefined, '1');
      const count = (r.rows || []).filter((x: any) => (x.alert ?? (x.atRop ? 'reorder' : 'none')) === 'reorder').length;
      this.reorderCache = { at: Date.now(), count };
      return count;
    } catch {
      return this.reorderCache?.count ?? null;
    }
  }

  @Public()
  @UseGuards(InternalKeyGuard)
  @Get('internal/alerts')
  async alerts(@Query('poLateDays') lateQ?: string) {
    const lateDays = Math.min(60, Math.max(0, Number(lateQ ?? 1) || 0));
    const today = new Date(new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10) + 'T00:00:00Z');
    const [pos, reqs, subs, promos, replied, lateLines, reviews, reorderN] = await Promise.all([
      this.prisma.purchaseOrder.findMany({ where: { status: 'pending_approval' }, include: { supplier: { select: { name: true } } }, take: 200 }),
      this.prisma.receiptApprovalRequest.findMany({ where: { status: 'pending' }, take: 200 }),
      this.prisma.dealSubmission.findMany({ where: { status: 'pending' }, take: 200 }),
      this.prisma.promotion.findMany({ where: { status: 'pending' }, take: 200 }),
      this.prisma.purchaseOrder.findMany({ where: { status: 'replied' }, include: { supplier: { select: { name: true } }, rounds: { orderBy: { no: 'desc' }, take: 1, select: { no: true, at: true } } }, take: 200 }),
      this.prisma.poLine.findMany({
        where: { closed: false, eta: { lt: new Date(today.getTime() - (lateDays - 1) * DAY) }, po: { status: { in: LATE_STATUSES as any } } },
        select: { poId: true, eta: true, qtyBase: true, freeBase: true, receivedBase: true }, take: 3000,
      }),
      this.prisma.goodsReceipt.findMany({ where: { reviewStatus: { in: ['wait_check', 'wait_approve'] } }, include: { po: { select: { no: true } } }, take: 300 }),
      this.reorderCount(),
    ]);
    // PO ค้างส่ง = มีบรรทัดที่ยังรับไม่ครบ และวันนัดส่งเลยมาแล้ว ≥ lateDays วัน
    const late = new Map<string, Date>();
    for (const l of lateLines) {
      if (Number(l.receivedBase) >= Number(l.qtyBase) + Number(l.freeBase)) continue;
      const cur = late.get(l.poId);
      if (!cur || l.eta! < cur) late.set(l.poId, l.eta!);
    }
    const latePos = late.size ? await this.prisma.purchaseOrder.findMany({ where: { id: { in: Array.from(late.keys()) } }, select: { id: true, no: true, supplier: { select: { name: true } } } }) : [];
    const poNo = new Map((await this.prisma.purchaseOrder.findMany({ where: { id: { in: reqs.map((r) => r.poId) } }, select: { id: true, no: true } })).map((p) => [p.id, p.no]));
    const repName = new Map((await this.prisma.salesRep.findMany({ where: { id: { in: subs.map((x) => x.repId) } }, select: { id: true, name: true } })).map((r) => [r.id, r.name]));
    return [
      ...pos.map((p) => ({ key: `po:${p.id}`, kind: 'po', level: 'due', title: `${p.no} รออนุมัติ`, detail: p.supplier?.name || '', link: `/page/purchasing/pos/${p.id}`, permission: 'po.approve' })),
      ...reqs.map((r) => ({ key: `receipt:${r.id}`, kind: 'receipt', level: 'due', title: `รับสินค้ารออนุมัติก่อนเข้าสต๊อก${poNo.get(r.poId) ? ` (${poNo.get(r.poId)})` : ''}`, detail: `ขอโดย ${r.requestedBy}`, link: '/page/purchasing/approvals', permission: 'receipt.over_approve' })),
      ...subs.map((s) => ({ key: `deal-sub:${s.id}`, kind: 'deal', level: 'due', title: 'ผู้แทนส่งดีลรอตรวจ', detail: `${repName.get(s.repId) || ''} · ${s.proId}`, link: '/page/purchasing/deals', permission: 'deal.submission' })),
      ...promos.map((p) => ({ key: `promo:${p.id}`, kind: 'promo', level: 'due', title: `โปร ${p.no} รออนุมัติ`, detail: p.name, link: '/page/purchasing/promotions', permission: 'promo.approve' })),
      // rev = รอบล่าสุด → ผู้แทนตอบรอบใหม่ก็เด้งใหม่
      ...replied.map((p) => ({ key: `po-replied:${p.id}`, kind: 'po_replied', level: 'due', rev: String(p.rounds[0]?.no ?? ''), title: `ผู้แทนตอบกลับ ${p.no}`, detail: p.supplier?.name || '', link: `/page/purchasing/pos/${p.id}`, permission: 'po.agree' })),
      ...latePos.map((p) => {
        const days = Math.round((today.getTime() - late.get(p.id)!.getTime()) / DAY);
        return { key: `po-late:${p.id}`, kind: 'po_late', level: 'overdue', title: `${p.no} ค้างส่ง เลยวันนัด ${days} วัน`, detail: p.supplier?.name || '', link: `/page/purchasing/pos/${p.id}`, permission: 'po.send' };
      }),
      ...reviews.map((g) => {
        const approve = g.reviewStatus === 'wait_approve';
        return { key: `receipt-review:${g.id}`, kind: 'receipt_review', level: 'due', rev: g.reviewStatus || '', title: `ใบรับ ${g.no} ${approve ? 'รออนุมัติราคา' : 'รอตรวจ'}`, detail: `${g.po?.no || ''} · รับโดย ${g.receivedBy}`, link: '/page/purchasing/receipts', permission: approve ? 'receipt.price_decide' : 'receipt.check' };
      }),
      ...(reorderN ? [{ key: 'reorder', kind: 'reorder', level: 'soon', rev: String(reorderN), title: `สต๊อกต่ำกว่าจุดสั่ง ${reorderN} รายการ`, detail: 'ถึงจุดสั่งและยังไม่ได้สั่ง', link: '/page/purchasing/reorder', permission: 'reorder.create_po' }] : []),
    ];
  }
}
