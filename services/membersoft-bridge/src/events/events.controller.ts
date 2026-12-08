import {
  BadRequestException,
  Body,
  Controller,
  Inject,
  Logger,
  Post,
  UseGuards,
} from '@nestjs/common';
import { InternalKeyGuard } from '../common/internal-key.guard';
import { RECEIPT_STORE, ReceiptStore } from '../receipts/receipt-store';
import {
  BRIDGE_STORE,
  BridgeStore,
  CreditData,
  MovementData,
} from '../queues/bridge-store';

// รับเหตุการณ์จาก outbox ของ service อื่น (POST /api/bridge/internal/events)
//   goods.received       (purchasing) → คิวใบรับสินค้า  (ช่อง A)
//   bridge.credit        (returns)    → คิว CN ลูกค้า    (ช่อง D)
//   bridge.stock_movement(returns)    → คิวยอดคืนสต๊อก   (ช่อง E)
// ส่งซ้ำได้: id ของแต่ละแถวผูกกับเอกสารต้นทาง (ซ้ำ = ข้าม) เหตุการณ์ชนิดอื่นตอบ ignored
@Controller('internal/events')
@UseGuards(InternalKeyGuard)
export class EventsController {
  private readonly log = new Logger('Events');

  constructor(
    @Inject(RECEIPT_STORE) private readonly receipts: ReceiptStore,
    @Inject(BRIDGE_STORE) private readonly store: BridgeStore,
  ) {}

  @Post()
  async receive(@Body() b: any) {
    if (!b || !b.eventId || !b.type || typeof b.payload !== 'object') {
      throw new BadRequestException('event ไม่ครบ');
    }
    const p = b.payload;
    try {
      if (b.type === 'goods.received') await this.receipts.enqueue(receiptFrom(b.eventId, p));
      else if (b.type === 'bridge.credit') {
        const c = creditFrom(p);
        if (!c) return { ok: true, skipped: 'not a credit for MemberSoft' };
        await this.store.enqueueCredit(c);
      } else if (b.type === 'bridge.stock_movement') await this.store.enqueueMovements(movementsFrom(b.eventId, p));
      else return { ok: true, ignored: b.type };
    } catch (e) {
      if (isDuplicate(e)) return { ok: true, duplicate: true };
      throw e;
    }
    this.log.log(`${b.type} ${b.eventId}`);
    return { ok: true };
  }
}

const isDuplicate = (e: any) =>
  e?.code === 'P2002' || /^duplicate /.test(String(e?.message ?? ''));

const need = (cond: unknown, msg: string) => {
  if (!cond) throw new BadRequestException(msg);
};

// รหัสแถวต้องเป็น ASCII ล้วน (MemberSoft เก็บไว้กันลงซ้ำ): ตัวพิมพ์เล็ก ขีด→ขีดล่าง
const slug = (s: string) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
const num = (v: unknown) => String(Number(v));

// goods.received → ใบรับของ MemberSoft: หน่วย/จำนวนตามหน่วยซื้อ, ราคาต่อหน่วยซื้อ = ต้นทุนจริงต่อหน่วย (รวมผลของแถม)
export function receiptFrom(eventId: string, p: any) {
  need(p.grnNo && p.supplierCode && Array.isArray(p.lines) && p.lines.length, 'goods.received ไม่ครบ');
  return {
    id: `grn_${slug(p.grnNo)}`,
    grnNo: String(p.grnNo),
    poNo: p.poNo ? String(p.poNo) : null,
    receivedAt: new Date(p.receivedAt),
    supplierCode: String(p.supplierCode),
    invoiceNo: p.invoiceNo ? String(p.invoiceNo) : null,
    vat: !!p.vat,
    lines: p.lines.map((l: any, i: number) => {
      const unitNum = Number(l.unitNum) || 1;
      return {
        lineNo: i + 1,
        proId: String(l.proId),
        unit: String(l.unitName ?? ''),
        qty: num(Number(l.qtyBase) / unitNum),
        unitPrice: num(Math.round(Number(l.unitCost) * unitNum * 10000) / 10000),
        discount: '0',
        lot: l.lotNo ? String(l.lotNo) : null,
        exp: l.expDate ? String(l.expDate).slice(0, 10) : null,
      };
    }),
  };
}

export function creditFrom(p: any): CreditData | null {
  need(p.cnNo && p.cusCode && Array.isArray(p.lines), 'bridge.credit ไม่ครบ');
  if (!['next_bill', 'collect'].includes(p.settle)) return null; // "ส่งของแทน" ไม่ส่ง CN ให้ MemberSoft
  return {
    id: `cnc_${slug(p.cnNo)}`,
    cnNo: String(p.cnNo),
    issuedAt: new Date(p.issuedAt),
    cusCode: String(p.cusCode),
    billNo: p.billNo ? String(p.billNo) : null,
    settle: p.settle === 'collect' ? 'COLLECT' : 'NEXT_BILL',
    reason: String(p.reason ?? ''),
    deductPct: num(p.deductPct ?? 0),
    total: num(p.total),
    vatDoc: !!p.vatDoc,
    lines: p.lines.map((l: any, i: number) => ({
      lineNo: i + 1,
      proId: String(l.proId),
      unit: String(l.unit ?? ''),
      qty: num(l.qty),
      unitPrice: num(l.unitPrice),
      amount: num(l.amount),
    })),
  };
}

export function movementsFrom(eventId: string, p: any): MovementData[] {
  need(p.ref && p.type && Array.isArray(p.items) && p.items.length, 'bridge.stock_movement ไม่ครบ');
  need(['RETURN_RESTOCK', 'SUPPLIER_REPLACEMENT'].includes(p.type), 'type ไม่ถูกต้อง');
  return p.items.map((x: any, i: number) => ({
    id: `mv_${slug(eventId)}_${i + 1}`,
    type: p.type,
    occurredAt: new Date(p.at),
    proId: String(x.proId),
    unit: String(x.unit ?? ''),
    qty: num(x.qty),
    lot: x.lot ? String(x.lot) : null,
    exp: x.exp ? String(x.exp).slice(0, 10) : null,
    refNo: String(p.ref),
  }));
}
