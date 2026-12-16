// เรื่องที่รอทำ ให้ service notify ดึงไปทำกระดิ่งแจ้งเตือนกลาง — รูปแบบดู purchasing/src/alerts.internal.ts
// ยาใกล้หมดอายุ: รวมเป็น 2 เรื่อง (หมดอายุแล้วยังอยู่ในสถานะขายได้ / จะหมดใน expiryDays วัน — ตั้งในหน้าตั้งค่าแจ้งเตือน ค่าเริ่ม 90)
import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { InternalKeyGuard, Public } from './common/auth';
import { PrismaService } from './common/prisma.service';

@Controller()
export class AlertsInternalController {
  constructor(private prisma: PrismaService) {}

  @Public()
  @UseGuards(InternalKeyGuard)
  @Get('internal/alerts')
  async alerts(@Query('expiryDays') daysQ?: string) {
    const days = Math.min(730, Math.max(7, Number(daysQ) || 90));
    const rows = await this.prisma.$queryRaw<{ expired: boolean; lots: number; products: number }[]>`
      SELECT (l.exp_date < (now() AT TIME ZONE 'Asia/Bangkok')::date) AS expired, count(DISTINCT l.id)::int AS lots, count(DISTINCT l.pro_id)::int AS products
      FROM stock_balance b JOIN lot l ON l.id = b.lot_id
      WHERE b.status = 'sellable' AND b.qty_base > 0 AND l.exp_date IS NOT NULL
        AND l.exp_date <= (now() AT TIME ZONE 'Asia/Bangkok')::date + ${days}::int
      GROUP BY 1`;
    const out: any[] = [];
    for (const r of rows) {
      out.push(
        r.expired
          ? { key: 'expiry:expired', kind: 'expiry', level: 'overdue', rev: String(r.lots), title: `ยาหมดอายุแล้วยังอยู่ในสต๊อกขายได้ ${r.products} รายการ`, detail: `${r.lots} ล็อต — ย้ายออก/ส่งคืน`, link: '/page/inventory/stock', permission: 'alert.expiry' }
          : { key: 'expiry:soon', kind: 'expiry', level: 'soon', rev: String(r.lots), title: `ยาจะหมดอายุใน ${days} วัน ${r.products} รายการ`, detail: `${r.lots} ล็อต`, link: '/page/inventory/stock', permission: 'alert.expiry' },
      );
    }
    return out;
  }
}
