import {
  BadRequestException,
  Controller,
  Get,
  Header,
  Inject,
  Logger,
  NotFoundException,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { BridgeKeyGuard } from '../common/bridge-key.guard';
import { bangkokDateTime, pipeDocument } from '../common/pipe-format';
import { parseLimit, queryOf } from '../common/query';
import { BRIDGE_STORE, BridgeStore, MovementData } from './bridge-store';

// ช่อง E ของ brief: ยอดสินค้าที่กลับเข้าสต๊อกขาย (ของคืนสภาพดีที่อนุมัติ · ของชดเชยจากบริษัท)
// ของหมดอายุ/รอส่งบริษัท/ตัดทิ้ง ไม่อยู่ในคิวนี้ เพราะไม่ใช่สต๊อกขาย
//
// GET /api/bridge/stock-movements?key=…&limit=50
//   M|id|RETURN_RESTOCK หรือ SUPPLIER_REPLACEMENT|วันเวลา|รหัสสินค้า|หน่วย|จำนวน|ล็อต|วันหมดอายุ|เลขอ้างอิง (RT/SR)
//   END|<จำนวนแถว>
// GET /api/bridge/stock-movements/ack?key=…&id=…&doc=…   เหมือนช่องอื่น
@Controller('stock-movements')
@UseGuards(BridgeKeyGuard)
export class MovementsController {
  private readonly logger = new Logger('StockMovements');

  constructor(@Inject(BRIDGE_STORE) private readonly store: BridgeStore) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async list(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const q = queryOf(req);
    const rows = await this.store.listPendingMovements(parseLimit(q.get('limit')));
    if (q.get('fmt') === 'json') {
      res.type('application/json; charset=utf-8');
      return { count: rows.length, movements: rows };
    }
    res.type('text/plain; charset=utf-8');
    return pipeDocument(rows.map(toRow));
  }

  @Get('ack')
  @Header('Cache-Control', 'no-store')
  async ack(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const q = queryOf(req);
    const id = q.get('id');
    const doc = q.get('doc');
    if (!id) throw new BadRequestException('id required');
    if (!doc) throw new BadRequestException('doc required');
    const r = await this.store.ackMovement(id, doc);
    if (r.status === 'not-found') throw new NotFoundException('movement not found');
    if (r.status === 'already' && r.docNo !== doc) {
      this.logger.warn(`${id} ยืนยันซ้ำด้วยเลขเอกสารต่างกัน: เดิม ${r.docNo} ใหม่ ${doc}`);
    }
    res.type('text/plain; charset=utf-8');
    const row = ['OK', id, r.docNo];
    if (r.status === 'already') row.push('ALREADY');
    return pipeDocument([row]);
  }
}

function toRow(m: MovementData): unknown[] {
  return ['M', m.id, m.type, bangkokDateTime(m.occurredAt), m.proId, m.unit, m.qty, m.lot ?? '', m.exp ?? '', m.refNo];
}
