// รูปสลิปโอน / หลักฐานการชำระของบิลหน้าร้าน (SRC-0101 P8 — ไม่บังคับ) · แนบหลังรับชำระ · แก้/ลบไม่ได้ (trigger)
import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Post, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { randomUUID } from 'crypto';
import { createReadStream, existsSync, mkdirSync, writeFileSync } from 'fs';
import { join, resolve } from 'path';
import { Actor, Can, CurrentActor } from './common/auth';
import { audit } from './common/audit';
import { need } from './common/http';
import { PrismaService } from './common/prisma.service';

const MAX = 8 * 1024 * 1024;
const PER_SALE = 5;
const TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };
const KINDS = ['slip', 'other'];
const RETAIN_YEARS = 5;
const isUuid = (s: string) => /^[0-9a-f-]{36}$/.test(s);
export function sniff(buf: Buffer): string | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  if (buf.subarray(0, 5).toString() === '%PDF-') return 'application/pdf';
  return null;
}
const uploadDir = () => resolve(process.env.UPLOAD_DIR || './uploads');

@Controller()
export class SaleAttachmentsController {
  constructor(private prisma: PrismaService) {}

  @Can('pos.sell')
  @Get('sales/:id/attachments')
  list(@Param('id') id: string) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    return this.prisma.saleAttachment.findMany({ where: { saleId: id }, orderBy: { uploadedAt: 'asc' } });
  }

  // multipart: file + kind (slip | other)
  @Can('pos.sell')
  @Post('sales/:id/attachments')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX, files: 1 } }))
  async upload(@Param('id') id: string, @UploadedFile() file: any, @Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    if (!file?.buffer) throw new BadRequestException('ไม่พบไฟล์');
    const kind = String(b?.kind || 'slip');
    need(KINDS.includes(kind), 'kind ต้องเป็น ' + KINDS.join(' / '));
    const sale = await this.prisma.sale.findUnique({ where: { id }, select: { id: true, status: true, docNo: true, _count: { select: { attachments: true } } } });
    need(sale, 'ไม่พบบิล');
    need(sale.status === 'paid', 'แนบได้เฉพาะบิลที่ชำระแล้ว');
    need(sale._count.attachments < PER_SALE, `แนบได้ไม่เกิน ${PER_SALE} ไฟล์ต่อบิล`);
    const mime = sniff(file.buffer);
    if (!mime) throw new BadRequestException('รับเฉพาะรูป (JPG/PNG/WEBP) หรือ PDF');
    const fid = randomUUID();
    const month = new Date().toISOString().slice(0, 7);
    mkdirSync(join(uploadDir(), month), { recursive: true });
    const rel = `${month}/${fid}.${TYPES[mime]}`;
    writeFileSync(join(uploadDir(), rel), file.buffer, { mode: 0o640 });
    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.saleAttachment.create({
        data: { id: fid, saleId: id, kind, storageKey: rel, contentType: mime, uploadedBy: a.username, retainUntil: new Date(Date.UTC(now.getUTCFullYear() + RETAIN_YEARS, now.getUTCMonth(), now.getUTCDate())) },
      });
      await audit(tx, a.username, 'SALE', id, 'แนบหลักฐานการชำระ', { kind, size: file.size, file: fid, docNo: sale.docNo });
      return r;
    });
  }

  @Can('pos.sell')
  @Get('sale-attachments/:id/file')
  async file(@Param('id') id: string, @Res() res: any) {
    if (!isUuid(id)) throw new NotFoundException();
    const f = await this.prisma.saleAttachment.findUnique({ where: { id } });
    const full = f && resolve(uploadDir(), f.storageKey);
    if (!f || !full!.startsWith(uploadDir()) || !existsSync(full!)) throw new NotFoundException('ไม่พบไฟล์');
    res.setHeader('Content-Type', f.contentType);
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    createReadStream(full!).pipe(res);
  }
}
