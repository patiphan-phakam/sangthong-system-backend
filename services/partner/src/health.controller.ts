import { Controller, Get } from '@nestjs/common';
import { Actor, CurrentActor, Public } from './common/auth';

@Controller()
export class HealthController {
  @Public()
  @Get('health')
  health() {
    return { ok: true, service: 'partner' };
  }

  // ผู้ใช้ปัจจุบัน (พนักงาน) + บทบาท — หน้าบ้านใช้ซ่อน/แสดงปุ่ม
  @Get('me')
  me(@CurrentActor() a: Actor) {
    return { username: a.username, roles: a.roles, permissions: a.permissions };
  }
}
