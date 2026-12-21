// เชื่อม purchasing: ขอลิงก์ session ของเซลล์ (อายุ 12 ชม., เก็บในหน่วยความจำเท่านั้น) แล้วเรียก public/rep* แทนผู้แทน
// กฎทุกข้อของหน้าผู้แทน (ขอบเขตแผนก/แผนกย่อย, ต้องรับทราบของคืน, จำกัดจำนวน) อยู่ที่ purchasing ที่เดียว
import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ServiceConfig } from './config';

export type Purpose = 'po' | 'deals';
// ชนิดหน้า (path แรกของ public) → ชนิดลิงก์
export const KIND_PURPOSE: Record<string, Purpose> = { rep: 'po', 'rep-deals': 'deals', 'rep-returns': 'po', 'rep-proposals': 'po', 'rep-files': 'po' };

@Injectable()
export class Purchasing {
  private cache = new Map<string, { token: string; exp: number }>();
  constructor(private config: ServiceConfig) {}

  get base(): string {
    const b = this.config.peers.purchasing;
    if (!b) throw new ServiceUnavailableException('ยังไม่ได้ตั้งระบบจัดซื้อ (PEER_URLS purchasing=)');
    return `${b}/api/purchasing`;
  }

  async internal<T = any>(path: string, body: unknown): Promise<T> {
    const r = await fetch(`${this.base}/internal/${path}`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-internal-key': this.config.internalKey }, body: JSON.stringify(body), signal: AbortSignal.timeout(8000),
    }).catch(() => null);
    if (!r) throw new ServiceUnavailableException('ติดต่อระบบจัดซื้อไม่ได้');
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new ServiceUnavailableException(j?.message || `ระบบจัดซื้อตอบ ${r.status}`), { status: r.status });
    return j as T;
  }

  async token(repId: string, purpose: Purpose, fresh = false): Promise<string> {
    const k = `${repId}:${purpose}`;
    const c = this.cache.get(k);
    if (!fresh && c && c.exp - Date.now() > 10 * 60_000) return c.token;
    const s = await this.internal<{ token: string; expiresAt: string }>('rep-sessions', { repId, purpose, hours: 12 });
    this.cache.set(k, { token: s.token, exp: new Date(s.expiresAt).getTime() });
    return s.token;
  }
  drop(repId: string) {
    for (const p of ['po', 'deals']) this.cache.delete(`${repId}:${p}`);
  }

  // เรียก public/<kind>/<token>/<rest> — ลิงก์ใช้ไม่ได้ (403 ลิงก์) = ขอใหม่ 1 ครั้ง
  async call(repId: string, kind: string, rest: string, init: { method?: string; headers?: Record<string, string>; body?: any; duplex?: string } = {}): Promise<Response> {
    const purpose = KIND_PURPOSE[kind];
    for (let attempt = 0; attempt < 2; attempt++) {
      const t = await this.token(repId, purpose, attempt > 0);
      const r = await fetch(`${this.base}/public/${kind}/${t}${rest}`, { ...(init as any), signal: AbortSignal.timeout(20000) }).catch(() => null);
      if (!r) throw new ServiceUnavailableException('ติดต่อระบบจัดซื้อไม่ได้');
      if (r.status === 403 && attempt === 0 && (!init.body || typeof init.body === 'string')) {
        const txt = await r.clone().text();
        if (txt.includes('ลิงก์')) continue;
      }
      return r;
    }
    throw new ServiceUnavailableException('ติดต่อระบบจัดซื้อไม่ได้');
  }

  async json<T = any>(repId: string, kind: string, rest = ''): Promise<T | null> {
    try {
      const r = await this.call(repId, kind, rest);
      return r.ok ? ((await r.json()) as T) : null;
    } catch {
      return null;
    }
  }
}
