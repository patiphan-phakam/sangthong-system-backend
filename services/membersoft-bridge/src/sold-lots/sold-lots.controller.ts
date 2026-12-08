import {
  BadRequestException,
  Controller,
  Get,
  Header,
  Inject,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { BridgeKeyGuard } from '../common/bridge-key.guard';
import { pipeDocument } from '../common/pipe-format';
import { queryOf } from '../common/query';
import { BRIDGE_STORE, BridgeStore, normBill } from '../queues/bridge-store';

// ช่อง F ของ brief: MemberSoft ส่งล็อต/วันหมดอายุของสินค้าที่ขาย ทีละบรรทัดบิล
//
// GET /api/bridge/sold-lots?key=…&bi=EX690000126&ln=1&pi=พ016&un=กล่อง&qty=2&lot=L2851&exp=2028-10-01
//   OK|END|1                (ส่งซ้ำ บิล/ลำดับ/ล็อตเดิม = แทนค่าเดิม)
// GET /api/bridge/sold-lots?key=…&bi=EX690000126      ← ดูที่บันทึกไว้ (ใช้ตรวจ)
//   S|บิล|ลำดับ|รหัสสินค้า|หน่วย|จำนวน|ล็อต|วันหมดอายุ
//   END|<จำนวนแถว>
// บรรทัดเดียวหลายล็อต = ส่งหลายครั้งด้วย lot ต่างกัน · ข้อมูลย้อนหลัง 24 เดือนส่งเป็นไฟล์ครั้งเดียว (ดู import-sold-lots)
@Controller('sold-lots')
@UseGuards(BridgeKeyGuard)
export class SoldLotsController {
  constructor(@Inject(BRIDGE_STORE) private readonly store: BridgeStore) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async handle(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const q = queryOf(req);
    const bill = normBill(q.get('bi'));
    if (!bill) throw new BadRequestException('bi required');
    res.type('text/plain; charset=utf-8');

    // ไม่มี pi/lot = ขอดูของบิลนี้
    if (!q.get('pi') && !q.get('lot') && !q.get('ln')) {
      const rows = await this.store.soldLots(bill);
      return pipeDocument(
        rows.map((l) => ['S', l.billNo, l.lineNo, l.proId, l.unit, l.qty, l.lot, l.exp ?? '']),
      );
    }

    const ln = Number(q.get('ln'));
    if (!Number.isInteger(ln) || ln < 1) throw new BadRequestException('ln must be a positive integer');
    const pi = q.get('pi');
    if (!pi) throw new BadRequestException('pi required');
    const lot = q.get('lot');
    if (!lot) throw new BadRequestException('lot required');
    const qty = q.get('qty') || '0';
    if (!/^\d+(\.\d+)?$/.test(qty)) throw new BadRequestException('qty must be a number');
    const exp = q.get('exp');
    if (exp && !/^\d{4}-\d{2}-\d{2}$/.test(exp)) throw new BadRequestException('exp must be YYYY-MM-DD');

    await this.store.upsertSoldLot({ billNo: bill, lineNo: ln, lot, proId: pi, unit: q.get('un'), qty, exp: exp || null });
    return pipeDocument([['OK']]);
  }
}
