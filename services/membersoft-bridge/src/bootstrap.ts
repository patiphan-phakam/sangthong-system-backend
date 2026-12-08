import { INestApplication, Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { BridgeStore } from './queues/bridge-store';
import { ReceiptStore } from './receipts/receipt-store';
import { BridgeConfig } from './config';
import { displayUrl } from './common/raw-query';
import { json } from 'express';
import { v1ErrorBody } from './v1/v1-error';

// สร้างแอป (ใช้ทั้งตอนรันจริงและใน test) — path ทั้งหมดอยู่ใต้ /api/bridge
export async function createApp(
  config: BridgeConfig,
  deps: { receiptStore: ReceiptStore; store: BridgeStore },
): Promise<INestApplication> {
  const app = await NestFactory.create<NestExpressApplication>(
    AppModule.register(config, deps),
    { logger: ['error', 'warn', 'log'], bodyParser: false },
  );
  app.disable('x-powered-by'); // ไม่บอกคนนอกว่าใช้ Express
  if (config.trustProxy) app.set('trust proxy', true);
  app.setGlobalPrefix('api/bridge');
  // JSON ≤ 5MB (REST API v1 ส่งได้ครั้งละ 1,000 รายการ) — body ผิดรูปแบบตอบเป็น JSON
  const parse = json({ limit: '5mb' });
  app.use((req, res, next) =>
    parse(req, res, (err?: { status?: number; type?: string }) => {
      if (!err) return next();
      const status = err.status || 400;
      res.status(status).json(v1ErrorBody(status, status === 413 ? 'request body too large (max 5MB)' : 'request body is not valid JSON (UTF-8)'));
    }),
  );

  // log ทุก request โดยซ่อนค่า key — ช่องเดิมใน core เก็บที่อยู่เต็มรวม key ไว้ จึงไม่ทำซ้ำ
  const logger = new Logger('Request');
  app.use((req, res, next) => {
    const started = Date.now();
    res.on('finish', () => {
      logger.log(
        `${req.ip} ${req.method} ${displayUrl(req.originalUrl)} ${
          res.statusCode
        } ${Date.now() - started}ms`,
      );
    });
    next();
  });
  return app;
}
