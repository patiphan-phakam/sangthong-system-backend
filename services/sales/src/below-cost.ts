// ล็อกราคาต่ำกว่าทุน (SRC-0120 — ผู้ใช้เลือก 2026-12-25): คีย์ราคา/ส่วนลดจนต่ำกว่าต้นทุนเฉลี่ยไม่ได้
// ยกเว้นผู้ขายมีสิทธิ์ sale.below_cost เอง หรือผู้มีสิทธิ์ "ปลดล็อก" ที่เครื่อง (ล็อกอินยืนยัน → ได้ ticket อายุสั้น ใช้กับบิลนั้น)
// ราคาตามระดับที่ตั้งไว้ในข้อมูลหลักแล้วต่ำกว่าทุน = ไม่ล็อก (แค่เตือนเหมือนเดิม) — ล็อกเฉพาะที่คนคีย์ลง
import { BadRequestException, Injectable } from '@nestjs/common';
import { createHmac } from 'crypto';
import { Actor, can, verifyHs256 } from './common/auth';
import { PermissionStore } from './common/permissions';
import { ServiceConfig } from './config';

export const BELOW_COST_PERM = 'sale.below_cost';
const TTL_SEC = 10 * 60;

// บรรทัดที่ติดล็อก: ต่ำกว่าทุน + คนคีย์ราคาเอง/ให้ส่วนลด (ไม่นับของแถม) · skip = บรรทัดเดิมที่ไม่ได้แก้ (แก้ไขบิล)
export function lockedLines(q: any, skip?: (l: any) => boolean): any[] {
  return (q?.lines || []).filter((l: any) => l.belowCost && l.lineType !== 'free_gift' && (l.manualPrice || Number(l.discountPerUnit) > 0) && !skip?.(l));
}

@Injectable()
export class BelowCost {
  constructor(private config: ServiceConfig, private store: PermissionStore) {}

  // ผู้มีสิทธิ์ล็อกอินที่เครื่องแล้วเรียกด้วย token ของตัวเอง → ticket (ไม่ใช่ token ล็อกอิน ใช้เรียก API อื่นไม่ได้)
  issue(a: Actor) {
    if (!can(a, BELOW_COST_PERM)) throw new BadRequestException(`${a.username} ไม่มีสิทธิ์ "ขายต่ำกว่าทุน / ปลดล็อกราคา"`);
    const exp = Math.floor(Date.now() / 1000) + TTL_SEC;
    const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const head = `${enc({ alg: 'HS256', typ: 'JWT' })}.${enc({ purpose: 'below_cost', by: a.username, exp })}`;
    const sig = createHmac('sha256', this.config.jwtSecret).update(head).digest('base64url');
    return { ticket: `${head}.${sig}`, by: a.username, expiresAt: new Date(exp * 1000).toISOString() };
  }

  // ใครอนุญาต: ผู้ขายเอง (มีสิทธิ์) หรือเจ้าของ ticket ที่ยังมีสิทธิ์อยู่ · ไม่มี = null
  async approver(a: Actor, ticket?: unknown): Promise<string | null> {
    if (can(a, BELOW_COST_PERM)) return a.username;
    if (typeof ticket !== 'string' || !ticket) return null;
    const p = verifyHs256(ticket, this.config.jwtSecret);
    if (!p || p.purpose !== 'below_cost' || typeof p.by !== 'string') throw new BadRequestException('การปลดล็อกราคาหมดอายุหรือไม่ถูกต้อง — ให้ผู้มีสิทธิ์ยืนยันใหม่');
    const x = await this.store.actorFor(p.by);
    if (!x.permissions.includes(BELOW_COST_PERM)) throw new BadRequestException(`${p.by} ไม่มีสิทธิ์ "ขายต่ำกว่าทุน / ปลดล็อกราคา" แล้ว`);
    return p.by;
  }

  async assert(a: Actor, q: any, ticket?: unknown, skip?: (l: any) => boolean): Promise<string | null> {
    const bad = lockedLines(q, skip);
    if (!bad.length) return null;
    const by = await this.approver(a, ticket);
    if (!by) throw new BadRequestException(`รายการที่ ${bad[0].idx + 1} (${bad[0].name}): ราคาต่ำกว่าทุน — คีย์ไม่ได้ ต้องให้ผู้มีสิทธิ์ปลดล็อก`);
    return by;
  }
}
