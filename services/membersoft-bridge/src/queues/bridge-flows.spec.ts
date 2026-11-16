import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { createApp } from '../bootstrap';
import { MemoryReceiptStore } from '../receipts/memory-receipt-store';
import { MemoryBridgeStore } from './memory-bridge-store';

const KEY = 'test-key-0123456789-abcdefghijklmnop';
const IKEY = 'internal-key-0123456789-abcdefghijkl';

describe('events → คิว → MemberSoft ดึง/ยืนยัน', () => {
  let app: INestApplication;
  let store: MemoryBridgeStore;
  let receipts: MemoryReceiptStore;

  beforeEach(async () => {
    store = new MemoryBridgeStore();
    receipts = new MemoryReceiptStore();
    app = await createApp(
      { port: 0, apiKey: KEY, internalKey: IKEY, allowedIps: [], trustProxy: false, databaseUrl: '' },
      { receiptStore: receipts, store },
    );
    await app.init();
  });
  afterEach(async () => app.close());

  const post = (body: unknown, key: string | null = IKEY) => {
    const r = request(app.getHttpServer()).post('/api/bridge/internal/events');
    return (key ? r.set('x-internal-key', key) : r).send(body as object);
  };
  const get = (path: string) => request(app.getHttpServer()).get(encodeURI(`/api/bridge/${path}${path.includes('?') ? '&' : '?'}key=${KEY}`));

  const goods = {
    grnNo: 'GRN-2026-000123', poNo: 'PO-2026-000045', supplierCode: 'V0012', invoiceNo: 'IV-88123', vat: true,
    receivedAt: '2026-10-06T03:15:00Z',
    lines: [{ proId: 'พ016', qtyBase: 240, unitName: 'กล่อง', unitNum: 24, unitPrice: 20, unitCost: 17.5, lotNo: 'A2309', expDate: '2028-03-31' }],
  };

  it('ช่องรับเหตุการณ์ต้องมี x-internal-key (และไม่รับ key ของ MemberSoft)', async () => {
    await post({ eventId: 'e1', type: 'goods.received', payload: goods }, null).expect(401);
    await post({ eventId: 'e1', type: 'goods.received', payload: goods }, KEY).expect(401);
    await request(app.getHttpServer()).post(`/api/bridge/internal/events?key=${KEY}`).send({}).expect(401);
  });

  it('goods.received → ใบรับ: หน่วย/จำนวนตามหน่วยซื้อ, ราคา = ต้นทุนต่อหน่วยซื้อ', async () => {
    await post({ eventId: 'e1', type: 'goods.received', payload: goods }).expect(201);
    const res = await get('receipts').expect(200);
    expect(res.text).toContain('H|grn_grn_2026_000123|GRN-2026-000123|PO-2026-000045|2026-10-06 10:15|V0012|IV-88123|VAT|1');
    expect(res.text).toContain('L|grn_grn_2026_000123|1|พ016|กล่อง|10|420|0|A2309|2028-03-31'); // 240/24 กล่อง × (17.5×24)
    expect(res.text).toContain('END|1');
  });

  it('ส่งเหตุการณ์เดิมซ้ำ → ข้าม ไม่เกิดใบรับซ้ำ', async () => {
    await post({ eventId: 'e1', type: 'goods.received', payload: goods }).expect(201);
    const again = await post({ eventId: 'e1', type: 'goods.received', payload: goods }).expect(201);
    expect(again.body.duplicate).toBe(true);
    expect((await get('receipts')).text).toContain('END|1');
  });

  const credit = {
    cnNo: 'CN-2569-00001', issuedAt: '2026-10-06T07:02:00Z', cusCode: 'C10234', billNo: 'EX690000126', settle: 'next_bill',
    reason: 'ชำรุดจากขนส่ง', deductPct: 0, total: 131.04, vatDoc: false,
    lines: [{ proId: 'อ222', unit: 'ซอง', qty: 12, unitPrice: 10.92, amount: 131.04 }],
  };

  it('bridge.credit → customer-credits (H/L) แล้ว ack; ยืนยันซ้ำ = ALREADY', async () => {
    await post({ eventId: 'c1', type: 'bridge.credit', payload: credit }).expect(201);
    const res = await get('customer-credits').expect(200);
    expect(res.text).toContain('H|cnc_cn_2569_00001|CN-2569-00001|2026-10-06 14:02|C10234|EX690000126|NEXT_BILL|ชำรุดจากขนส่ง|0|131.04|NOVAT|1');
    expect(res.text).toContain('L|cnc_cn_2569_00001|1|อ222|ซอง|12|10.92|131.04');
    expect((await get('customer-credits/ack?id=cnc_cn_2569_00001&doc=CN6900001')).text).toContain('OK|cnc_cn_2569_00001|CN6900001');
    expect((await get('customer-credits/ack?id=cnc_cn_2569_00001&doc=XX')).text).toContain('OK|cnc_cn_2569_00001|CN6900001|ALREADY');
    expect((await get('customer-credits')).text).toBe('END|0\r\n');
    await get('customer-credits/ack?id=nope&doc=1').expect(404);
    await get('customer-credits/ack?id=cnc_cn_2569_00001').expect(400);
  });

  it('CN ที่ลูกค้าเลือก "ส่งของแทน" ไม่เข้าคิวของ MemberSoft', async () => {
    const r = await post({ eventId: 'c2', type: 'bridge.credit', payload: { ...credit, settle: 'goods' } }).expect(201);
    expect(r.body.skipped).toBeDefined();
    expect((await get('customer-credits')).text).toBe('END|0\r\n');
  });

  it('collect → COLLECT', async () => {
    await post({ eventId: 'c3', type: 'bridge.credit', payload: { ...credit, settle: 'collect' } }).expect(201);
    expect((await get('customer-credits')).text).toContain('|COLLECT|');
  });

  it('bridge.stock_movement → stock-movements แถวละรายการ + ack', async () => {
    await post({
      eventId: 'm1', type: 'bridge.stock_movement',
      payload: { ref: 'RT-2026-000001', type: 'RETURN_RESTOCK', at: '2026-10-06T09:20:00Z', items: [
        { proId: 'พ016', unit: 'แผง', qty: 1, lot: 'L2851', exp: '2028-10-01' },
        { proId: 'อ222', unit: 'ซอง', qty: 3 },
      ] },
    }).expect(201);
    const res = await get('stock-movements').expect(200);
    expect(res.text).toContain('M|mv_m1_1|RETURN_RESTOCK|2026-10-06 16:20|พ016|แผง|1|L2851|2028-10-01|RT-2026-000001');
    expect(res.text).toContain('M|mv_m1_2|RETURN_RESTOCK|2026-10-06 16:20|อ222|ซอง|3|||RT-2026-000001');
    expect(res.text).toContain('END|2');
    await get('stock-movements/ack?id=mv_m1_1&doc=RR1').expect(200);
    expect((await get('stock-movements')).text).toContain('END|1');
    await post({ eventId: 'm2', type: 'bridge.stock_movement', payload: { ref: 'RT-1', type: 'WHATEVER', at: '2026-10-06T09:20:00Z', items: [{ proId: 'x', qty: 1 }] } }).expect(400);
  });

  it('ชนิดเหตุการณ์ที่ bridge ไม่ใช้ → ignored (ไม่ error ให้ outbox ส่งซ้ำ)', async () => {
    const r = await post({ eventId: 'x', type: 'po.approved', payload: {} }).expect(201);
    expect(r.body.ignored).toBe('po.approved');
  });

  it('sold-lots: บันทึกทีละบรรทัด, ส่งซ้ำ = แทนค่าเดิม, เลขบิลไม่สนช่องว่าง/ตัวพิมพ์', async () => {
    const q = 'sold-lots?bi=EX 690000126&ln=1&pi=พ016&un=กล่อง&qty=2&lot=L2851&exp=2028-10-01';
    expect((await get(q).expect(200)).text).toContain('OK');
    await get('sold-lots?bi=ex690000126&ln=1&pi=พ016&un=กล่อง&qty=5&lot=L2851&exp=2028-10-01').expect(200);
    await get('sold-lots?bi=EX690000126&ln=1&pi=พ016&un=กล่อง&qty=1&lot=L9999').expect(200); // บรรทัดเดียวหลายล็อต
    const res = await get('sold-lots?bi=EX690000126').expect(200);
    expect(res.text).toContain('S|EX690000126|1|พ016|กล่อง|5|L2851|2028-10-01');
    expect(res.text).toContain('S|EX690000126|1|พ016|กล่อง|1|L9999|');
    expect(res.text).toContain('END|2');
  });

  it('sold-lots: ข้อมูลไม่ครบ/ผิดรูปแบบ → 400', async () => {
    await get('sold-lots?ln=1&pi=a&lot=L1').expect(400);
    await get('sold-lots?bi=B1&ln=x&pi=a&lot=L1').expect(400);
    await get('sold-lots?bi=B1&ln=1&lot=L1').expect(400);
    await get('sold-lots?bi=B1&ln=1&pi=a').expect(400);
    await get('sold-lots?bi=B1&ln=1&pi=a&lot=L1&qty=abc').expect(400);
    await get('sold-lots?bi=B1&ln=1&pi=a&lot=L1&exp=31/12/2028').expect(400);
    await request(app.getHttpServer()).get('/api/bridge/sold-lots?bi=B1&ln=1&pi=a&lot=L1').expect(401);
  });
});
