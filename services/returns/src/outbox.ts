import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { ServiceConfig } from './config';
import { PrismaService, Tx } from './common/prisma.service';

// ใครรับเหตุการณ์ไหน (ARCHITECTURE-SERVICES ข้อ 5)
export const SUBSCRIBERS: Record<string, string[]> = {
  'return.stock': ['inventory'], // ของคืนเข้า/ย้ายสถานะ/กลับสต๊อกขาย/ออกไปบริษัท/ตัดทิ้ง/รับของชดเชย
  'supplier_return.credit': ['finance'], // CN จากบริษัทตามผลใบส่งคืน → หักเจ้าหนี้ได้
  'ar.credit': ['finance'], // CN ลูกค้าที่ออกแล้ว → เครดิตของร้านในลูกหนี้ (finance เป็นเจ้าของการหัก — AR_OWNS_CN)
  'ar.credit.void': ['finance'],
  'bridge.credit': ['bridge'], // CN ลูกค้าที่ออกแล้ว → MemberSoft ดึงไปลดหนี้ (ช่อง D)
  'bridge.stock_movement': ['bridge'], // ของคืน/ของชดเชยที่กลับเป็นสต๊อกขาย → MemberSoft (ช่อง E)
};

// bridge (ช่องให้ MemberSoft ดึง) ส่งเหตุการณ์ให้เมื่อใส่ bridge=… ใน PEER_URLS เท่านั้น — ไม่ใส่ = ไม่เก็บแถวค้างใน outbox
const bridgeOn = () => /(^|,)\s*bridge=/.test(process.env.PEER_URLS || '');

// เขียนใน transaction เดียวกับข้อมูล: 1 แถวต่อปลายทาง, event id เดียวกันทุกปลายทาง (ปลายทางใช้กันทำซ้ำ)
export async function enqueue(tx: Tx, type: string, payload: unknown): Promise<string> {
  const eventId = randomUUID();
  const targets = (SUBSCRIBERS[type] || []).filter((t) => t !== 'bridge' || bridgeOn());
  for (const target of targets) {
    // แถวละ id ของตัวเอง; payload.eventId เหมือนกันทุกปลายทาง — ปลายทางใช้กันประมวลผลซ้ำ
    await (tx as any).outbox.create({ data: { eventId: randomUUID(), type, target, payload: { eventId, ...(payload as object) } } });
  }
  return eventId;
}

// ส่งเหตุการณ์ที่ค้าง ทุก 3 วินาที — ส่งไม่สำเร็จลองใหม่ (เว้นนานขึ้นตามจำนวนครั้ง)
@Injectable()
export class OutboxDispatcher implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;
  private busy = false;
  private log = new Logger('Outbox');

  constructor(private prisma: PrismaService, private config: ServiceConfig) {}

  onModuleInit() {
    if (process.env.OUTBOX_DISABLED === 'true') return;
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
      const rows = await this.prisma.outbox.findMany({ where: { sentAt: null, attempts: { lt: 50 } }, orderBy: { id: 'asc' }, take: 50 });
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
