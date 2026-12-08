import { lastMonths, reorderCalc } from './reorder-calc';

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
    expect(r2.daysLeft).toBe(30);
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
  it('ไม่มียอดขาย → ไม่ถึงจุดสั่งซื้อ ไม่แนะนำ', () => {
    const r = reorderCalc({ monthly: {}, sellable: 0, onOrder: 0, purchaseUnitNum: 10, now });
    expect(r.atRop).toBe(false);
    expect(r.suggestedBase).toBe(0);
    expect(r.daysLeft).toBeNull();
  });
});
