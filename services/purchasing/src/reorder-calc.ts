// จุดสั่งซื้อ / จำนวนแนะนำ / คาดการณ์ (spec po-receiving 3.1–3.7, 7.2) — ไม่แตะฐานข้อมูล
export const DEFAULT_ROP_FACTOR = 0.5;
export const DEFAULT_COVER_MONTHS = 1.1; // สต๊อกที่มี + ที่จะสั่ง ต้องพอขายกี่เดือน (ตั้งรวมที่หน้าจุดสั่งซื้อ / รายสินค้าได้)
export const OVER_DAYS = 90; // ของเยอะ = พอขายเกิน 90 วัน (DIO)
export const PAUSE_DAYS = 3; // พักแจ้งหลังอนุมัติ PO (3.4)

// ระดับเตือนสต๊อก (ตั้งเองได้กี่ระดับก็ได้): เหลือ ≤ pct% ของยอดขายเฉลี่ย/เดือน → แสดงชื่อ + สีของระดับนั้น
export interface StockLevel {
  name: string;
  pct: number;
  color: string;
}
export interface ReorderConfig {
  coverMonths: number;
  levels: StockLevel[];
  daysMonths: number; // "เหลือขายอีกกี่วัน" ใช้ยอดขายกี่เดือนเต็มล่าสุด
  daysDivisor: number | null; // หารด้วยกี่วันต่อเดือน (null = จำนวนวันจริงของเดือนนั้น ๆ)
}
export const DEFAULT_CONFIG: ReorderConfig = { coverMonths: DEFAULT_COVER_MONTHS, levels: [{ name: 'ใกล้หมด', pct: 40, color: '#fa8c16' }], daysMonths: 6, daysDivisor: null };

// out = เหลือ 0 · low:<ลำดับ> = เข้าระดับเตือน (ลำดับตาม pct จากน้อยไปมาก) · over = พอขายเกิน 90 วัน · no_sales = มีของแต่ไม่มียอดขาย
export type StockStatus = 'out' | `low:${number}` | 'ok' | 'over' | 'no_sales';
export const sortLevels = (l: StockLevel[]) => [...l].sort((a, b) => a.pct - b.pct);

const daysIn = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();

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
  config?: ReorderConfig;
}

export function reorderCalc(i: ReorderInput) {
  const now = i.now || new Date();
  const cfg = i.config || DEFAULT_CONFIG;
  const six = lastMonths(6, now);
  const twelve = lastMonths(12, now);
  const sales6 = six.reduce((s, m) => s + (i.monthly[m] || 0), 0);
  const avgMonthly = sales6 / 6;
  const factor = i.ropFactor ?? DEFAULT_ROP_FACTOR;
  const cover = i.coverMonths ?? cfg.coverMonths;
  const rop = avgMonthly * factor;
  const sellable = Math.max(0, i.sellable);
  const unit = Math.max(1, i.purchaseUnitNum);
  // สต๊อกที่มี + ที่จะสั่ง = พอขาย cover เดือน — มีพออยู่แล้ว = ไม่แนะนำ (0)
  const need = avgMonthly * cover - sellable;
  const suggested = need > 0 ? Math.ceil(need / unit - 1e-9) * unit : 0;
  // ขาย/วัน = ยอดขายเดือนเต็ม ÷ จำนวนวันของเดือนนั้น (ใช้กี่เดือน และหารกี่วัน ตั้งได้)
  const dm = lastMonths(cfg.daysMonths, now);
  const perDay = dm.reduce((s, m) => s + (i.monthly[m] || 0), 0) / dm.reduce((s, m) => s + (cfg.daysDivisor || daysIn(m)), 0);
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
  // 3 เดือนล่าสุด เทียบ 3 เดือนก่อนหน้า — ใช้แทนเมื่อไม่มียอดปีก่อน
  const before3 = six.slice(0, 3).reduce((s, m) => s + (i.monthly[m] || 0), 0);
  const recentPct = before3 > 0 ? Math.round(((a - before3) / before3) * 1000) / 10 : null;
  const levels = sortLevels(cfg.levels);
  const stockPct = avgMonthly > 0 ? Math.round((sellable / avgMonthly) * 1000) / 10 : null;
  const lv = stockPct === null ? -1 : levels.findIndex((l) => (sellable / avgMonthly) * 100 <= l.pct);
  const status: StockStatus = sellable <= 0 ? 'out' : avgMonthly <= 0 ? 'no_sales' : lv >= 0 ? `low:${lv}` : daysLeft !== null && daysLeft > OVER_DAYS ? 'over' : 'ok';
  return {
    status,
    avgDaily: Math.round(perDay * 100) / 100,
    stockPct, // สต๊อกเหลือกี่ % ของยอดขายเฉลี่ย/เดือน
    recentPct,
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
