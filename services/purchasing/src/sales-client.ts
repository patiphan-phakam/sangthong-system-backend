// ข้อมูลของแถมที่แจกจริงจาก sales (internal) — ไม่มี sales= ใน PEER_URLS = null (หน้าเว็บแจ้งว่ายังไม่เชื่อมระบบขาย)
import { ServiceUnavailableException } from '@nestjs/common';
import { ServiceConfig } from './config';

export async function salesPost<T = any>(config: ServiceConfig, path: string, body: unknown, optional = false): Promise<T | null> {
  const base = config.peers.sales;
  if (!base) {
    if (optional) return null;
    throw new ServiceUnavailableException('ยังไม่ได้เชื่อมระบบขาย (PEER_URLS ไม่มี sales=)');
  }
  const res = await fetch(`${base}/api/sales/internal/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-internal-key': config.internalKey },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new ServiceUnavailableException(`ระบบขายตอบ HTTP ${res.status}`);
  return res.json() as Promise<T>;
}
