import { BadGatewayException, BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ServiceConfig } from './config';
import { Tx } from './common/prisma.service';
import { bangkokParts, formatDocNo, periodKey } from './rules';

export function found<T>(x: T | null | undefined, what: string): T {
  if (!x) throw new NotFoundException(`ไม่พบ${what}`);
  return x;
}

export const isUuid = (s: unknown) => typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

// ออกเลขที่เอกสารตามชุดรูปแบบที่ใช้อยู่ของสาขา — ล็อกแถวตัวนับ (ไม่ข้าม ไม่ซ้ำ) ต้องเรียกใน transaction เดียวกับการบันทึกเอกสาร
export async function nextDocNo(tx: Tx, branchId: string, terminalId: string, docType: 'TAX_INVOICE_ABB' | 'VOID_NOTE' | 'TAX_INVOICE_FULL' | 'DELIVERY_NOTE', at: Date) {
  const series = await (tx as any).docSeries.findFirst({ where: { branchId, docType, active: true } });
  if (!series) throw new NotFoundException(`ยังไม่ได้ตั้งรูปแบบเลขที่เอกสาร ${docType} ของสาขานี้`);
  const branch = await (tx as any).branch.findUnique({ where: { id: branchId } });
  const terminal = await (tx as any).terminal.findUnique({ where: { id: terminalId } });
  const parts = bangkokParts(at);
  const scopeKey = series.scope === 'terminal' ? terminalId : '';
  const pk = periodKey(series.reset, parts);
  // เปลี่ยนรูปแบบกลับไปเป็นแบบเดิม → ตัวนับของชุดใหม่เริ่มใหม่ จึงข้ามเลขที่เคยออกไปแล้วในสาขา (ไม่ออกเลขซ้ำเด็ดขาด)
  for (let guard = 0; guard < 100000; guard++) {
    const rows: any[] = await (tx as any).$queryRaw`
      INSERT INTO "doc_counter" ("series_id", "scope_key", "period_key", "next_val") VALUES (${series.id}::uuid, ${scopeKey}, ${pk}, ${series.startAt + 1})
      ON CONFLICT ("series_id", "scope_key", "period_key") DO UPDATE SET "next_val" = "doc_counter"."next_val" + 1
      RETURNING "next_val" - 1 AS "seq"`;
    const docNo = formatDocNo(series.pattern, { seq: Number(rows[0].seq), parts, branch: branch.code, terminal: terminal.code });
    const used =
      (await (tx as any).sale.findFirst({ where: { branchId, OR: [{ docNo }, { voidDocNo: docNo }] }, select: { id: true } })) ||
      (await (tx as any).taxInvoice.findFirst({ where: { branchId, docNo }, select: { id: true } }));
    if (!used) return { seriesId: series.id, docNo };
  }
  throw new Error('หาเลขที่เอกสารที่ยังไม่ใช้ไม่ได้ — ตรวจรูปแบบเลขที่');
}

// โปรของแถมที่อนุมัติแล้ว (purchasing) + สต๊อกขายได้ (inventory) — ใช้คิดของแถมอัตโนมัติในบิล
// โปรเก็บ cache ต่อ (วัน, ช่องทาง) ตาม PROMO_CACHE_SEC (ค่าเริ่ม 30 วินาที); ดึงไม่ได้ = บิลขายต่อได้ แต่แจ้งว่าไม่ได้คิดโปร
@Injectable()
export class PromoClient {
  private cache = new Map<string, { at: number; data: any[] }>();
  constructor(private config: ServiceConfig) {}

  private async post(peer: string, path: string, body: unknown) {
    const base = this.config.peers[peer];
    if (!base) return null;
    const res = await fetch(`${base}/api/${peer}/internal/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-internal-key': this.config.internalKey },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) throw new Error(`${peer} ตอบ ${res.status}`);
    return res.json();
  }

  // null = ไม่ได้ตั้ง PEER_URLS ของ purchasing (ไม่ใช้โปรอัตโนมัติ)
  async active(channel: string, day: string): Promise<any[] | null> {
    if (!this.config.peers.purchasing) return null;
    const key = `${day}|${channel}`;
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < this.config.promoCacheMs) return hit.data;
    const j: any = await this.post('purchasing', 'promotions/active', { channel, date: day });
    const data = j?.promotions || [];
    this.cache.set(key, { at: Date.now(), data });
    return data;
  }

  async sellable(proIds: string[]): Promise<Record<string, number>> {
    if (!proIds.length) return {};
    const j: any = await this.post('inventory', 'stock-summary', { proIds }).catch(() => null);
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(j || {})) out[k] = Number((v as any)?.sellable ?? 0);
    return out;
  }
}

// เรียก master-data ช่อง internal (x-internal-key)
@Injectable()
export class MasterClient {
  private log = new Logger('MasterClient');
  constructor(private config: ServiceConfig) {}

  private async post(path: string, body: unknown, timeoutMs = 5000) {
    const base = this.config.peers.master;
    if (!base) throw new BadGatewayException('ไม่ได้ตั้ง PEER_URLS ของ master');
    const res = await fetch(`${base}/api/master/internal/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-internal-key': this.config.internalKey },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    }).catch((e) => {
      throw new BadGatewayException(`ติดต่อ master-data ไม่ได้: ${(e as Error).message}`);
    });
    const j: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      // 400 = ข้อมูลที่ส่งไปผิด (เช่น ช่องในฟอร์มเพิ่มลูกค้า) → ตอบ 400 พร้อมข้อความเดิม · 4xx อื่น = ปัญหาระหว่าง service → 502
      if (res.status === 400) throw new BadRequestException(j?.message || 'ข้อมูลไม่ถูกต้อง');
      if (res.status >= 400 && res.status < 500) throw new BadGatewayException(j?.message || `master-data ตอบ ${res.status}`);
      throw new BadGatewayException(`master-data ตอบ ${res.status}`);
    }
    return j;
  }

  resolve(body: { customerId?: string | null; channel?: string | null; priceLevel?: string | null; lines: { productUnitId: string; qty: number }[]; record?: { refType: string; refId?: string } }) {
    return this.post('prices/resolve', body);
  }

  products(ids: string[]) {
    return this.post('products', { ids });
  }

  // จุดวางขาย (ชั้น) ของสินค้าในบรรทัด — ใช้เรียงตอนพิมพ์ (SRC-0115) · master ไม่ตอบ = ไม่มี shelf (พิมพ์ตามลำดับคีย์)
  async attachShelf<T extends { productId: string }>(lines: T[]): Promise<(T & { shelf: { code: string; name: string; sortOrder: number | null; slot: number | null } | null })[]> {
    const ids = [...new Set(lines.map((l) => l.productId))];
    let map = new Map<string, any>();
    if (ids.length) {
      try {
        const rows: any[] = await this.products(ids);
        map = new Map((Array.isArray(rows) ? rows : []).map((p: any) => [p.id, p.shelf ?? null]));
      } catch (e) {
        this.log.warn(`อ่านจุดวางขายไม่ได้: ${(e as Error).message}`);
      }
    }
    return lines.map((l) => ({ ...l, shelf: map.get(l.productId) ?? null }));
  }

  // ตามรหัสสต๊อก (core pro_id หรือรหัสสินค้าใหม่ เหมือน stockProId)
  productsByStockId(ids: string[]) {
    return this.post('products', { coreProIds: ids, codes: ids });
  }

  // ลูกค้าแบบสรุป (ประเภท กลุ่ม เบอร์)
  customers(ids: string[]) {
    return this.post('customers', { ids });
  }

  // สมัครสมาชิกหน้าร้าน (เบอร์ซ้ำ = คืนลูกค้าเดิม created=false)
  createMember(body: { name: string; phone: string; by: string; channel?: string; [k: string]: unknown }) {
    return this.post('customers/member', body);
  }

  // หลังบันทึกบิลแล้ว: ล็อกหน่วยที่ใช้ + บันทึกแจ้งเตือนขายต่ำกว่าทุน (ราคาที่ขายจริง) — ไม่สำเร็จไม่กระทบบิล (log ไว้)
  async afterSale(unitIds: string[], by: string, alerts: { customerId: string | null; docNo: string; lines: { productUnitId: string; priceSource: string; pricePerBase: number; costPerBase: number }[] } | null) {
    try {
      await this.post('units/lock', { unitIds, by });
      if (alerts?.lines.length) await this.post('price-alerts', { refType: 'POS', refId: alerts.docNo, customerId: alerts.customerId, lines: alerts.lines });
    } catch (e) {
      this.log.warn(`แจ้ง master-data หลังขายไม่สำเร็จ: ${(e as Error).message}`);
    }
  }
}
