import { addShares, checkRate, emptyTotals, lineShares, overlaps, pickRates, RateRow } from './commission';

const R = (o: Partial<RateRow>): RateRow => ({ id: 'r', productId: 'p1', unitName: 'กล่อง', factor: 10, amount: 20, kind: 'shop', supplierId: null, sellerPct: 100, startDate: '2027-01-01', endDate: null, ...o });

describe('ค่าเชียร์', () => {
  it('หน่วยตรงใช้อัตราหน่วยนั้น · หน่วยอื่นคิดตามสัดส่วนจากหน่วยเล็กสุด', () => {
    const rates = [R({ id: 'box', factor: 10, amount: 20 }), R({ id: 'strip', unitName: 'แผง', factor: 1, amount: 1.5 })];
    expect(pickRates(rates, 'p1', 10, '2027-01-05').map((r) => r.id)).toEqual(['box']);
    expect(pickRates(rates, 'p1', 1, '2027-01-05').map((r) => r.id)).toEqual(['strip']);
    // ลัง (100) ไม่มีอัตรา → ใช้แผง × 100
    const [s] = lineShares(rates, { productId: 'p1', factor: 100, qtyBase: 200, day: '2027-01-05' });
    expect(s).toMatchObject({ rateId: 'strip', total: 300, seller: 300, shop: 0 });
  });

  it('ช่วงวัน: ก่อนเริ่ม/หลังวันสิ้นสุด ไม่ได้ · วันสุดท้ายยังได้', () => {
    const rates = [R({ endDate: '2027-01-31' })];
    expect(pickRates(rates, 'p1', 10, '2026-12-31')).toHaveLength(0);
    expect(pickRates(rates, 'p1', 10, '2027-01-31')).toHaveLength(1);
    expect(pickRates(rates, 'p1', 10, '2027-02-01')).toHaveLength(0);
  });

  it('ร้าน + ผู้แทนได้พร้อมกัน · ผู้แทนแบ่งคนขายตาม %', () => {
    const rates = [R({ id: 's' }), R({ id: 'rep', kind: 'rep', supplierId: 'v1', amount: 30, sellerPct: 60 })];
    const shares = lineShares(rates, { productId: 'p1', factor: 10, qtyBase: 20, day: '2027-01-05' });
    expect(shares.map((x) => [x.rateId, x.total, x.seller, x.shop])).toEqual([['rep', 60, 36, 24], ['s', 40, 40, 0]]);
    const t = addShares(emptyTotals(), shares, false);
    expect(t).toEqual({ shop: 40, repSeller: 36, repShop: 24, returnSeller: 0, net: 76 });
  });

  it('รับคืน = หักคืนส่วนคนขาย', () => {
    const rates = [R({})];
    const t = emptyTotals();
    addShares(t, lineShares(rates, { productId: 'p1', factor: 10, qtyBase: 30, day: '2027-01-05' }), false);
    addShares(t, lineShares(rates, { productId: 'p1', factor: 1, qtyBase: 5, day: '2027-01-05' }, -1), true);
    expect(t).toEqual({ shop: 60, repSeller: 0, repShop: 0, returnSeller: -10, net: 50 });
  });

  it('ตรวจข้อมูลและช่วงวันชน', () => {
    expect(checkRate({ productId: 'p', unitName: 'กล่อง', factor: 10, amount: 20, startDate: '2027-01-01' })).toBeNull();
    expect(checkRate({ productId: 'p', unitName: 'กล่อง', factor: 10, amount: 0, startDate: '2027-01-01' })).toContain('มากกว่า 0');
    expect(checkRate({ productId: 'p', unitName: 'กล่อง', factor: 10, amount: 5, kind: 'rep', startDate: '2027-01-01' })).toContain('บริษัท');
    expect(checkRate({ productId: 'p', unitName: 'กล่อง', factor: 10, amount: 5, startDate: '2027-02-01', endDate: '2027-01-01' })).toContain('ไม่ก่อนวันเริ่ม');
    expect(overlaps(R({}), R({ startDate: '2027-06-01' }))).toBe(true);
    expect(overlaps(R({ endDate: '2027-05-31' }), R({ startDate: '2027-06-01' }))).toBe(false);
    expect(overlaps(R({}), R({ factor: 1 }))).toBe(false);
    expect(overlaps(R({}), R({ kind: 'rep', supplierId: 'v' }))).toBe(false);
  });
});
