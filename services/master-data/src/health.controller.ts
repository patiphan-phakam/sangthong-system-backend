import { Controller, Get } from '@nestjs/common';
import { Actor, CurrentActor, Public } from './common/auth';

@Controller()
export class HealthController {
  @Public()
  @Get('health')
  health() {
    return { ok: true, service: 'master-data' };
  }

  // ผู้ใช้ปัจจุบัน + บทบาท — หน้าบ้านใช้ซ่อน/แสดงปุ่มตามสิทธิ์ (ฝั่ง API ยังตรวจสิทธิ์ทุกครั้ง)
  @Get('me')
  me(@CurrentActor() a: Actor) {
    return { username: a.username, roles: a.roles, permissions: a.permissions };
  }
}
