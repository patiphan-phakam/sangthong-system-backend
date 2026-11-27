import { BadRequestException, Controller, Get, Inject, Query, UseGuards } from '@nestjs/common';
import { InternalKeyGuard } from '../common/internal-key.guard';
import { BRIDGE_STORE, BridgeStore, normBill } from '../queues/bridge-store';

// service คืนสินค้าอ่านล็อตที่ขายของบิล (ข้อมูลจากช่อง F) — header x-internal-key, nginx ปิด /internal/ จากภายนอก
@Controller('internal/sold-lots')
@UseGuards(InternalKeyGuard)
export class InternalSoldLotsController {
  constructor(@Inject(BRIDGE_STORE) private readonly store: BridgeStore) {}

  @Get()
  find(@Query('bill') billNo?: string) {
    const bill = normBill(billNo ?? null);
    if (!bill) throw new BadRequestException('bill required');
    return this.store.soldLots(bill);
  }
}
