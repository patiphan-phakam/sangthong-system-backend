// เรื่องที่ต้องดู ให้ service notify ดึงไปทำกระดิ่งแจ้งเตือนกลาง — รูปแบบดู purchasing/src/alerts.internal.ts
// ใช้ชุดเดียวกับ GET /alerts (ข้าม level info) · rev = ระดับ → ใกล้ถึง → ถึง → เลย ก็เด้งเป็นยังไม่อ่านอีกครั้ง
import { Controller, Get, UseGuards } from '@nestjs/common';
import { InternalKeyGuard, Public } from './common/auth';
import { FleetService } from './fleet.service';

@Controller()
export class AlertsInternalController {
  constructor(private fleet: FleetService) {}

  @Public()
  @UseGuards(InternalKeyGuard)
  @Get('internal/alerts')
  async alerts() {
    const list: any[] = await this.fleet.alerts();
    return list
      .filter((a) => a.level !== 'info' && a.level !== 'ok')
      .map((a) => ({
        key: `${a.kind}:${a.vehicleId || ''}:${a.ref || a.title}`,
        kind: a.kind, level: a.level, rev: a.level,
        title: a.vehicleName ? `${a.vehicleName}: ${a.title}` : a.title,
        detail: a.detail,
        link: a.kind === 'repair' ? '/page/fleet/repairs' : a.kind === 'license' ? '/page/fleet/drivers' : a.vehicleId ? `/page/fleet/vehicles/${a.vehicleId}` : '/page/fleet/overview',
        permission: a.kind === 'repair' ? 'repair.approve' : 'fleet.view',
      }));
  }
}
