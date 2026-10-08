import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { pipeDocument } from './pipe-format';
import { displayUrl, maskKey } from './raw-query';

// ทุก error ตอบเป็นรูปแบบเดียวกับคำตอบปกติ (ERR|<status>|<ข้อความ>) ให้ MemberSoft อ่านได้ด้วยโค้ดชุดเดียว
@Catch()
export class PipeExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('Bridge');

  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    const req = host.switchToHttp().getRequest<Request>();
    const status =
      exception instanceof HttpException ? exception.getStatus() : 500;
    // ข้อความ 404 ของ Nest มี URL เต็ม ("Cannot GET /…?key=…") — ต้องซ่อน key ก่อนตอบกลับ
    const message =
      exception instanceof HttpException
        ? maskKey(exception.message)
        : 'server error';
    if (status >= 500) {
      this.logger.error(`${displayUrl(req.originalUrl)} ${String(exception)}`);
    }
    res
      .status(status)
      .set('Content-Type', 'text/plain; charset=utf-8')
      .set('Cache-Control', 'no-store')
      .send(pipeDocument([['ERR', status, message]]));
  }
}
