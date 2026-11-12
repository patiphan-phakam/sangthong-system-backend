import { monthRange, promoAnalysis, promoEffect } from './promo-calc';

describe('monthRange', () => {
  it('ข้ามปี', () => expect(monthRange('2025-11', '2026-02')).toEqual(['2025-11', '2025-12', '2026-01', '2026-02']));
});

describe('promoEffect', () => {
  const months = ['2026-01', '2026-02', '2026-03', '2026-04'];
  const sales = [
    { proId: 'A', month: '2026-01', amount: 100 },
    { proId: 'A', month: '2026-02', amount: 100 },
    { proId: 'A', month: '2026-03', amount: 180 }, // เดือนที่มีโปร
    { proId: 'A', month: '2026-04', amount: 100 },
    { proId: 'B', month: '2026-03', amount: 50 }, // ไม่อยู่ในโปร
  ];
  const promo = { id: '1', no: 'PRM-1', name: 'ซื้อ 10 แถม 1', start: '2026-03-05', end: '2026-03-31', products: ['A'] as string[] };

  it('เดือนที่มีโปร: ยอดสินค้าในโปรเทียบเฉลี่ยเดือนที่ไม่มีโปร', () => {
    const r = promoEffect(months, sales, [promo]);
    expect(r[2]).toMatchObject({ month: '2026-03', promoAmount: 180, normalAmount: 100, lift: 80, liftPct: 80 });
    expect(r[0]).toMatchObject({ promoAmount: 0, promos: [] });
  });

  it('โปรทุกสินค้า (any) นับทุกสินค้าที่ขาย', () => {
    const r = promoEffect(months, sales, [{ ...promo, products: 'all' }]);
    expect(r[2].promoAmount).toBe(230);
  });
});

describe('promoAnalysis', () => {
  const byMonth: Record<string, { amount: number; qtyBase: number }> = {
    '2025-03': { amount: 90, qtyBase: 9 },
    '2025-12': { amount: 100, qtyBase: 10 }, '2026-01': { amount: 100, qtyBase: 10 }, '2026-02': { amount: 100, qtyBase: 10 },
    '2026-03': { amount: 130, qtyBase: 13 }, '2026-04': { amount: 80, qtyBase: 8 },
  };
  const base = { startDate: '2026-03-01', endDate: '2026-03-31', byMonth, baselineMonths: 3, growthPct: 10 };

  it('ยอดโตเกินเกณฑ์ → ไปต่อ, เห็นยอดตกหลังจบโปร', () => {
    const r = promoAnalysis({ ...base, today: '2026-05-10' }); // หลังโปรที่จบแล้ว = เม.ย. เดือนเดียว
    expect(r).toMatchObject({ baselineAvg: 100, duringAvg: 130, growthPct: 30, verdict: 'go', afterDropPct: -20, extraSales: 30 });
    expect(r.series.find((s) => s.month === '2026-03')).toMatchObject({ phase: 'during', lastYear: 90 });
  });

  it('เดือนโปรยังไม่จบ → ยังประเมินไม่ได้', () => {
    expect(promoAnalysis({ ...base, today: '2026-03-20' }).verdict).toBe('too_early');
  });

  it('ยอดไม่โต → ควรปิด/ปรับ', () => {
    const r = promoAnalysis({ ...base, byMonth: { ...byMonth, '2026-03': { amount: 95, qtyBase: 9 } }, today: '2026-05-01' });
    expect(r.verdict).toBe('stop');
  });
});
