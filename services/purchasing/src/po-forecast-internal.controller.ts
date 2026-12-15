// ยอด PO ที่ยังไม่ได้รับของ → finance ใช้คาดการณ์หนี้ที่จะเกิด (วางแผนเงิน/งบ) — 2026-12-15
// นับเฉพาะ PO ที่อนุมัติแล้วและยังไม่ปิด/ยกเลิก, บรรทัดที่ไม่ปิด, จำนวนค้างรับ × ราคาหลังดีล (ก่อนส่วนลดเงินสด/VAT)
import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { InternalKeyGuard, Public } from './common/auth';
import { n } from './common/http';
import { PrismaService } from './common/prisma.service';

const OPEN = ['approved', 'sent', 'replied', 'agreed', 'partially_received'] as const;
const DEFAULT_LEAD_DAYS = 7; // ไม่มีวันที่ผู้แทนแจ้งส่ง → ประมาณ 7 วันหลังส่ง/อนุมัติ PO

@Controller('internal/po-forecast')
export class PoForecastInternalController {
  constructor(private prisma: PrismaService) {}

  // { supplierId? } → [{ poId, poNo, status, supplierId, creditDays, payMode, vat, payCash, cashDiscPct, eta, etaSource, openSubtotal, lines }]
  @Public()
  @UseGuards(InternalKeyGuard)
  @Post()
  @HttpCode(200)
  async list(@Body() b: any) {
    const pos = await this.prisma.purchaseOrder.findMany({
      where: { status: { in: OPEN as any }, isRetro: false, ...(b?.supplierId ? { supplierId: String(b.supplierId) } : {}) },
      include: {
        supplier: { select: { creditDays: true, payMode: true, vat: true } },
        lines: { where: { closed: false }, select: { qtyBase: true, receivedBase: true, netPrice: true } },
        shipments: { select: { etaDate: true } },
      },
      take: 2000,
    });
    return pos
      .map((p) => {
        const openSubtotal = Math.round(p.lines.reduce((t, l) => t + Math.max(n(l.qtyBase) - n(l.receivedBase), 0) * n(l.netPrice), 0) * 100) / 100;
        const etas = p.shipments.map((s) => s.etaDate).filter(Boolean) as Date[];
        const base = p.sentAt || p.approvedAt || p.createdAt;
        const eta = etas.length ? new Date(Math.max(...etas.map((d) => d.getTime()))) : new Date(base.getTime() + DEFAULT_LEAD_DAYS * 864e5);
        return {
          poId: p.id, poNo: p.no, status: p.status, supplierId: p.supplierId,
          creditDays: p.supplier.creditDays, payMode: p.supplier.payMode, vat: p.supplier.vat, payCash: p.payCash, cashDiscPct: p.cashDiscPct === null ? null : n(p.cashDiscPct),
          eta: eta.toISOString().slice(0, 10), etaSource: etas.length ? 'rep' : 'estimate', openSubtotal, lines: p.lines.length,
        };
      })
      .filter((p) => p.openSubtotal > 0);
  }
}
