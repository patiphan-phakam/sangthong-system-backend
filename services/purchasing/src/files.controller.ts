// รูป Invoice/สินค้า/จุดวาง/ตีกลับ — เก็บบนดิสก์ของ service (UPLOAD_DIR), DB เก็บข้อมูลไฟล์ (ชุดเดียวกับ service returns)
// รับเฉพาะรูป (jpeg/png/webp) และ PDF ไม่เกิน 8 MB; ดูไฟล์ต้อง login
import { BadRequestException, Controller, Get, NotFoundException, Param, Post, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { createReadStream, existsSync, mkdirSync, writeFileSync } from 'fs';
import { join, resolve } from 'path';
import { randomUUID } from 'crypto';
import { Actor, CurrentActor } from './common/auth';
import { PrismaService } from './common/prisma.service';

const MAX = 8 * 1024 * 1024;
const TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };

// ตรวจชนิดไฟล์จากเนื้อไฟล์จริง (ไม่เชื่อ mimetype ที่ส่งมา)
export function sniff(buf: Buffer): string | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  if (buf.subarray(0, 5).toString() === '%PDF-') return 'application/pdf';
  return null;
}

export const uploadDir = () => resolve(process.env.UPLOAD_DIR || './uploads');
export const MAX_UPLOAD = MAX;

// บันทึกไฟล์ลงดิสก์ + ตาราง stored_file (ใช้ทั้งผู้ใช้ที่ login และผู้แทนผ่านลิงก์)
export async function storeFile(prisma: PrismaService, file: any, uploadedBy: string) {
  if (!file?.buffer) throw new BadRequestException('ไม่พบไฟล์');
  const mime = sniff(file.buffer);
  if (!mime) throw new BadRequestException('รับเฉพาะรูป (JPG/PNG/WEBP) หรือ PDF');
  const id = randomUUID();
  const month = new Date().toISOString().slice(0, 7);
  const dir = join(uploadDir(), month);
  mkdirSync(dir, { recursive: true });
  const rel = `${month}/${id}.${TYPES[mime]}`;
  writeFileSync(join(uploadDir(), rel), file.buffer, { mode: 0o640 });
  const row = await prisma.storedFile.create({
    data: { id, mime, size: file.size, path: rel, name: String(file.originalname || '').slice(0, 200) || null, uploadedBy },
  });
  return { id: row.id, mime, size: row.size };
}

export async function sendFile(prisma: PrismaService, id: string, res: any) {
  const f = await prisma.storedFile.findUnique({ where: { id } });
  const full = f && resolve(uploadDir(), f.path);
  if (!f || !full!.startsWith(uploadDir()) || !existsSync(full!)) throw new NotFoundException('ไม่พบไฟล์');
  res.setHeader('Content-Type', f.mime);
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  createReadStream(full!).pipe(res);
}

@Controller('files')
export class FilesController {
  constructor(private prisma: PrismaService) {}

  @Post()
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX, files: 1 } }))
  async upload(@UploadedFile() file: any, @CurrentActor() a: Actor) {
    return storeFile(this.prisma, file, a.username);
  }

  @Get(':id')
  async get(@Param('id') id: string, @Res() res: any) {
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new NotFoundException();
    await sendFile(this.prisma, id, res);
  }
}
