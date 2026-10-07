import { Controller, Get, Header, Req, Res, UseGuards } from '@nestjs/common';
import { Request, Response } from 'express';
import { BridgeKeyGuard } from '../common/bridge-key.guard';
import { pipeDocument } from '../common/pipe-format';
import { maskKey, parseRawQuery } from '../common/raw-query';

// ช่องทดสอบ: ตอบกลับทุกพารามิเตอร์ที่ได้รับ (ยกเว้น key) ใช้เช็คว่าภาษาไทยมาถึงถูกต้อง
// และ MemberSoft อ่านคำตอบได้ ก่อนเริ่มเขียนช่องจริง — ไม่แตะฐานข้อมูล
//
// GET /api/bridge/echo?key=…&pi=ร89&pn=แก้วน้ำ   → ข้อความคั่น |
// GET /api/bridge/echo?key=…&pi=ร89&fmt=json     → JSON
@Controller('echo')
@UseGuards(BridgeKeyGuard)
export class EchoController {
  @Get()
  @Header('Cache-Control', 'no-store')
  echo(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const { params, encoding, invalid } = parseRawQuery(req.originalUrl);
    const fields = params.filter(([k]) => k !== 'key' && k !== 'fmt');
    const wantJson = params.some(([k, v]) => k === 'fmt' && v === 'json');
    const receivedAt = new Date().toISOString();

    if (wantJson) {
      res.type('application/json; charset=utf-8');
      return {
        ok: true,
        receivedAt,
        encoding,
        params: fields.map(([name, value]) => ({ name, value })),
        invalid,
        url: maskKey(req.originalUrl),
      };
    }

    res.type('text/plain; charset=utf-8');
    return pipeDocument([
      ['OK', 'echo'],
      ['TIME', receivedAt],
      ['ENCODING', encoding],
      ...fields.map(([name, value]) => ['P', name, value]),
      ...invalid.map((pair) => ['INVALID', pair]),
    ]);
  }
}
