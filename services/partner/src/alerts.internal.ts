// เรื่องที่รอทำ ให้ service notify ดึงไปทำกระดิ่งแจ้งเตือนกลาง (รูปแบบเดียวกับ service อื่น) — ตั้ง partner ใน PEER_URLS ของ notify
import { Controller, Get, UseGuards } from '@nestjs/common';
import { InternalKeyGuard, Public } from './common/auth';
import { PrismaService } from './common/prisma.service';
import { thaiDate, thaiTime } from './appt-rules';

const LINK = '/page/partner/appointments';

@Controller()
export class AlertsInternalController {
  constructor(private prisma: PrismaService) {}

  @Public()
  @UseGuards(InternalKeyGuard)
  @Get('internal/alerts')
  async alerts() {
    const today = thaiDate(new Date());
    const from = thaiTime(today, '00:00'), to = new Date(from.getTime() + 864e5);
    const [notices, todays] = await Promise.all([
      this.prisma.appointment.findMany({ where: { staffNotice: { not: null } }, select: { hostId: true, staffNotice: true, updatedAt: true, host: { select: { displayName: true } } } }),
      this.prisma.appointment.findMany({ where: { status: 'approved', startAt: { gte: from, lt: to } }, select: { hostId: true, startAt: true, host: { select: { displayName: true } } }, orderBy: { startAt: 'asc' } }),
    ]);
    const by = <T extends { hostId: string }>(rows: T[]) => rows.reduce((m, r) => m.set(r.hostId, [...(m.get(r.hostId) || []), r]), new Map<string, T[]>());
    const out: any[] = [];
    for (const [hostId, rows] of by(notices)) {
      const booked = rows.filter((r) => r.staffNotice === 'booked').length, cancelled = rows.length - booked;
      out.push({
        key: `appt-notice-${hostId}`, kind: 'partner_appt', level: 'due', rev: rows.reduce((m, r) => (r.updatedAt > m ? r.updatedAt : m), new Date(0)).toISOString(),
        title: `นัดผู้แทน (${rows[0].host.displayName}): ${[booked ? `นัดใหม่ ${booked}` : '', cancelled ? `ผู้แทนยกเลิก ${cancelled}` : ''].filter(Boolean).join(' · ')}`,
        detail: 'ระบบผู้แทน → ตารางนัด · กดรับทราบเพื่อปิดเรื่องนี้', link: LINK, permission: 'partner.appointment.view',
      });
    }
    for (const [hostId, rows] of by(todays)) {
      out.push({
        key: `appt-today-${hostId}-${today}`, kind: 'partner_appt_today', level: 'soon', rev: String(rows.length),
        title: `วันนี้มีนัดผู้แทน ${rows.length} นัด (${rows[0].host.displayName})`, detail: `นัดแรก ${rows[0].startAt.toLocaleTimeString('th-TH', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit' })} น.`, link: LINK, permission: 'partner.appointment.view',
      });
    }
    // ข้อเสนอสินค้าใหม่รอตรวจ · เอกสารที่ผู้แทนแนบ ยังไม่รับทราบ
    const [proposals, docs] = await Promise.all([
      this.prisma.productProposal.aggregate({ where: { status: 'submitted' }, _count: true, _max: { updatedAt: true } }),
      this.prisma.partnerDocument.aggregate({ where: { staffSeen: false, active: true }, _count: true, _max: { updatedAt: true } }),
    ]);
    if (proposals._count) {
      out.push({
        key: 'partner-product-proposals', kind: 'partner_product', level: 'due', rev: `${proposals._count}:${proposals._max.updatedAt?.toISOString()}`,
        title: `ผู้แทนเสนอสินค้าใหม่ รอตรวจ ${proposals._count} รายการ`, detail: 'ระบบผู้แทน → สินค้าใหม่จากผู้แทน', link: '/page/partner/product-proposals', permission: 'partner.product.review',
      });
    }
    if (docs._count) {
      out.push({
        key: 'partner-documents', kind: 'partner_doc', level: 'due', rev: `${docs._count}:${docs._max.updatedAt?.toISOString()}`,
        title: `ผู้แทนแนบเอกสาร/สัญญา ${docs._count} รายการ`, detail: 'ระบบผู้แทน → เอกสาร/สัญญา · กดรับทราบเพื่อปิดเรื่องนี้', link: '/page/partner/documents', permission: 'partner.view',
      });
    }
    return out;
  }
}
