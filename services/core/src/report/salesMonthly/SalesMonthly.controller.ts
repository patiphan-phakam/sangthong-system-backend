import { BadRequestException, Controller, Get, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from 'src/auth/auth.guard';
import { CustomerPurchasesService, SalesMonthlyService } from './SalesMonthly.service';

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

// ประวัติซื้อของลูกค้า (อ่านอย่างเดียว) — service คืนสินค้าใช้ตรวจของคืนเทียบที่ซื้อ
@Controller('report/customer-purchases')
@UseGuards(AuthGuard)
export class CustomerPurchasesController {
  constructor(private readonly service: CustomerPurchasesService) {}

  @Get()
  find(@Query('cusId') cusId?: string, @Query('months') months?: string, @Query('proId') proId?: string) {
    if (!cusId) throw new BadRequestException('ต้องระบุ cusId');
    return this.service.find(String(cusId).slice(0, 100), Number(months) || 6, proId ? String(proId).slice(0, 100) : undefined);
  }
}
