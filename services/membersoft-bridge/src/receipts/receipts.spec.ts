import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { createApp } from '../bootstrap';
import { MemoryReceiptStore } from './memory-receipt-store';
import { MemoryBridgeStore } from '../queues/memory-bridge-store';
import { ReceiptData } from './receipt-store';

const KEY = 'test-key-0123456789-abcdefghijklmnop';

function receipt(
  id: string,
  overrides: Partial<ReceiptData> = {},
): ReceiptData {
  return {
    id,
    grnNo: `GRN-${id}`,
    poNo: 'PO6900045',
    receivedAt: new Date('2026-10-07T03:15:00Z'), // 10:15 เวลาไทย
    supplierCode: 'ส001',
    invoiceNo: 'INV-889',
    vat: true,
    lines: [
      {
        lineNo: 1,
        proId: 'พ016',
        unit: 'โหล',
        qty: '6.000',
        unitPrice: '125.5000',
        discount: '0.0000',
        lot: 'L2610',
        exp: '2027-03-31',
      },
      {
        lineNo: 2,
        proId: 'ร89',
        unit: 'ชิ้น',
        qty: '12',
        unitPrice: '9.75',
        discount: '1.5',
        lot: null,
        exp: null,
      },
    ],
    ...overrides,
  };
}

describe('/api/bridge/receipts', () => {
  let app: INestApplication;
  let store: MemoryReceiptStore;

  beforeEach(async () => {
    store = new MemoryReceiptStore();
    app = await createApp(
      {
        port: 0,
        apiKey: KEY,
        internalKey: 'i'.repeat(40),
        allowedIps: [],
        trustProxy: false,
        databaseUrl: '',
      },
      { receiptStore: store, store: new MemoryBridgeStore() },
    );
    await app.init();
  });
  afterEach(() => app.close());

  const get = (path: string, query: Record<string, string> = {}) =>
    request(app.getHttpServer())
      .get(`/api/bridge/receipts${path}`)
      .query({ key: KEY, ...query });

  it('ต้องมี key', async () => {
    const res = await request(app.getHttpServer()).get('/api/bridge/receipts');
    expect(res.status).toBe(401);
  });

  it('คิวว่างตอบ END|0', async () => {
    const res = await get('');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('text/plain; charset=utf-8');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.text.trim()).toBe('END|0');
  });

  it('ส่งหัว H และบรรทัด L ตามลำดับ พร้อมเวลาไทย', async () => {
    await store.enqueue(receipt('grn_000001'));
    await store.enqueue(
      receipt('grn_000002', { poNo: null, invoiceNo: null, vat: false }),
    );

    const lines = (await get('')).text.trim().split('\r\n');
    expect(lines[0]).toMatch(
      /^H\|grn_000001\|GRN-grn_000001\|PO6900045\|.*10:15.*\|ส001\|INV-889\|VAT\|2$/,
    );
    expect(lines[1]).toBe(
      'L|grn_000001|1|พ016|โหล|6.000|125.5000|0.0000|L2610|2027-03-31',
    );
    expect(lines[2]).toBe('L|grn_000001|2|ร89|ชิ้น|12|9.75|1.5||');
    expect(lines[3]).toMatch(
      /^H\|grn_000002\|GRN-grn_000002\|\|.*\|ส001\|\|NOVAT\|2$/,
    );
    expect(lines[lines.length - 1]).toBe('END|2');
  });

  it('limit จำกัดจำนวนใบรับ และตรวจค่าที่ผิด', async () => {
    for (const n of [1, 2, 3]) await store.enqueue(receipt(`grn_00000${n}`));
    const lines = (await get('', { limit: '2' })).text.trim().split('\r\n');
    expect(lines.filter((l) => l.startsWith('H|'))).toHaveLength(2);
    expect(lines[lines.length - 1]).toBe('END|2');

    for (const bad of ['0', '201', 'abc', '1.5']) {
      expect((await get('', { limit: bad })).status).toBe(400);
    }
  });

  it('fmt=json ส่งเป็น JSON', async () => {
    await store.enqueue(receipt('grn_000001'));
    const res = await get('', { fmt: 'json' });
    expect(res.headers['content-type']).toBe('application/json; charset=utf-8');
    expect(res.body.count).toBe(1);
    expect(res.body.receipts[0].lines[0].proId).toBe('พ016');
  });

  it('ack ครั้งแรกตอบ OK แล้วใบนั้นหายจากคิว', async () => {
    await store.enqueue(receipt('grn_000001'));
    await store.enqueue(receipt('grn_000002'));

    const res = await get('/ack', { id: 'grn_000001', doc: 'RR6900123' });
    expect(res.status).toBe(200);
    expect(res.text.trim().split('\r\n')[0]).toBe('OK|grn_000001|RR6900123');

    const list = (await get('')).text;
    expect(list).not.toContain('grn_000001');
    expect(list).toContain('H|grn_000002|');
  });

  it('ack ซ้ำตอบเลขเอกสารครั้งแรกพร้อม ALREADY', async () => {
    await store.enqueue(receipt('grn_000001'));
    await get('/ack', { id: 'grn_000001', doc: 'RR6900123' });

    const again = await get('/ack', { id: 'grn_000001', doc: 'RR6900999' });
    expect(again.status).toBe(200);
    expect(again.text.trim().split('\r\n')[0]).toBe(
      'OK|grn_000001|RR6900123|ALREADY',
    );
  });

  it('ack ตัดช่องว่างท้ายที่ FoxPro เติมมา', async () => {
    await store.enqueue(receipt('grn_000001'));
    const res = await get('/ack', { id: 'grn_000001   ', doc: 'RR6900123  ' });
    expect(res.text.trim().split('\r\n')[0]).toBe('OK|grn_000001|RR6900123');
  });

  it('ack ไม่พบตอบ 404 และขาดพารามิเตอร์ตอบ 400', async () => {
    expect((await get('/ack', { id: 'grn_x', doc: 'RR1' })).status).toBe(404);
    expect((await get('/ack', { doc: 'RR1' })).status).toBe(400);
    expect((await get('/ack', { id: 'grn_x' })).status).toBe(400);
  });
});
