// ช่องให้ MemberSoft ดึงสินค้าจากข้อมูลหลัก (VAL-0011 P-01 / SRC-0084, SRC-0086)
// MemberSoft (FoxPro) เรียกได้แค่ GET ส่ง header เองไม่ได้ → key อยู่ใน `?key=` (MEMBERSOFT_FEED_KEY ≥ 32 ตัว, ไม่ตั้ง = 404)
// อ่านได้ทั้ง JSON และ CSV — รูปแบบตั้งที่หน้า "ข้อมูลหลัก → ช่องส่งข้อมูลสินค้า" (app_setting `membersoft_feed`)
//
//   GET /feed/membersoft/products?key=…[&since=ISO][&fmt=csv|json]   ทั้งหมดในครั้งเดียว (ไม่แบ่งหน้า)
//        CSV: 1 แถว = สินค้า × หน่วย · เวลาเซิร์ฟเวอร์อยู่ใน header `X-Server-Time` และ GET /feed/membersoft/time
//   GET /feed/membersoft/time?key=…   เวลาเซิร์ฟเวอร์ (ISO) — เก็บไว้ใช้เป็น since รอบถัดไป
import { Body, CanActivate, Controller, ExecutionContext, ForbiddenException, Get, Injectable, NotFoundException, Put, Query, Res, UseGuards } from '@nestjs/common';
import { Response } from 'express';
import { timingSafeEqual } from 'crypto';
import { Actor, Can, CurrentActor, Public } from './common/auth';
import { audit } from './common/audit';
import { need } from './common/http';
import { PrismaService } from './common/prisma.service';
import { ServiceConfig } from './config';
import { loadFeed } from './feed.controller';
import { setting } from './support';

export interface MsFeedSetting {
  format: 'csv' | 'json';
  delimiter: ',' | '|' | 'tab' | ';';
  encoding: 'utf-8' | 'tis-620';
  header: boolean; // CSV มีแถวหัวคอลัมน์
  lineEnd: 'crlf' | 'lf';
  activeOnly: boolean; // ส่งเฉพาะสินค้าที่ใช้งาน (ไม่ติ๊ก = ส่งทั้งหมด + คอลัมน์สถานะ/ลบ)
  levels: string[]; // ระดับราคาที่เป็นคอลัมน์ (ว่าง = ทุกระดับที่ใช้งาน)
}
export const MS_FEED_DEFAULT: MsFeedSetting = { format: 'csv', delimiter: ',', encoding: 'utf-8', header: true, lineEnd: 'crlf', activeOnly: false, levels: [] };
const KEY = 'membersoft_feed';

export function cleanSetting(b: any, base: MsFeedSetting = MS_FEED_DEFAULT): MsFeedSetting {
  const s = { ...base, ...(b || {}) };
  need(['csv', 'json'].includes(s.format), 'format ต้องเป็น csv หรือ json');
  need([',', '|', 'tab', ';'].includes(s.delimiter), 'ตัวคั่นต้องเป็น , | ; หรือ tab');
  need(['utf-8', 'tis-620'].includes(s.encoding), 'encoding ต้องเป็น utf-8 หรือ tis-620');
  need(['crlf', 'lf'].includes(s.lineEnd), 'ขึ้นบรรทัดต้องเป็น crlf หรือ lf');
  return { format: s.format, delimiter: s.delimiter, encoding: s.encoding, lineEnd: s.lineEnd, header: s.header !== false, activeOnly: s.activeOnly === true, levels: Array.isArray(s.levels) ? s.levels.map(String).filter(Boolean).slice(0, 20) : [] };
}

// TIS-620: ก–๛ (U+0E01–U+0E5B) = 0xA1–0xFB; ตัวอื่นนอก ASCII = '?'
export function encodeTis620(text: string): Buffer {
  const out = Buffer.alloc(text.length);
  let i = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    out[i++] = c < 0x80 ? c : c >= 0x0e01 && c <= 0x0e5b ? c - 0x0e01 + 0xa1 : 0x3f;
  }
  return out.subarray(0, i);
}

export const CSV_COLS = ['code', 'legacy_code', 'pro_id', 'name_th', 'name_en', 'status', 'deleted', 'sale_mode', 'legacy_group', 'unit', 'factor', 'is_base', 'barcode', 'barcodes', '<levels>', 'shelf_code', 'shelf_name', 'shelf_slot', 'stock_base', 'updated_at'];

// 1 แถว = สินค้า × หน่วย (หน่วยฐานก่อน); ราคา = ขั้นจำนวน 1 ของหน่วยนั้นในแต่ละระดับ (ไม่มี = ว่าง)
export function toCsv(items: any[], levels: string[], s: MsFeedSetting): string {
  const d = s.delimiter === 'tab' ? '\t' : s.delimiter;
  const nl = s.lineEnd === 'crlf' ? '\r\n' : '\n';
  const cell = (v: any) => {
    const t = v === null || v === undefined ? '' : String(v);
    return /["\r\n]/.test(t) || t.includes(d) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  const cols = CSV_COLS.flatMap((c) => (c === '<levels>' ? levels : [c]));
  const lines: string[] = s.header ? [cols.join(d)] : [];
  for (const p of items) {
    const units = [...(p.units || [])].sort((a: any, b: any) => Number(a.factorToBase) - Number(b.factorToBase));
    for (const u of units) {
      const price = (lv: string) => p.prices.find((r: any) => r.unitId === u.id && r.level === lv && r.minQty === 1)?.price ?? '';
      const codes: string[] = (u.barcodes || []).map((b: any) => (typeof b === 'string' ? b : b.code)).filter(Boolean);
      const row: Record<string, any> = {
        code: p.code, legacy_code: p.legacyCode, pro_id: p.coreProId, name_th: p.nameTh, name_en: p.nameEn,
        status: p.status, deleted: p.deleted ? 1 : 0, sale_mode: p.saleMode, legacy_group: p.legacyGroup,
        unit: u.name, factor: u.factorToBase, is_base: Number(u.factorToBase) === 1 ? 1 : 0, barcode: codes[0] ?? '', barcodes: codes.join(' '),
        shelf_code: p.shelf?.code, shelf_name: p.shelf?.name, shelf_slot: p.shelf?.slot,
        stock_base: p.stock ? p.stock.sellableBase : '', updated_at: p.updatedAt instanceof Date ? p.updatedAt.toISOString() : p.updatedAt,
      };
      lines.push(cols.map((c) => cell(levels.includes(c) && !(c in row) ? price(c) : row[c])).join(d));
    }
  }
  return lines.join(nl) + (lines.length ? nl : '');
}

@Injectable()
export class MsFeedKeyGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const key = (process.env.MEMBERSOFT_FEED_KEY || '').trim();
    if (key.length < 32) throw new NotFoundException();
    const got = Buffer.from(String(ctx.switchToHttp().getRequest().query?.key || ''));
    const want = Buffer.from(key);
    if (got.length !== want.length || !timingSafeEqual(got, want)) throw new ForbiddenException('key ไม่ถูกต้อง');
    return true;
  }
}

async function loadAll(prisma: PrismaService, config: ServiceConfig, since: string | undefined, activeOnly: boolean) {
  const items: any[] = [];
  let after: string | undefined;
  let serverTime = '';
  for (;;) {
    const page = await loadFeed(prisma, config, { since, limit: '500', after, activeOnly });
    if (!serverTime) serverTime = page.serverTime;
    items.push(...page.items);
    if (!page.next) break;
    after = page.next;
  }
  return { serverTime, items };
}

async function levelsOf(prisma: PrismaService, s: MsFeedSetting) {
  if (s.levels.length) return s.levels;
  const rows = await prisma.priceLevel.findMany({ where: { active: true }, orderBy: { sort: 'asc' }, select: { code: true } });
  return rows.map((r) => r.code);
}

function send(res: Response, body: string, s: MsFeedSetting, type: string) {
  const charset = s.encoding === 'tis-620' ? 'tis-620' : 'utf-8';
  res.setHeader('Content-Type', `${type}; charset=${charset}`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(s.encoding === 'tis-620' ? encodeTis620(body) : Buffer.from(body, 'utf8'));
}

@Public()
@UseGuards(MsFeedKeyGuard)
@Controller('feed/membersoft')
export class MsFeedController {
  constructor(private prisma: PrismaService, private config: ServiceConfig) {}

  @Get('time')
  time(@Res() res: Response) {
    res.type('text/plain; charset=utf-8').setHeader('Cache-Control', 'no-store');
    res.send(new Date().toISOString());
  }

  @Get('products')
  async products(@Query('since') since: string | undefined, @Query('fmt') fmt: string | undefined, @Res() res: Response) {
    const s = cleanSetting(await setting(this.prisma, KEY, MS_FEED_DEFAULT));
    if (fmt === 'csv' || fmt === 'json') s.format = fmt;
    const { serverTime, items } = await loadAll(this.prisma, this.config, since || undefined, s.activeOnly);
    res.setHeader('X-Server-Time', serverTime);
    if (s.format === 'json') return send(res, JSON.stringify({ serverTime, count: items.length, items }), s, 'application/json');
    send(res, toCsv(items, await levelsOf(this.prisma, s), s), s, 'text/csv');
  }
}

// หน้าตั้งค่า (ผู้ใช้ที่ล็อกอิน) — key ไม่แสดงในหน้า (อยู่ใน env ของเซิร์ฟเวอร์)
@Controller('feed-settings')
export class FeedSettingsController {
  constructor(private prisma: PrismaService, private config: ServiceConfig) {}

  @Get()
  @Can('feed.manage')
  async get() {
    const levels = await this.prisma.priceLevel.findMany({ where: { active: true }, orderBy: { sort: 'asc' }, select: { code: true, name: true } });
    return {
      membersoft: cleanSetting(await setting(this.prisma, KEY, MS_FEED_DEFAULT)),
      membersoftKeySet: (process.env.MEMBERSOFT_FEED_KEY || '').trim().length >= 32,
      ecommerceKeySet: (process.env.ECOMMERCE_FEED_KEY || '').trim().length >= 32,
      levels,
      columns: CSV_COLS,
    };
  }

  @Put('membersoft')
  @Can('feed.manage')
  async put(@Body() b: any, @CurrentActor() a: Actor) {
    const s = cleanSetting(b);
    await this.prisma.$transaction(async (tx) => {
      await tx.appSetting.upsert({ where: { key: KEY }, create: { key: KEY, value: s as any, updatedBy: a.username }, update: { value: s as any, updatedBy: a.username } });
      await audit(tx, a.username, 'SETTING', KEY, 'ตั้งช่องส่งสินค้าให้ MemberSoft', s);
    });
    return s;
  }

  // ตัวอย่างไฟล์ตามค่าที่ตั้ง (ยังไม่บันทึกก็ดูได้) — 5 สินค้าแรก แสดงเป็นข้อความ UTF-8
  @Put('membersoft/preview')
  @Can('feed.manage')
  async preview(@Body() b: any) {
    const s = cleanSetting(b);
    const page = await loadFeed(this.prisma, this.config, { limit: '5', activeOnly: s.activeOnly });
    const text = s.format === 'json' ? JSON.stringify({ serverTime: page.serverTime, count: page.items.length, items: page.items.slice(0, 2) }, null, 2) : toCsv(page.items, await levelsOf(this.prisma, s), s);
    return { format: s.format, text };
  }
}
