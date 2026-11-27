// REST API v1 สำหรับ MemberSoft (JSON) — คู่มือ: docs/MEMBERSOFT-API-V1.md (repo เอกสาร)
// ช่องเดิมแบบ GET + ข้อความคั่น | ยังใช้ได้ตามเดิม ข้อมูลชุดเดียวกัน
import { Body, Controller, Get, Header, HttpCode, Inject, Logger, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiKeyGuard } from '../common/api-key.guard';
import { BRIDGE_STORE, BridgeStore, CreditData, MovementData, normBill } from '../queues/bridge-store';
import { RECEIPT_STORE, ReceiptData, ReceiptStore } from '../receipts/receipt-store';
import { checkObject, Dataset, FieldError, MASTER_DATASETS, SOLD_LOT } from './datasets';
import { V1Error } from './v1-error';

export const MAX_ITEMS = 1000;

// ตรวจทั้งชุดก่อน: ผิดรายการเดียว = ไม่บันทึกเลย
export function parseItems(body: unknown, ds: Dataset) {
  const items = (body as { items?: unknown })?.items;
  if (!Array.isArray(items) || !items.length) throw new V1Error(400, 'bad_request', 'body must be {"items": [ ... ]} with at least 1 item');
  if (items.length > MAX_ITEMS) throw new V1Error(413, 'payload_too_large', `at most ${MAX_ITEMS} items per request`);
  const errors: FieldError[] = [];
  const seen = new Map<string, number>();
  const out = items.map((raw, i) => {
    const r = checkObject(raw, ds.fields, i);
    errors.push(...r.errors);
    const key = r.errors.length ? '' : ds.key(r.data);
    if (key) {
      const first = seen.get(key);
      if (first !== undefined) errors.push({ index: i, field: '', message: `duplicate of item ${first} in the same request` });
      else seen.set(key, i);
    }
    return { key, data: r.data };
  });
  if (errors.length) throw new V1Error(422, 'validation_failed', `${errors.length} error(s); nothing was saved`, errors.slice(0, 100));
  return out;
}

const intParam = (v: string | undefined, def: number, min: number, max: number, name: string) => {
  if (v === undefined) return def;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new V1Error(400, 'bad_request', `${name} must be an integer ${min}-${max}`);
  return n;
};

const masterOf = (name: string) => {
  if (!Object.prototype.hasOwnProperty.call(MASTER_DATASETS, name)) throw new V1Error(404, 'not_found', `unknown resource "${name}"`);
  return MASTER_DATASETS[name];
};

const QUEUES = ['receipts', 'customer-credits', 'stock-movements'] as const;
type Queue = (typeof QUEUES)[number];
const queueOf = (name: string): Queue => {
  if (!QUEUES.includes(name as Queue)) throw new V1Error(404, 'not_found', `unknown queue "${name}"`);
  return name as Queue;
};

// ชื่อฟิลด์ของ API v1 ใช้ชุดเดียวกันทั้งส่งและรับ (productId, expDate, customerCode)
const toReceipt = (r: ReceiptData) => ({
  id: r.id, grnNo: r.grnNo, poNo: r.poNo, receivedAt: r.receivedAt, supplierCode: r.supplierCode, invoiceNo: r.invoiceNo, vat: r.vat,
  lines: r.lines.map((l) => ({ lineNo: l.lineNo, productId: l.proId, unit: l.unit, qty: l.qty, unitPrice: l.unitPrice, discount: l.discount, lot: l.lot, expDate: l.exp })),
});
const toCredit = (c: CreditData) => ({
  id: c.id, cnNo: c.cnNo, issuedAt: c.issuedAt, customerCode: c.cusCode, billNo: c.billNo, settle: c.settle, reason: c.reason, deductPct: c.deductPct, total: c.total, vatDoc: c.vatDoc,
  lines: c.lines.map((l) => ({ lineNo: l.lineNo, productId: l.proId, unit: l.unit, qty: l.qty, unitPrice: l.unitPrice, amount: l.amount })),
});
const toMovement = (m: MovementData) => ({
  id: m.id, type: m.type, occurredAt: m.occurredAt, productId: m.proId, unit: m.unit, qty: m.qty, lot: m.lot, expDate: m.exp, refNo: m.refNo,
});

@Controller('v1')
@UseGuards(ApiKeyGuard)
export class V1Controller {
  private readonly logger = new Logger('ApiV1');

  constructor(
    @Inject(BRIDGE_STORE) private readonly store: BridgeStore,
    @Inject(RECEIPT_STORE) private readonly receipts: ReceiptStore,
  ) {}

  // ทดสอบการเชื่อมต่อ + key + ภาษาไทย
  @Get('ping')
  @Header('Cache-Control', 'no-store')
  ping(@Query('text') text?: string) {
    return { ok: true, time: new Date().toISOString(), echo: text ?? null };
  }

  // ---------- ล็อตที่ขาย (ใช้จริงทันที) ----------
  @Post('sold-lots')
  @HttpCode(200)
  async pushSoldLots(@Body() body: unknown) {
    const items = parseItems(body, SOLD_LOT);
    await this.store.upsertSoldLots(
      items.map(({ data: d }) => ({
        billNo: normBill(d.billNo), lineNo: d.lineNo, lot: d.lot, proId: d.productId,
        unit: d.unit ?? '', qty: String(d.qty), exp: d.expDate ?? null,
      })),
    );
    this.logger.log(`sold-lots +${items.length}`);
    return { accepted: items.length };
  }

  @Get('sold-lots')
  @Header('Cache-Control', 'no-store')
  async getSoldLots(@Query('billNo') billNo?: string) {
    const bill = normBill(String(billNo ?? ''));
    if (!bill) throw new V1Error(400, 'bad_request', 'billNo is required');
    const rows = await this.store.soldLots(bill);
    return {
      count: rows.length,
      data: rows.map((l) => ({ billNo: l.billNo, lineNo: l.lineNo, productId: l.proId, unit: l.unit, qty: Number(l.qty), lot: l.lot, expDate: l.exp })),
    };
  }

  // ---------- ข้อมูลตั้งต้น ----------
  @Post('imports/:dataset')
  @HttpCode(200)
  async pushMaster(@Param('dataset') dataset: string, @Body() body: unknown) {
    const items = parseItems(body, masterOf(dataset));
    await this.store.upsertInbound(dataset, items);
    this.logger.log(`${dataset} +${items.length}`);
    return { accepted: items.length };
  }

  @Get('imports/:dataset')
  @Header('Cache-Control', 'no-store')
  async listMaster(@Param('dataset') dataset: string, @Query('limit') limit?: string, @Query('offset') offset?: string) {
    masterOf(dataset);
    const take = intParam(limit, 100, 1, MAX_ITEMS, 'limit');
    const skip = intParam(offset, 0, 0, 1e7, 'offset');
    const { total, rows } = await this.store.listInbound(dataset, take, skip);
    return { total, count: rows.length, data: rows };
  }

  // ---------- คิวที่ MemberSoft ดึงแล้วยืนยัน ----------
  @Get(':queue')
  @Header('Cache-Control', 'no-store')
  async pending(@Param('queue') name: string, @Query('limit') limit?: string) {
    const queue = queueOf(name);
    const take = intParam(limit, 50, 1, 200, 'limit');
    const data =
      queue === 'receipts' ? (await this.receipts.listPending(take)).map(toReceipt)
      : queue === 'customer-credits' ? (await this.store.listPendingCredits(take)).map(toCredit)
      : (await this.store.listPendingMovements(take)).map(toMovement);
    // ตัวเลขเป็น string เพื่อไม่ให้ทศนิยมเพี้ยน; เวลาเป็น ISO 8601 UTC
    return { count: data.length, data };
  }

  @Post(':queue/:id/ack')
  @HttpCode(200)
  async ack(@Param('queue') name: string, @Param('id') id: string, @Body() body: { docNo?: unknown }) {
    const queue = queueOf(name);
    const docNo = typeof body?.docNo === 'string' ? body.docNo.trim() : '';
    if (!docNo || docNo.length > 60) throw new V1Error(422, 'validation_failed', 'docNo is required (max 60 characters)');
    const r =
      queue === 'receipts' ? await this.receipts.ack(id, docNo)
      : queue === 'customer-credits' ? await this.store.ackCredit(id, docNo)
      : await this.store.ackMovement(id, docNo);
    if (r.status === 'not-found') throw new V1Error(404, 'not_found', 'document not found');
    if (r.status === 'already' && r.docNo !== docNo) this.logger.warn(`${id} ยืนยันซ้ำด้วยเลขเอกสารต่างกัน: เดิม ${r.docNo} ใหม่ ${docNo}`);
    return { id, docNo: r.docNo, alreadyAcknowledged: r.status === 'already' };
  }
}
