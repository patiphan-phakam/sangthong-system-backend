import { INestApplication, Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { ServiceConfig } from './config';

// path ทั้งหมดอยู่ใต้ /api/partner · ฝั่งผู้แทน = /api/partner/rep/* (cookie) · ฝั่งร้าน = อื่น ๆ (token core)
export async function createApp(config: ServiceConfig): Promise<INestApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.register(config), {
    logger: ['error', 'warn', 'log'],
  });
  app.disable('x-powered-by');
  app.useBodyParser('json', { limit: '1mb' });
  app.set('json replacer', (_k: string, v: unknown) => (typeof v === 'bigint' ? v.toString() : v));
  if (config.trustProxy) app.set('trust proxy', true);
  app.setGlobalPrefix('api/partner');
  const logger = new Logger('Request');
  app.use((req, res, next) => {
    const started = Date.now();
    // ไม่ log query string ของหน้าตั้งรหัส (token อยู่ใน body อยู่แล้ว แต่กันไว้)
    res.on('finish', () => logger.log(`${req.ip} ${req.method} ${req.originalUrl.split('?')[0]} ${res.statusCode} ${Date.now() - started}ms`));
    next();
  });
  return app;
}
