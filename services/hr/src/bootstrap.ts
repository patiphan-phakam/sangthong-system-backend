import { INestApplication, Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { ServiceConfig } from './config';

// path ทั้งหมดอยู่ใต้ /api/hr
export async function createApp(config: ServiceConfig): Promise<INestApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.register(config), {
    logger: ['error', 'warn', 'log'],
  });
  app.disable('x-powered-by');
  // รูปหน้าตอนลงเวลาส่งมาเป็น data URL ใน JSON (ย่อจากมือถือแล้ว ≤ ~800KB)
  app.useBodyParser('json', { limit: '2mb' });
  // id ของ audit_log / stock_movement เป็น BigInt — ส่งออกเป็นข้อความ
  app.set('json replacer', (_k: string, v: unknown) => (typeof v === 'bigint' ? v.toString() : v));
  if (config.trustProxy) app.set('trust proxy', true);
  app.setGlobalPrefix('api/hr');
  const logger = new Logger('Request');
  app.use((req, res, next) => {
    const started = Date.now();
    res.on('finish', () => logger.log(`${req.ip} ${req.method} ${req.originalUrl} ${res.statusCode} ${Date.now() - started}ms`));
    next();
  });
  return app;
}
