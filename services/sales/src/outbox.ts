import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { ServiceConfig } from './config';
import { PrismaService, Tx } from './common/prisma.service';

// เหตุการณ์การขาย: sale.completed (ตัดสต๊อก), sale.voided (คืนสต๊อก)
// ปลายทางตั้งใน SALES_EVENT_TARGETS เช่น inventory (ว่าง = ไม่เขียน outbox)
// version ใช้ให้ปลายทางทิ้งเหตุการณ์ที่เก่ากว่าที่มีอยู่ (ส่งซ้ำ/สลับลำดับได้)
@Injectable()
export class Events {
  constructor(private config: ServiceConfig) {}

  // to = ส่งเฉพาะปลายทางนี้ (เช่น ลูกหนี้) แทนรายการ SALES_EVENT_TARGETS
  async emit(tx: Tx, type: string, aggregate: string, version: number, payload: unknown, to?: string[]): Promise<void> {
    const eventId = randomUUID();
    for (const target of to ?? this.config.eventTargets) {
      await (tx as any).outbox.create({
        data: { eventId: randomUUID(), target, type, aggregate, version, payload: { eventId, aggregate, version, ...(payload as object) } },
      });
    }
  }
}

// ส่งเหตุการณ์ค้างทุก 3 วินาที — ไม่สำเร็จลองใหม่ เว้นนานขึ้นตามจำนวนครั้ง (แบบเดียวกับ purchasing)
@Injectable()
export class OutboxDispatcher implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;
  private busy = false;
  private log = new Logger('Outbox');

  constructor(private prisma: PrismaService, private config: ServiceConfig) {}

  onModuleInit() {
    if (process.env.OUTBOX_DISABLED === 'true' || (!this.config.eventTargets.length && !this.config.peers[this.config.arTarget])) return;
    this.timer = setInterval(() => this.tick().catch((e) => this.log.error(e.message)), 3000);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async tick(): Promise<number> {
    if (this.busy) return 0;
    this.busy = true;
    let sent = 0;
    try {
      const rows = await this.prisma.outbox.findMany({ where: { sentAt: null, attempts: { lt: 50 } }, orderBy: { id: 'asc' }, take: 100 });
      for (const r of rows) {
        const wait = Math.min(300, 2 ** r.attempts) * 1000;
        if (r.attempts > 0 && Date.now() - r.createdAt.getTime() < wait) continue;
        const base = this.config.peers[r.target];
        if (!base) {
          await this.prisma.outbox.update({ where: { id: r.id }, data: { attempts: { increment: 1 }, lastError: `ไม่ได้ตั้ง PEER_URLS ของ ${r.target}` } });
          continue;
        }
        try {
          const res = await fetch(`${base}/api/${r.target}/internal/events`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-internal-key': this.config.internalKey },
            body: JSON.stringify({ eventId: (r.payload as any).eventId, type: r.type, payload: r.payload }),
          });
          if (!res.ok) throw new Error(`HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
          await this.prisma.outbox.update({ where: { id: r.id }, data: { sentAt: new Date(), attempts: { increment: 1 }, lastError: null } });
          sent++;
        } catch (e) {
          await this.prisma.outbox.update({ where: { id: r.id }, data: { attempts: { increment: 1 }, lastError: String(e.message || e).slice(0, 500) } });
        }
      }
    } finally {
      this.busy = false;
    }
    return sent;
  }
}
