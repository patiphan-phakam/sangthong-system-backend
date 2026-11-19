// สต๊อกจาก inventory (internal) — ใช้ในลิงก์ผู้แทนดูสถานะสต๊อก
import { ServiceConfig } from './config';

export async function fetchStock(config: ServiceConfig, proIds: string[]): Promise<Record<string, { sellable: number; total: number }>> {
  const base = config.peers.inventory;
  if (!base || !proIds.length) return {};
  const res = await fetch(`${base}/api/inventory/internal/stock-summary`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-internal-key': config.internalKey },
    body: JSON.stringify({ proIds }),
  });
  if (!res.ok) throw new Error(`inventory stock-summary HTTP ${res.status}`);
  return res.json();
}
