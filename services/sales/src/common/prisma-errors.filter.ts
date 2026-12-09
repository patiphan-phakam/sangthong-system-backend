// แปลง error จาก Prisma/PostgreSQL เป็นข้อความที่ผู้ใช้อ่านเข้าใจ (แทน 500)
import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import { Prisma } from '../../generated/prisma';

@Catch(Prisma.PrismaClientKnownRequestError, Prisma.PrismaClientUnknownRequestError)
export class PrismaErrorFilter implements ExceptionFilter {
  private log = new Logger('PrismaError');

  catch(e: any, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse();
    const send = (status: number, message: string) => res.status(status).json({ statusCode: status, message });
    if (e instanceof HttpException) return send(e.getStatus(), e.message);
    if (e.code === 'P2002') return send(409, `ข้อมูลซ้ำ: ${[].concat(e.meta?.target || []).join(', ') || 'มีอยู่แล้ว'}`);
    if (e.code === 'P2003') return send(400, 'อ้างอิงข้อมูลที่ไม่มีอยู่');
    if (e.code === 'P2025') return send(404, 'ไม่พบข้อมูล');
    const msg = String(e.message || '');
    // ข้อความจาก trigger / check constraint ใน migration (ราคาแก้ทับไม่ได้, หน่วยถูกล็อก, append-only ...)
    const raised = msg.match(/(?:ERROR|Message): `?([^`\n]*(?:immutable|locked|append-only|cannot be deleted)[^`\n]*)/);
    if (raised) return send(409, raised[1]);
    if (/violates check constraint "(\w+)"/.test(msg)) return send(400, `ข้อมูลไม่ผ่านเงื่อนไข ${msg.match(/check constraint "(\w+)"/)![1]}`);
    if (/duplicate key value violates unique constraint "(\w+)"/.test(msg)) return send(409, `ข้อมูลซ้ำ (${msg.match(/unique constraint "(\w+)"/)![1]})`);
    this.log.error(msg);
    return send(500, 'เกิดข้อผิดพลาดในฐานข้อมูล');
  }
}
