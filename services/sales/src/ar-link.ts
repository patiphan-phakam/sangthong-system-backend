// ขายเชื่อหน้าร้าน (VAL-0021 R20-P3, AR-DESIGN-v1 §5): ถามลูกหนี้ (finance) ก่อนรับชำระแบบลงบัญชี
// - ตรวจเครดิต: ไม่มีเครดิต = ห้าม · ค้างเกินกำหนด/เกินวงเงิน/ถูกพัก = ต้องมีการอนุมัติที่ใช้ได้ (ขอจากหน้าขาย → กระดิ่งผู้อนุมัติ)
// - ตั้งหนี้: เหตุการณ์ ar.invoice ผ่าน outbox (source pos, sourceRef = id บิล) · ยกเลิกบิล = ar.invoice.void · รับคืน = ar.credit (pos_return)
import { BadRequestException, Injectable } from '@nestjs/common';
import { ServiceConfig } from './config';

export const AR_SOURCE = 'pos', AR_RETURN_SOURCE = 'pos_return';
export const thDate = (d: Date) => new Date(d.getTime() + 7 * 3600e3).toISOString().slice(0, 10);

@Injectable()
export class ArLink {
  constructor(private config: ServiceConfig) {}

  get target() {
    return this.config.arTarget;
  }

  get enabled() {
    return !!this.config.peers[this.config.arTarget];
  }

  private async call(path: string, body: unknown): Promise<any> {
    if (!this.enabled) throw new BadRequestException(`ยังไม่ได้เชื่อมระบบลูกหนี้ (${this.config.arTarget} ใน PEER_URLS) — ขายเชื่อไม่ได้`);
    let r: Response;
    try {
      r = await fetch(`${this.config.peers[this.config.arTarget]}/api/${this.config.arTarget}/${path}`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-internal-key': this.config.internalKey }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000),
      });
    } catch (e: any) {
      throw new BadRequestException(`ติดต่อระบบลูกหนี้ไม่ได้ — ขายเชื่อไม่ได้ตอนนี้ (${String(e?.message || e).slice(0, 120)})`);
    }
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok) throw new BadRequestException(`ระบบลูกหนี้: ${j?.message || r.status}`);
    return j;
  }

  check(customerId: string, amount: number) {
    return this.call('internal/credit-check', { customerId, amount });
  }

  request(customerId: string, amount: number, by: string, note: string | null, sourceRef: string | null) {
    return this.call('internal/credit-requests', { customerId, amount, by, note, source: 'pos', sourceRef });
  }

  // ยอดที่ตัด/ใช้ไปแล้วของบิลหรือเครดิต — ก่อนยกเลิกบิลขายเชื่อ/ใบรับคืน
  used(source: string, sourceRef: string): Promise<{ found: boolean; used: number; status?: string }> {
    return this.call('internal/ar-credit-used', { source, sourceRef });
  }
}

// ตรวจผลจากลูกหนี้ → ข้อความที่หน้าขายแสดง (ขายเชื่อไม่ได้)
export function creditBlock(st: any): string | null {
  if (st.ok) return null;
  if (!st.eligible) return `ขายเชื่อไม่ได้: ${st.customer?.name || 'ลูกค้า'} ไม่มีเครดิต`;
  const why = (st.problems || []).filter((p: any) => p.approvable).map((p: any) => p.text).join(' · ');
  return `ขายเชื่อต้องได้รับอนุมัติ: ${why}${st.pending ? ' (มีคำขอรออนุมัติอยู่)' : ''}`;
}
