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
import { BRIDGE_STORE, BridgeStore, CreditData } from './bridge-store';

// ช่อง D ของ brief: CN ลูกค้าที่ออกแล้ว MemberSoft ดึงไปลดหนี้ (หักบิลถัดไป / หักตอนเก็บเงิน)
//
// GET /api/bridge/customer-credits?key=…&limit=50
//   H|id|เลข CN|วันเวลา|รหัสลูกค้า|บิลเดิม|NEXT_BILL หรือ COLLECT|สาเหตุ|% ที่หัก|ยอดรวม|VAT|จำนวนบรรทัด
//   L|id|ลำดับ|รหัสสินค้า|หน่วย|จำนวน|ราคาต่อหน่วย|ยอด
//   END|<จำนวน CN>
// GET /api/bridge/customer-credits/ack?key=…&id=cnc_cn_2569_00001&doc=<เลขเอกสารใน MemberSoft>
//   OK|id|doc  (ยืนยันซ้ำ: OK|id|<doc ครั้งแรก>|ALREADY)
// CN ที่ลูกค้าเลือก "ส่งของแทน" จะไม่เข้าคิวนี้ (เป็นบิลส่งของตามปกติ)
@Controller('customer-credits')
@UseGuards(BridgeKeyGuard)
export class CreditsController {
  private readonly logger = new Logger('CustomerCredits');

  constructor(@Inject(BRIDGE_STORE) private readonly store: BridgeStore) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async list(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const q = queryOf(req);
    const rows = await this.store.listPendingCredits(parseLimit(q.get('limit')));
    if (q.get('fmt') === 'json') {
      res.type('application/json; charset=utf-8');
      return { count: rows.length, credits: rows };
    }
    res.type('text/plain; charset=utf-8');
    return pipeDocument(rows.flatMap(toRows), rows.length);
  }

  @Get('ack')
  @Header('Cache-Control', 'no-store')
  async ack(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const q = queryOf(req);
    const id = q.get('id');
    const doc = q.get('doc');
    if (!id) throw new BadRequestException('id required');
    if (!doc) throw new BadRequestException('doc required');
    const r = await this.store.ackCredit(id, doc);
    if (r.status === 'not-found') throw new NotFoundException('credit not found');
    if (r.status === 'already' && r.docNo !== doc) {
      this.logger.warn(`${id} ยืนยันซ้ำด้วยเลขเอกสารต่างกัน: เดิม ${r.docNo} ใหม่ ${doc}`);
    }
    res.type('text/plain; charset=utf-8');
    const row = ['OK', id, r.docNo];
    if (r.status === 'already') row.push('ALREADY');
    return pipeDocument([row]);
  }
}

function toRows(c: CreditData): unknown[][] {
  return [
    [
      'H',
      c.id,
      c.cnNo,
      bangkokDateTime(c.issuedAt),
      c.cusCode,
      c.billNo ?? '',
      c.settle,
      c.reason,
      c.deductPct,
      c.total,
      c.vatDoc ? 'VAT' : 'NOVAT',
      c.lines.length,
    ],
    ...c.lines.map((l) => ['L', c.id, l.lineNo, l.proId, l.unit, l.qty, l.unitPrice, l.amount]),
  ];
}
