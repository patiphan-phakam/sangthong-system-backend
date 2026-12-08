// ลิงก์ให้ผู้แทนเช็คสถานะสต๊อกและอัตราขายต่อเดือนของสินค้าตัวเอง (อายุสั้น — ชั่วโมง)
// ผู้แทนเห็นเฉพาะ: สถานะสต๊อก (พอ/ใกล้หมด/หมด) + ยอดขายเฉลี่ย/เดือน + ยอด 6 เดือน — ไม่เห็นจำนวนสต๊อกจริง ต้นทุน ราคา หรือข้อมูลบริษัทอื่น
import { Controller, Get, Param } from '@nestjs/common';
import { Public } from './common/auth';
import { n } from './common/http';
import { PrismaService } from './common/prisma.service';
import { findRepLink } from './common/rep-link';
import { ServiceConfig } from './config';
import { proposalsFor } from './proposals.controller';
import { lastMonths, reorderCalc } from './reorder-calc';
import { fetchStock } from './stock-client';

const OPEN = ['approved', 'sent', 'replied', 'agreed', 'partially_received'];

export type StockStatus = 'ok' | 'low' | 'out' | 'no_sales' | 'unknown';

export function stockStatus(i: { stockKnown: boolean; sellable: number; avgMonthly: number; atRop: boolean }): StockStatus {
  if (!i.stockKnown) return 'unknown';
  if (i.sellable <= 0) return 'out';
  if (i.avgMonthly <= 0) return 'no_sales';
  return i.atRop ? 'low' : 'ok';
}

@Controller()
export class RepStockController {
  constructor(private prisma: PrismaService, private config: ServiceConfig) {}

  @Public()
  @Get('public/rep-stock/:token')
  async view(@Param('token') token: string) {
    const link = await findRepLink(this.prisma, token, ['stock']);
    const settings = await this.prisma.productPurchaseSetting.findMany({ where: { departmentId: link.rep.departmentId } });
    const proIds = settings.map((s) => s.proId);
    const six = lastMonths(6);
    const [sales, openLines] = await Promise.all([
      this.prisma.salesMonthly.findMany({ where: { proId: { in: proIds }, month: { in: lastMonths(24) } } }),
      this.prisma.poLine.findMany({ where: { proId: { in: proIds }, closed: false, po: { status: { in: OPEN as any } } }, select: { proId: true, qtyBase: true, freeBase: true, receivedBase: true } }),
    ]);
    let stock: Record<string, { sellable: number; total: number }> = {};
    let stockKnown = true;
    try {
      stock = await fetchStock(this.config, proIds);
    } catch {
      stockKnown = false;
    }
    const rows = settings.map((s) => {
      const monthly: Record<string, number> = {};
      for (const r of sales.filter((x) => x.proId === s.proId)) monthly[r.month] = n(r.qtyBase);
      const calc = reorderCalc({
        monthly,
        sellable: stock[s.proId]?.sellable ?? 0,
        onOrder: 0,
        purchaseUnitNum: s.purchaseUnitNum || 1,
        ropFactor: s.ropFactor === null || s.ropFactor === undefined ? null : n(s.ropFactor),
        coverMonths: null,
        approvedPoAt: null,
      });
      const unit = Math.max(1, s.purchaseUnitNum || 1);
      const onOrder = openLines.filter((l) => l.proId === s.proId).reduce((t, l) => t + Math.max(0, n(l.qtyBase) + n(l.freeBase) - n(l.receivedBase)), 0);
      return {
        proId: s.proId,
        status: stockStatus({ stockKnown, sellable: calc.sellable, avgMonthly: calc.avgMonthly, atRop: calc.atRop }),
        unitName: s.purchaseUnitName,
        avgMonthlyUnits: Math.round((calc.avgMonthly / unit) * 100) / 100,
        avgMonthlyBase: calc.avgMonthly,
        months: six.map((m) => ({ month: m, units: Math.round(((monthly[m] || 0) / unit) * 100) / 100 })),
        trend: calc.trend,
        hasOpenPo: onOrder > 0,
      };
    });
    const order: Record<string, number> = { out: 0, low: 1, unknown: 2, ok: 3, no_sales: 4 };
    rows.sort((a, b) => order[a.status] - order[b.status]);
    return {
      shop: 'คลังยาแสงทองเภสัช',
      rep: { name: link.rep.name },
      department: link.rep.department.name,
      supplier: { code: link.rep.department.supplier.code, name: link.rep.department.supplier.name },
      expiresAt: link.expiresAt,
      now: new Date(),
      rows,
      proposals: await proposalsFor(this.prisma, link.repId),
    };
  }
}
