import { Controller, Get, Header } from '@nestjs/common';

// ใช้ตรวจว่า service ทำงานอยู่ (nginx / docker healthcheck) — ไม่ต้องใช้ key และไม่บอกข้อมูลภายใน
@Controller('health')
export class HealthController {
  @Get()
  @Header('Content-Type', 'text/plain; charset=utf-8')
  @Header('Cache-Control', 'no-store')
  health() {
    return 'OK\r\n';
  }
}
