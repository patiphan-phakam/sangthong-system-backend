// รายชื่อสินค้าจาก core (ชื่อ หมวด บาร์โค้ด) เก็บในหน่วยความจำ 10 นาที — หน้าจุดสั่งซื้อใช้ค้นหา/จัดกลุ่มตามหมวดฝั่ง server
// core ตอบไม่ได้ = ใช้ชุดเดิมที่เคยโหลด (หรือว่าง: หน้าเว็บโหลดชื่อเองทีละตัวเหมือนเดิม)
import { Injectable, Logger } from '@nestjs/common';
import { createHmac } from 'crypto';
import { ServiceConfig } from './config';

// token สั้น ๆ สำหรับเรียก core ในนาม service (core ตรวจแค่ลายเซ็น HS256)
export function serviceToken(secret: string) {
  const b = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const h = b({ alg: 'HS256', typ: 'JWT' });
  const p = b({ userId: 'svc-purchasing', username: 'svc-purchasing', exp: Math.floor(Date.now() / 1000) + 300 });
  return `${h}.${p}.${createHmac('sha256', secret).update(`${h}.${p}`).digest('base64url')}`;
}

export interface CatalogItem {
  name: string;
  group: string;
  barcode: string;
}

const TTL = 10 * 60_000;
const RETRY = 30_000;

@Injectable()
export class Catalog {
  private log = new Logger('Catalog');
  private items = new Map<string, CatalogItem>();
  private next = 0;
  private loading: Promise<void> | null = null;
  constructor(private config: ServiceConfig) {}

  async all(): Promise<Map<string, CatalogItem>> {
    if (Date.now() >= this.next) {
      this.loading ||= this.load().finally(() => (this.loading = null));
      await this.loading;
    }
    return this.items;
  }

  private async load() {
    const base = this.config.peers.core;
    if (!base) return;
    try {
      const res = await fetch(`${base}/api/product?take=100000`, { headers: { authorization: `Bearer ${serviceToken(this.config.jwtSecret)}` }, signal: AbortSignal.timeout(20_000) });
      if (!res.ok) throw new Error(`core product HTTP ${res.status}`);
      const { data } = (await res.json()) as { data: any[] };
      this.items = new Map(data.map((p) => [String(p.proId), { name: p.nameThai || '', group: (p.group || '').trim(), barcode: p.barcode || '' }]));
      this.next = Date.now() + TTL;
    } catch (e: any) {
      this.next = Date.now() + RETRY;
      this.log.warn(`ดึงรายชื่อสินค้าจาก core ไม่ได้: ${e.message}`);
    }
  }
}
