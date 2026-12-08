// จุดสั่งซื้อ / จำนวนแนะนำ / คาดการณ์ (spec po-receiving 3.1–3.7, 7.2) — ไม่แตะฐานข้อมูล
export const DEFAULT_ROP_FACTOR = 0.5;
export const DEFAULT_COVER_MONTHS = 1;
export const DAYS_PER_MONTH = 30.4;
export const PAUSE_DAYS = 3; // พักแจ้งหลังอนุมัติ PO (3.4)

// เดือนย้อนหลัง n เดือนเต็ม (ไม่รวมเดือนปัจจุบัน) — คืน YYYY-MM จากเก่าไปใหม่
export function lastMonths(n: number, now = new Date()): string[] {
  const out: string[] = [];
  for (let i = n; i >= 1; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    out.push(d.toISOString().slice(0, 7));
  }
  return out;
}

export interface ReorderInput {
  monthly: Record<string, number>; // YYYY-MM → หน่วยย่อย
  sellable: number; // สต๊อกที่ขายได้ (ติดลบ = 0)
  onOrder: number; // ค้างรับใน PO (แสดงเท่านั้น ไม่หัก — VAL-0004 Y-05)
  purchaseUnitNum: number; // ขนาดหน่วยซื้อ
  ropFactor?: number | null;
  coverMonths?: number | null;
  approvedPoAt?: Date | null; // วันอนุมัติ PO ล่าสุดที่ยังค้างรับ
  now?: Date;
}

export function reorderCalc(i: ReorderInput) {
  const now = i.now || new Date();
  const six = lastMonths(6, now);
  const twelve = lastMonths(12, now);
  const sales6 = six.reduce((s, m) => s + (i.monthly[m] || 0), 0);
  const avgMonthly = sales6 / 6;
  const factor = i.ropFactor ?? DEFAULT_ROP_FACTOR;
  const cover = i.coverMonths ?? DEFAULT_COVER_MONTHS;
  const rop = avgMonthly * factor;
  const sellable = Math.max(0, i.sellable);
  const unit = Math.max(1, i.purchaseUnitNum);
  const need = avgMonthly * cover - sellable;
  const suggested = need > 0 ? Math.ceil(need / unit) * unit : 0;
  const perDay = avgMonthly / DAYS_PER_MONTH;
  const daysLeft = perDay > 0 ? Math.floor(sellable / perDay) : null;
  const atRop = avgMonthly > 0 && sellable <= rop;
  // 3.4: มี PO อนุมัติแล้ว → พักแจ้ง 3 วัน; เกินแล้วของยังไม่ครบ → แจ้งให้ตามผู้แทน
  let alert: 'none' | 'reorder' | 'paused' | 'follow_up' = atRop ? 'reorder' : 'none';
  if (atRop && i.approvedPoAt) {
    const days = (now.getTime() - i.approvedPoAt.getTime()) / 864e5;
    alert = days < PAUSE_DAYS ? 'paused' : 'follow_up';
  }
  // แนวโน้ม: 3 เดือนล่าสุด เทียบ 3 เดือนเดียวกันปีก่อน (▲ ≥ +10%, ▼ ≤ −10%)
  const last3 = lastMonths(3, now);
  const prev3 = last3.map((m) => `${Number(m.slice(0, 4)) - 1}${m.slice(4)}`);
  const a = last3.reduce((s, m) => s + (i.monthly[m] || 0), 0);
  const b = prev3.reduce((s, m) => s + (i.monthly[m] || 0), 0);
  const trendPct = b > 0 ? Math.round(((a - b) / b) * 1000) / 10 : null;
  const trend = trendPct === null ? null : trendPct >= 10 ? 'up' : trendPct <= -10 ? 'down' : 'flat';
  return {
    sales6,
    avgMonthly: Math.round(avgMonthly * 100) / 100,
    rop: Math.round(rop * 100) / 100,
    ropFactor: factor,
    coverMonths: cover,
    sellable,
    onOrder: i.onOrder,
    atRop,
    alert,
    suggestedBase: suggested,
    suggestedUnits: suggested / unit,
    daysLeft,
    runOutDate: daysLeft === null ? null : new Date(now.getTime() + daysLeft * 864e5).toISOString().slice(0, 10),
    // สั่งตามจำนวนแนะนำแล้วพอขายกี่เดือน (ไม่นับค้างรับ)
    coverAfter: avgMonthly > 0 ? Math.round(((sellable + suggested) / avgMonthly) * 10) / 10 : null,
    trend,
    trendPct,
    months12: twelve.map((m) => ({ month: m, qtyBase: i.monthly[m] || 0 })),
  };
}
