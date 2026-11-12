import { BadRequestException, Controller, Get, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from 'src/auth/auth.guard';
import { SalesMonthlyService } from './SalesMonthly.service';

// ยอดขายรายเดือนต่อสินค้า (หน่วยย่อย + บาท) — ให้ service จัดซื้อใช้คิดจุดสั่งซื้อ (spec po-receiving 3.1, 7.2)
// อ่านอย่างเดียว
@Controller('report/sales-monthly')
@UseGuards(AuthGuard)
export class SalesMonthlyController {
  constructor(private readonly service: SalesMonthlyService) {}

  // from = YYYY-MM (เดือนแรกที่ต้องการ), to = YYYY-MM (ไม่ใส่ = เดือนก่อนเดือนปัจจุบัน)
  @Get()
  find(@Query('from') from?: string, @Query('to') to?: string) {
    const ok = (v?: string) => !v || /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
    if (!ok(from) || !ok(to)) throw new BadRequestException('from/to ต้องเป็น YYYY-MM');
    return this.service.find(from, to);
  }
}
