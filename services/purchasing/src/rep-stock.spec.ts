import { stockStatus } from './rep-stock.controller';

describe('สถานะสต๊อกที่ผู้แทนเห็น', () => {
  it('ไม่รู้สต๊อก (inventory ตอบไม่ได้) → unknown ไม่ใช่ "หมด"', () => {
    expect(stockStatus({ stockKnown: false, sellable: 0, avgMonthly: 100, atRop: true })).toBe('unknown');
  });
  it('ขายได้ 0 → หมด', () => {
    expect(stockStatus({ stockKnown: true, sellable: 0, avgMonthly: 100, atRop: true })).toBe('out');
  });
  it('ถึงจุดสั่งซื้อ → ใกล้หมด · ยังเกินจุดสั่งซื้อ → พอ', () => {
    expect(stockStatus({ stockKnown: true, sellable: 30, avgMonthly: 100, atRop: true })).toBe('low');
    expect(stockStatus({ stockKnown: true, sellable: 300, avgMonthly: 100, atRop: false })).toBe('ok');
  });
  it('มีสต๊อกแต่ไม่มียอดขาย → no_sales', () => {
    expect(stockStatus({ stockKnown: true, sellable: 50, avgMonthly: 0, atRop: false })).toBe('no_sales');
  });
});
