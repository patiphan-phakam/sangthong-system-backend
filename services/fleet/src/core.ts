import { Injectable, Logger } from '@nestjs/common';
import { createHmac } from 'crypto';
import { ServiceConfig } from './config';

// เรียก core (ผ่าน PEER_URLS core=http://127.0.0.1:4000) ด้วย token ของ service เอง (HS256 ลงชื่อด้วย CORE_JWT_SECRET แบบเดียวกับที่ core ออก)
// อ่าน: GET /api/report/fleet-feed · เขียนกลับรถ: POST /api/car, PATCH /api/car/:carId (ชื่อ ทะเบียน ยี่ห้อ รุ่น ไมล์ สถานะ)
@Injectable()
export class CoreClient {
  private log = new Logger('Core');
  constructor(private config: ServiceConfig) {}

  get base() {
    return this.config.peers.core || '';
  }

  private token() {
    const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const h = b64({ alg: 'HS256', typ: 'JWT' });
    const p = b64({ userId: 'svc-fleet', username: 'svc-fleet', exp: Math.floor(Date.now() / 1000) + 300 });
    return `${h}.${p}.${createHmac('sha256', this.config.jwtSecret).update(`${h}.${p}`).digest('base64url')}`;
  }

  async call<T = any>(method: string, path: string, body?: unknown): Promise<T> {
    if (!this.base) throw new Error('ไม่ได้ตั้ง core ใน PEER_URLS');
    const res = await fetch(`${this.base}/api${path}`, {
      method,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${this.token()}` },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`core ${method} ${path} → HTTP ${res.status} ${text.slice(0, 200)}`);
    return text ? JSON.parse(text) : (null as any);
  }

  feed<T = any>(part: string, q: Record<string, string> = {}) {
    return this.call<T>('GET', `/report/fleet-feed?${new URLSearchParams({ part, ...q })}`);
  }

  // สถานะใน core เป็น boolean: ใช้งาน = true, ซ่อม/พัก/ขายแล้ว = false (หน้าขึ้นรถเลือกไม่ได้)
  carPayload(v: { name: string; registration?: string | null; brand?: string | null; model?: string | null; mileage?: number; status: string }) {
    return {
      carName: v.name,
      carRegistration: v.registration ?? null,
      carBrand: v.brand ?? null,
      carModel: v.model ?? null,
      carMileage: v.mileage ?? 0,
      status: v.status === 'active',
    };
  }
}
