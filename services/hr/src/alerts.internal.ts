// เรื่องที่รอทำ ให้ service notify ดึงไปทำกระดิ่งแจ้งเตือนกลาง (รูปแบบเดียวกับ service อื่น)
import { Controller, Get, UseGuards } from '@nestjs/common';
import { InternalKeyGuard, Public } from './common/auth';
import { PrismaService } from './common/prisma.service';

@Controller()
export class AlertsInternalController {
  constructor(private prisma: PrismaService) {}

  @Public()
  @UseGuards(InternalKeyGuard)
  @Get('internal/alerts')
  async alerts() {
    const [dev, cor, lv] = await Promise.all([
      this.prisma.device.aggregate({ where: { status: 'pending' }, _count: { _all: true }, _max: { requestedAt: true } }),
      this.prisma.timeCorrection.aggregate({ where: { status: 'pending' }, _count: { _all: true }, _max: { createdAt: true } }),
      this.prisma.leaveRequest.aggregate({ where: { status: 'pending' }, _count: { _all: true }, _max: { createdAt: true } }),
    ]);
    return [
      ...(dev._count._all ? [{ key: 'device-pending', kind: 'hr_device', level: 'due', rev: dev._max.requestedAt?.toISOString() || '', title: `มือถือลงเวลารออนุมัติ ${dev._count._all} เครื่อง`, detail: 'HR → ตั้งค่า → มือถือ', link: '/page/hr/requests', permission: 'hr.device.approve' }] : []),
      ...(cor._count._all ? [{ key: 'correction-pending', kind: 'hr_correction', level: 'due', rev: cor._max.createdAt?.toISOString() || '', title: `คำขอแก้เวลารออนุมัติ ${cor._count._all} รายการ`, detail: 'HR → คำขอแก้เวลา', link: '/page/hr/requests', permission: 'hr.correction.approve' }] : []),
      ...(lv._count._all ? [{ key: 'leave-pending', kind: 'hr_leave', level: 'due', rev: lv._max.createdAt?.toISOString() || '', title: `ใบลารออนุมัติ ${lv._count._all} ใบ`, detail: 'HR → อนุมัติ', link: '/page/hr/requests', permission: 'hr.leave.approve' }] : []),
    ];
  }
}
