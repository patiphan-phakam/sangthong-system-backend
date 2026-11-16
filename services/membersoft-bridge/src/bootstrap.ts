import { INestApplication, Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { BridgeStore } from './queues/bridge-store';
import { ReceiptStore } from './receipts/receipt-store';
import { BridgeConfig } from './config';
import { displayUrl } from './common/raw-query';

// สร้างแอป (ใช้ทั้งตอนรันจริงและใน test) — path ทั้งหมดอยู่ใต้ /api/bridge
export async function createApp(
  config: BridgeConfig,
  deps: { receiptStore: ReceiptStore; store: BridgeStore },
): Promise<INestApplication> {
  const app = await NestFactory.create<NestExpressApplication>(
    AppModule.register(config, deps),
    { logger: ['error', 'warn', 'log'] },
  );
  app.disable('x-powered-by'); // ไม่บอกคนนอกว่าใช้ Express
  if (config.trustProxy) app.set('trust proxy', true);
  app.setGlobalPrefix('api/bridge');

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
