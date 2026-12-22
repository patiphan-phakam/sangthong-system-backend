// เรื่องที่รอทำ ให้ service notify ดึงไปทำกระดิ่งแจ้งเตือนกลาง (รูปแบบเดียวกับ service อื่น)
import { Controller, Get, UseGuards } from '@nestjs/common';
import { InternalKeyGuard, Public } from './common/auth';
import { PrismaService } from './common/prisma.service';
import { diligenceDueCount } from './payroll.controller';

@Controller()
export class AlertsInternalController {
  constructor(private prisma: PrismaService) {}

  @Public()
  @UseGuards(InternalKeyGuard)
  @Get('internal/alerts')
  async alerts() {
    const [dev, cor, lv, bank, adv, dil, rnd] = await Promise.all([
      this.prisma.device.aggregate({ where: { status: 'pending' }, _count: { _all: true }, _max: { requestedAt: true } }),
      this.prisma.timeCorrection.aggregate({ where: { status: 'pending' }, _count: { _all: true }, _max: { createdAt: true } }),
      this.prisma.leaveRequest.aggregate({ where: { status: 'pending' }, _count: { _all: true }, _max: { createdAt: true } }),
      this.prisma.payBankChange.aggregate({ where: { status: 'pending' }, _count: { _all: true }, _max: { createdAt: true } }),
      this.prisma.payAdvance.aggregate({ where: { status: 'pending' }, _count: { _all: true }, _max: { createdAt: true } }),
      diligenceDueCount(this.prisma),
      this.prisma.payRound.aggregate({ where: { status: 'draft', calculatedAt: { not: null } }, _count: { _all: true }, _max: { calculatedAt: true } }),
    ]);
    return [
      ...(dev._count._all ? [{ key: 'device-pending', kind: 'hr_device', level: 'due', rev: dev._max.requestedAt?.toISOString() || '', title: `มือถือลงเวลารออนุมัติ ${dev._count._all} เครื่อง`, detail: 'HR → ตั้งค่า → มือถือ', link: '/page/hr/requests', permission: 'hr.device.approve' }] : []),
      ...(cor._count._all ? [{ key: 'correction-pending', kind: 'hr_correction', level: 'due', rev: cor._max.createdAt?.toISOString() || '', title: `คำขอแก้เวลารออนุมัติ ${cor._count._all} รายการ`, detail: 'HR → คำขอแก้เวลา', link: '/page/hr/requests', permission: 'hr.correction.approve' }] : []),
      ...(bank._count._all ? [{ key: 'pay-bank-pending', kind: 'hr_pay', level: 'due', rev: bank._max.createdAt?.toISOString() || '', title: `เปลี่ยนบัญชีรับเงินรออนุมัติ ${bank._count._all} รายการ`, detail: 'HR → ข้อมูลเงินเดือน', link: '/page/hr/pay-profiles', permission: 'hr.pay.approve' }] : []),
      ...(adv._count._all ? [{ key: 'pay-advance-pending', kind: 'hr_pay', level: 'due', rev: adv._max.createdAt?.toISOString() || '', title: `คำขอเบิกล่วงหน้า/กู้รออนุมัติ ${adv._count._all} รายการ`, detail: 'HR → เบิก/กู้', link: '/page/hr/advances', permission: 'hr.pay.approve' }] : []),
      ...(dil ? [{ key: 'pay-diligence-due', kind: 'hr_pay', level: 'due', rev: `${new Date().toISOString().slice(0, 10)}:${dil}`, title: `ครบ 3 เดือน รออนุมัติเบี้ยขยันครั้งแรก ${dil} คน`, detail: 'HR → ข้อมูลเงินเดือน', link: '/page/hr/pay-profiles', permission: 'hr.pay.approve' }] : []),
      ...(rnd._count._all ? [{ key: 'pay-round-draft', kind: 'hr_pay', level: 'due', rev: rnd._max.calculatedAt?.toISOString() || '', title: `รอบเงินเดือนคำนวณแล้ว รออนุมัติ ${rnd._count._all} รอบ`, detail: 'HR → เงินเดือน', link: '/page/hr/payroll', permission: 'hr.pay.approve' }] : []),
      ...(lv._count._all ? [{ key: 'leave-pending', kind: 'hr_leave', level: 'due', rev: lv._max.createdAt?.toISOString() || '', title: `ใบลารออนุมัติ ${lv._count._all} ใบ`, detail: 'HR → อนุมัติ', link: '/page/hr/requests', permission: 'hr.leave.approve' }] : []),
    ];
  }
}
