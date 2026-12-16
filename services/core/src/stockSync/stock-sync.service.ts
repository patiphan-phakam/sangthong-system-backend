import { Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { PrismaService } from 'src/prisma/prisma.service';

// ส่งสภาพบิลส่งของล่าสุดทั้งใบให้ service inventory ตัด/คืนสต๊อก (event `order.synced`) — SRC-0075 / VAL-0006
// สต๊อกกลางชุดเดียว: บิลจาก ecommerce ตัดจริงตั้งแต่เข้ามา, แก้/ลบรายการ = ปรับตาม, ยกเลิก/ลบบิล = คืนทั้งหมด
// ปิดอยู่ถ้าไม่ตั้ง INVENTORY_URL (เช่น http://localhost:4300) + INTERNAL_EVENT_KEY — ไม่กระทบระบบเดิม
// รวมการเรียกต่อบิลภายใน 1.5 วินาที (ecommerce ยิง add ทีละบรรทัด) แล้วส่งครั้งเดียว · ไม่สำเร็จลองใหม่ 6 ครั้ง (2,4,8,…วินาที)
// ปลายทางคิดจากสภาพสุดท้ายเสมอ จึงส่งซ้ำได้ และการส่งครั้งถัดไปของบิลเดียวกันจะเก็บตกครั้งที่หลุด
@Injectable()
export class StockSyncService {
  private log = new Logger('StockSync');
  private timers = new Map<string, NodeJS.Timeout>();
  private base = (process.env.INVENTORY_URL || '').replace(/\/+$/, '');
  private key = (process.env.INTERNAL_EVENT_KEY || '').trim();

  constructor(private prisma: PrismaService) {}

  get enabled() {
    return !!(this.base && this.key);
  }

  // เรียกหลังบิลเปลี่ยน — ไม่รอ ไม่โยน error กลับไปให้ผู้เรียก
  touch(billId: string | undefined | null, actor = 'vender') {
    if (!this.enabled || !billId) return;
    const old = this.timers.get(billId);
    if (old) clearTimeout(old);
    this.timers.set(
      billId,
      setTimeout(() => {
        this.timers.delete(billId);
        this.send(billId, actor, 0).catch((e) => this.log.error(`${billId}: ${e.message}`));
      }, 1500),
    );
  }

  // สภาพบิลเป็นหน่วยฐาน: จำนวน × unit_num ของหน่วยที่ขาย (product_unit) — หาหน่วยไม่เจอ = ข้ามบรรทัดนั้น + log
  async lines(billId: string) {
    const bill = await this.prisma.bill.findUnique({ where: { billId } });
    if (!bill || /cancel|ยกเลิก/i.test(bill.billStatus || '')) return { lines: [], skipped: [] };
    const details = await this.prisma.billDetail.findMany({ where: { billId } });
    const ids = Array.from(new Set(details.map((d) => d.proId).filter(Boolean)));
    const units = ids.length ? await this.prisma.productUnit.findMany({ where: { proId: { in: ids } } }) : [];
    const sum = new Map<string, number>();
    const skipped: any[] = [];
    for (const d of details) {
      const qty = Number(d.proNum || 0);
      if (!d.proId || !(qty > 0)) continue;
      const name = (d.proUnit || '').trim();
      const u = units.find((x) => x.proId === d.proId && (x.unitName || '').trim() === name);
      if (!u || !(u.unitNum > 0)) {
        skipped.push({ proId: d.proId, unit: d.proUnit, qty });
        continue;
      }
      sum.set(d.proId, Math.round(((sum.get(d.proId) || 0) + qty * u.unitNum) * 1000) / 1000);
    }
    return { lines: Array.from(sum, ([proId, qtyBase]) => ({ proId, qtyBase })), skipped };
  }

  private async send(billId: string, actor: string, attempt: number): Promise<void> {
    const { lines, skipped } = await this.lines(billId);
    if (skipped.length) this.log.warn(`${billId}: หาหน่วยไม่เจอ ไม่ตัดสต๊อก ${JSON.stringify(skipped)}`);
    const eventId = randomUUID();
    try {
      const res = await fetch(`${this.base}/api/inventory/internal/events`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-internal-key': this.key },
        body: JSON.stringify({ eventId, type: 'order.synced', payload: { ref: billId, channel: 'ECOM', actor, lines } }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
    } catch (e) {
      if (attempt >= 6) {
        this.log.error(`${billId}: ส่งไม่สำเร็จ เลิกลอง — ${e.message}`);
        return;
      }
      setTimeout(() => this.send(billId, actor, attempt + 1).catch((x) => this.log.error(x.message)), 2 ** (attempt + 1) * 1000);
    }
  }
}
