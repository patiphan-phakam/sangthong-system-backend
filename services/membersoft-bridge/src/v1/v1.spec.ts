import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { createApp } from '../bootstrap';
import { MemoryBridgeStore } from '../queues/memory-bridge-store';
import { MemoryReceiptStore } from '../receipts/memory-receipt-store';

const KEY = 'test-key-0123456789-abcdefghijklmnop';
const IKEY = 'internal-key-0123456789-abcdefghijkl';

describe('REST API v1', () => {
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

  const http = () => request(app.getHttpServer());
  const auth = (r: request.Test) => r.set('Authorization', `Bearer ${KEY}`);
  const post = (path: string, body: object) => auth(http().post(`/api/bridge/v1/${path}`)).send(body);
  const get = (path: string) => auth(http().get(`/api/bridge/v1/${path}`));
  const lot = { billNo: 'ex 690000126', lineNo: 1, productId: 'พ016', unit: 'กล่อง', qty: 2, lot: 'L2851', expDate: '2028-10-01' };

  it('key ต้องอยู่ใน header; ไม่รับใน URL; error เป็น JSON', async () => {
    const r = await http().get(`/api/bridge/v1/ping?key=${KEY}`).expect(401);
    expect(r.body.error.code).toBe('unauthorized');
    await http().get('/api/bridge/v1/ping').set('X-API-Key', KEY).expect(200);
    await get('ping?text=' + encodeURIComponent('แก้วน้ำ')).expect(200).expect((x) => expect(x.body.echo).toBe('แก้วน้ำ'));
  });

  it('sold-lots: ส่งเป็นชุด ส่งซ้ำแทนค่าเดิม อ่านกลับได้ และช่องภายในเห็นข้อมูลเดียวกัน', async () => {
    await post('sold-lots', { items: [lot, { ...lot, lot: 'L9999', qty: 1 }] }).expect(200, { accepted: 2 });
    await post('sold-lots', { items: [{ ...lot, qty: 5 }] }).expect(200);
    const r = await get('sold-lots?billNo=EX690000126').expect(200);
    expect(r.body.count).toBe(2);
    expect(r.body.data.find((x: any) => x.lot === 'L2851').qty).toBe(5);
    const i = await http().get('/api/bridge/internal/sold-lots?bill=EX690000126').set('x-internal-key', IKEY).expect(200);
    expect(i.body).toHaveLength(2);
  });

  it('ผิดรายการเดียว = ไม่บันทึกทั้งชุด พร้อมบอกตำแหน่ง', async () => {
    const r = await post('sold-lots', { items: [lot, { ...lot, lineNo: 0, expDate: '2571-02-30', prodcut: 'x' }] }).expect(422);
    expect(r.body.error.details.map((d: any) => `${d.index}:${d.field}`).sort()).toEqual(['1:expDate', '1:lineNo', '1:prodcut']);
    expect(store.lots).toHaveLength(0);
    await post('sold-lots', { items: [lot, lot] }).expect(422);
    await post('sold-lots', { items: [] }).expect(400);
    await post('sold-lots', { items: Array.from({ length: 1001 }, () => lot) }).expect(413);
  });

  it('JSON เสีย → 400 เป็น JSON', async () => {
    const r = await auth(http().post('/api/bridge/v1/sold-lots')).set('Content-Type', 'application/json').send('{"items":[').expect(400);
    expect(r.body.error.code).toBe('bad_request');
  });

  it('ข้อมูลตั้งต้น: upsert ตาม key + อ่านกลับ; ชุดไม่รู้จัก 404', async () => {
    const s = { code: 'V0012', name: 'บริษัท ก', creditDays: 30, payMode: 'monthly', vat: true };
    await post('imports/suppliers', { items: [s] }).expect(200);
    await post('imports/suppliers', { items: [{ ...s, name: 'บริษัท ก (ใหม่)' }] }).expect(200);
    const r = await get('imports/suppliers').expect(200);
    expect(r.body.total).toBe(1);
    expect(r.body.data[0].data.name).toBe('บริษัท ก (ใหม่)');
    await post('imports/deals', { items: [{ productId: 'P1', name: 'ดีล', minQty: 10, unit: 'โหล', freeItems: [{ productId: 'P1', qty: 1, unit: 'โหล' }], discountPercents: [5, 2] }] }).expect(200);
    await post('imports/deals', { items: [{ productId: 'P1', name: 'ดีล', minQty: 10, unit: 'โหล', freeItems: [{ qty: 1, unit: 'a:b' }] }] }).expect(422);
    await post('imports/nothing', { items: [s] }).expect(404);
    await post('imports/__proto__', { items: [s] }).expect(404);
  });

  it('คิว: ดึง แล้วยืนยัน ยืนยันซ้ำได้', async () => {
    await receipts.enqueue({
      id: 'grn_1', grnNo: 'GRN-1', poNo: null, receivedAt: new Date('2026-10-06T03:15:00Z'), supplierCode: 'V1', invoiceNo: 'IV1', vat: true,
      lines: [{ lineNo: 1, proId: 'พ016', unit: 'กล่อง', qty: '10', unitPrice: '420', discount: '0', lot: 'A', exp: '2028-03-31' }],
    });
    const r = await get('receipts').expect(200);
    expect(r.body.count).toBe(1);
    expect(r.body.data[0].lines[0]).toMatchObject({ productId: 'พ016', qty: '10', expDate: '2028-03-31' });
    await post('receipts/grn_1/ack', {}).expect(422);
    await post('receipts/grn_1/ack', { docNo: 'RR1' }).expect(200, { id: 'grn_1', docNo: 'RR1', alreadyAcknowledged: false });
    await post('receipts/grn_1/ack', { docNo: 'RR2' }).expect(200, { id: 'grn_1', docNo: 'RR1', alreadyAcknowledged: true });
    await post('receipts/nope/ack', { docNo: 'RR1' }).expect(404);
    await get('receipts').expect((x) => expect(x.body.count).toBe(0));
    await get('customer-credits').expect(200);
    await get('stock-movements').expect(200);
    await get('unknown').expect(404);
  });

  it('ช่องเดิม (?key=) ยังใช้ได้', async () => {
    await http().get(`/api/bridge/receipts?key=${KEY}`).expect(200);
  });
});
