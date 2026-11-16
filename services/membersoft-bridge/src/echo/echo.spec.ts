import { INestApplication } from '@nestjs/common';
import { AddressInfo, connect } from 'net';
import * as request from 'supertest';
import { createApp } from '../bootstrap';
import { MemoryReceiptStore } from '../receipts/memory-receipt-store';
import { MemoryBridgeStore } from '../queues/memory-bridge-store';

const KEY = 'test-key-0123456789-abcdefghijklmnop';

// ส่ง request ด้วยไบต์ดิบ (ภาษาไทยไม่ encode) — client ของ Node ไม่ยอมส่งแบบนี้ จึงใช้ socket ตรง
function rawGet(app: INestApplication, path: string): Promise<string> {
  const { port } = app.getHttpServer().address() as AddressInfo;
  return new Promise((resolve, reject) => {
    const socket = connect(port, '127.0.0.1', () => {
      socket.write(
        `GET ${path} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n`,
        'utf8',
      );
    });
    socket.setEncoding('utf8');
    let body = '';
    socket.on('data', (c: string) => (body += c));
    socket.on('end', () => resolve(body));
    socket.on('error', reject);
  });
}

describe('GET /api/bridge/echo', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createApp(
      {
        port: 0,
        apiKey: KEY,
        internalKey: 'i'.repeat(40),
        allowedIps: [],
        trustProxy: false,
        databaseUrl: '',
      },
      { receiptStore: new MemoryReceiptStore(), store: new MemoryBridgeStore() },
    );
    await app.listen(0);
  });
  afterAll(() => app.close());

  it('ตอบกลับพารามิเตอร์ภาษาไทยเป็นข้อความคั่น | (UTF-8)', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/bridge/echo')
      .query({ key: KEY, pi: 'ร89', pn: 'แก้วน้ำ', qty: '6', un: 'โหล' });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('text/plain; charset=utf-8');
    expect(res.headers['cache-control']).toBe('no-store');
    const lines = res.text.trim().split('\r\n');
    expect(lines[0]).toBe('OK|echo');
    expect(lines).toContain('ENCODING|percent-utf8');
    expect(lines).toContain('P|pi|ร89');
    expect(lines).toContain('P|pn|แก้วน้ำ');
    expect(lines).toContain('P|un|โหล');
    expect(lines[lines.length - 1]).toBe(`END|${lines.length - 1}`);
    expect(res.text).not.toContain(KEY);
  });

  it('รับภาษาไทยที่ส่งเป็นไบต์ดิบได้', async () => {
    const raw = await rawGet(
      app,
      `/api/bridge/echo?key=${KEY}&pi=ร89&pn=แก้วน้ำ`,
    );
    expect(raw).toContain('200 OK');
    expect(raw).toContain('ENCODING|raw-utf8');
    expect(raw).toContain('P|pi|ร89');
    expect(raw).toContain('P|pn|แก้วน้ำ');
  });

  it('fmt=json ตอบเป็น JSON และซ่อน key ใน url', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/bridge/echo')
      .query({ key: KEY, pi: 'ร89', fmt: 'json' });
    expect(res.status).toBe(200);
    expect(res.body.params).toEqual([{ name: 'pi', value: 'ร89' }]);
    expect(res.body.url).toContain('key=***');
    expect(JSON.stringify(res.body)).not.toContain(KEY);
  });

  it('ไม่มี key หรือ key ผิด → 401 ในรูปแบบ ERR', async () => {
    const none = await request(app.getHttpServer()).get(
      '/api/bridge/echo?pi=1',
    );
    expect(none.status).toBe(401);
    expect(none.text).toBe('ERR|401|key invalid\r\nEND|1\r\n');
    const wrong = await request(app.getHttpServer()).get(
      '/api/bridge/echo?key=wrong&pi=1',
    );
    expect(wrong.status).toBe(401);
  });

  it('health ไม่ต้องใช้ key', async () => {
    const res = await request(app.getHttpServer()).get('/api/bridge/health');
    expect(res.status).toBe(200);
    expect(res.text).toBe('OK\r\n');
  });

  it('ที่อยู่ที่ไม่มี → 404 ในรูปแบบ ERR', async () => {
    const res = await request(app.getHttpServer()).get(
      `/api/bridge/nope?key=${KEY}`,
    );
    expect(res.status).toBe(404);
    expect(res.text.startsWith('ERR|404|')).toBe(true);
    expect(res.text).not.toContain(KEY);
    expect(res.headers['x-powered-by']).toBeUndefined();
  });
});

describe('IP allowlist', () => {
  it('ปฏิเสธ IP ที่ไม่อยู่ในรายการ', async () => {
    const app = await createApp(
      {
        port: 0,
        apiKey: KEY,
        internalKey: 'i'.repeat(40),
        allowedIps: ['10.9.9.9'],
        trustProxy: false,
        databaseUrl: '',
      },
      { receiptStore: new MemoryReceiptStore(), store: new MemoryBridgeStore() },
    );
    await app.init();
    const res = await request(app.getHttpServer()).get(
      `/api/bridge/echo?key=${KEY}`,
    );
    expect(res.status).toBe(403);
    expect(res.text).toBe('ERR|403|ip not allowed\r\nEND|1\r\n');
    await app.close();
  });

  it('รับ IP ที่อยู่ในรายการ', async () => {
    const app = await createApp(
      {
        port: 0,
        apiKey: KEY,
        internalKey: 'i'.repeat(40),
        allowedIps: ['127.0.0.1'],
        trustProxy: false,
        databaseUrl: '',
      },
      { receiptStore: new MemoryReceiptStore(), store: new MemoryBridgeStore() },
    );
    await app.init();
    const res = await request(app.getHttpServer()).get(
      `/api/bridge/echo?key=${KEY}`,
    );
    expect(res.status).toBe(200);
    await app.close();
  });
});
