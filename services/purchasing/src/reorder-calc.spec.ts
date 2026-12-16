import { DEFAULT_CONFIG, lastMonths, reorderCalc } from './reorder-calc';

const now = new Date('2026-11-12T03:00:00Z');
// ขาย 600 หน่วยย่อย/เดือน ทุกเดือนในปีนี้, ปีก่อน 500/เดือน
const monthly: Record<string, number> = {};
for (const m of lastMonths(24, now)) monthly[m] = m.startsWith('2026') || m === '2025-11' || m === '2025-12' ? 600 : 500;

describe('จุดสั่งซื้อ', () => {
  it('เดือนย้อนหลังไม่รวมเดือนปัจจุบัน', () => {
    expect(lastMonths(3, now)).toEqual(['2026-08', '2026-09', '2026-10']);
  });
  it('ROP = เฉลี่ย 6 เดือน × 0.5; ถึงจุดเมื่อขายได้ ≤ ROP', () => {
    const r = reorderCalc({ monthly, sellable: 300, onOrder: 0, purchaseUnitNum: 100, now });
    expect(r.avgMonthly).toBe(600);
    expect(r.rop).toBe(300);
    expect(r.atRop).toBe(true);
    expect(r.alert).toBe('reorder');
  });
  it('จำนวนแนะนำปัดขึ้นเป็นหน่วยซื้อ และไม่หักค้างรับ', () => {
    const r = reorderCalc({ monthly, sellable: 250, onOrder: 1000, purchaseUnitNum: 100, coverMonths: 2, now });
    expect(r.suggestedBase).toBe(1000); // 1200 − 250 = 950 → 1000
    expect(r.suggestedUnits).toBe(10);
    expect(r.onOrder).toBe(1000);
  });
  it('สต๊อกติดลบถือเป็น 0; คาดว่าหมด', () => {
    const r = reorderCalc({ monthly, sellable: -40, onOrder: 0, purchaseUnitNum: 1, now });
    expect(r.sellable).toBe(0);
    expect(r.daysLeft).toBe(0);
    const r2 = reorderCalc({ monthly, sellable: 600, onOrder: 0, purchaseUnitNum: 1, now });
    expect(r2.daysLeft).toBe(30); // 3600 ÷ 184 วัน (พ.ค.–ต.ค.)
  });
  it('มี PO อนุมัติแล้ว: พักแจ้ง 3 วัน แล้วให้ตามผู้แทน', () => {
    const base = { monthly, sellable: 100, onOrder: 500, purchaseUnitNum: 1, now };
    expect(reorderCalc({ ...base, approvedPoAt: new Date('2026-11-11T00:00:00Z') }).alert).toBe('paused');
    expect(reorderCalc({ ...base, approvedPoAt: new Date('2026-11-05T00:00:00Z') }).alert).toBe('follow_up');
  });
  it('แนวโน้ม 3 เดือนล่าสุดเทียบปีก่อน: +20% = ขึ้น', () => {
    const r = reorderCalc({ monthly, sellable: 5000, onOrder: 0, purchaseUnitNum: 1, now });
    expect(r.trendPct).toBe(20);
    expect(r.trend).toBe('up');
    expect(r.atRop).toBe(false);
    expect(r.months12).toHaveLength(12);
  });
  const cfg = (o: Partial<typeof DEFAULT_CONFIG>) => ({ ...DEFAULT_CONFIG, ...o });
  it('แนะนำ = ให้สต๊อกที่มี + ที่สั่ง พอขาย 1.1 เดือน; มีพอแล้วไม่แนะนำ', () => {
    const u = (sellable: number, config = DEFAULT_CONFIG) => reorderCalc({ monthly, sellable, onOrder: 0, purchaseUnitNum: 10, config, now }).suggestedUnits;
    expect([u(0), u(300), u(659), u(660), u(5000)]).toEqual([66, 36, 1, 0, 0]);
    expect(u(300, cfg({ coverMonths: 2 }))).toBe(90);
  });
  it('ระดับเตือนสต๊อก: หมด / ระดับที่ตั้งเอง / ปกติ / ของเยอะ', () => {
    const st = (sellable: number, config = DEFAULT_CONFIG) => reorderCalc({ monthly, sellable, onOrder: 9999, purchaseUnitNum: 1, config, now }).status;
    expect([0, 1, 240, 241, 5000].map((x) => st(x))).toEqual(['out', 'low:0', 'low:0', 'ok', 'over']);
    const two = cfg({ levels: [{ name: 'ใกล้หมด', pct: 40, color: '#fa8c16' }, { name: 'วิกฤต', pct: 10, color: '#cf1322' }] });
    expect([60, 61, 241].map((x) => st(x, two))).toEqual(['low:0', 'low:1', 'ok']);
    expect(reorderCalc({ monthly: {}, sellable: 5, onOrder: 0, purchaseUnitNum: 1, now }).status).toBe('no_sales');
  });
  it('เหลือขายกี่วัน: เลือกจำนวนเดือนและตัวหารได้', () => {
    const m = { ...monthly, '2026-10': 310 };
    const d = (o: Partial<typeof DEFAULT_CONFIG>) => reorderCalc({ monthly: m, sellable: 100, onOrder: 0, purchaseUnitNum: 1, config: cfg(o), now }).daysLeft;
    expect(d({ daysMonths: 1 })).toBe(10); // ต.ค. 310 ÷ 31 วัน = 10/วัน
    expect(d({ daysMonths: 1, daysDivisor: 10 })).toBe(3); // 31/วัน
  });
  it('ไม่มียอดปีก่อน → เทียบ 3 เดือนก่อนหน้า', () => {
    const m: Record<string, number> = {};
    lastMonths(6, now).forEach((k, i) => (m[k] = i < 3 ? 100 : 150));
    const r = reorderCalc({ monthly: m, sellable: 0, onOrder: 0, purchaseUnitNum: 1, now });
    expect([r.trendPct, r.recentPct]).toEqual([null, 50]);
  });
  it('ไม่มียอดขาย → ไม่ถึงจุดสั่งซื้อ ไม่แนะนำ', () => {
    const r = reorderCalc({ monthly: {}, sellable: 0, onOrder: 0, purchaseUnitNum: 10, now });
    expect(r.atRop).toBe(false);
    expect(r.suggestedBase).toBe(0);
    expect(r.daysLeft).toBeNull();
  });
});
