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
import { RECEIPT_STORE, ReceiptData, ReceiptStore } from './receipt-store';

// ช่อง A ของ brief: ใบรับสินค้าที่ MemberSoft ดึงไปลงยอดซื้อ + สต๊อกเข้า
//
// GET /api/bridge/receipts?key=…&limit=50
//   H|id|เลขใบรับ|เลข PO|วันเวลารับ|รหัสผู้ขาย|เลข Invoice|VAT/NOVAT|จำนวนบรรทัด
//   L|id|ลำดับ|รหัสสินค้า|หน่วย|จำนวน|ราคาต่อหน่วย|ส่วนลด|ล็อต|วันหมดอายุ
//   END|<จำนวนใบรับ>
// GET /api/bridge/receipts/ack?key=…&id=grn_000123&doc=RR6900123
//   OK|grn_000123|RR6900123            ยืนยันครั้งแรก
//   OK|grn_000123|RR6900123|ALREADY    เคยยืนยันแล้ว (เลขเอกสารที่บันทึกครั้งแรก)
@Controller('receipts')
@UseGuards(BridgeKeyGuard)
export class ReceiptsController {
  private readonly logger = new Logger('Receipts');

  constructor(@Inject(RECEIPT_STORE) private readonly store: ReceiptStore) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async list(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const q = queryOf(req);
    const limit = parseLimit(q.get('limit'));
    const receipts = await this.store.listPending(limit);

    if (q.get('fmt') === 'json') {
      res.type('application/json; charset=utf-8');
      return { count: receipts.length, receipts };
    }
    res.type('text/plain; charset=utf-8');
    return pipeDocument(receipts.flatMap(toRows), receipts.length);
  }

  @Get('ack')
  @Header('Cache-Control', 'no-store')
  async ack(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const q = queryOf(req);
    const id = q.get('id');
    const doc = q.get('doc');
    if (!id) throw new BadRequestException('id required');
    if (!doc) throw new BadRequestException('doc required');

    const result = await this.store.ack(id, doc);
    if (result.status === 'not-found') {
      throw new NotFoundException('receipt not found');
    }
    if (result.status === 'already' && result.docNo !== doc) {
      this.logger.warn(
        `${id} ยืนยันซ้ำด้วยเลขเอกสารต่างกัน: เดิม ${result.docNo} ใหม่ ${doc}`,
      );
    }
    res.type('text/plain; charset=utf-8');
    const row = ['OK', id, result.docNo];
    if (result.status === 'already') row.push('ALREADY');
    return pipeDocument([row]);
  }
}

function toRows(r: ReceiptData): unknown[][] {
  return [
    [
      'H',
      r.id,
      r.grnNo,
      r.poNo ?? '',
      bangkokDateTime(r.receivedAt),
      r.supplierCode,
      r.invoiceNo ?? '',
      r.vat ? 'VAT' : 'NOVAT',
      r.lines.length,
    ],
    ...r.lines.map((l) => [
      'L',
      r.id,
      l.lineNo,
      l.proId,
      l.unit,
      l.qty,
      l.unitPrice,
      l.discount,
      l.lot ?? '',
      l.exp ?? '',
    ]),
  ];
}
