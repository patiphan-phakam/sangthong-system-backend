import { choosePromos, evalPromo, PromoDef, rewardUnit } from './promo';

const base: PromoDef = {
  id: 'p1', no: 'PRM-1', name: 'ซื้อ 1 กล่อง แถม 1 แผง', scope: ['A'], countBy: 'qty', minValue: 1, unitName: 'กล่อง', unitNum: 50,
  repeat: true, rewardType: 'free', discountAmt: null, freeItems: [{ proId: 'G', qty: 1, unitName: 'แผง', unitNum: 1 }], capType: 'none', capValue: null,
};
const noUse = { total: {}, customer: {} };

describe('โปรของแถม', () => {
  it('นับรวมทุกหน่วยเป็นหน่วยเล็กสุด (แผง 30 + กล่อง 1 = 80 แผง → 1 ชุด)', () => {
    const r = evalPromo(base, [{ stockProId: 'A', qtyBase: 30, net: 0 }, { stockProId: 'A', qtyBase: 50, net: 0 }, { stockProId: 'B', qtyBase: 500, net: 0 }], noUse, null);
    expect(r.progress).toBe(80);
    expect(r.threshold).toBe(50);
    expect(r.sets).toBe(1);
  });
  it('แถมซ้ำทุกครั้งที่ครบ / แถมครั้งเดียว', () => {
    const lines = [{ stockProId: 'A', qtyBase: 150, net: 0 }];
    expect(evalPromo(base, lines, noUse, null).sets).toBe(3);
    expect(evalPromo({ ...base, repeat: false }, lines, noUse, null).sets).toBe(1);
  });
  it('นับยอดเงิน + ทั้งร้าน', () => {
    const p: PromoDef = { ...base, scope: 'all', countBy: 'amount', minValue: 1000, unitNum: 1 };
    expect(evalPromo(p, [{ stockProId: 'A', qtyBase: 1, net: 600 }, { stockProId: 'B', qtyBase: 1, net: 450 }], noUse, null).sets).toBe(1);
    expect(evalPromo(p, [{ stockProId: 'A', qtyBase: 1, net: 999.99 }], noUse, null).sets).toBe(0);
  });
  it('เพดาน ต่อบิล / ต่อลูกค้า / รวมทั้งโปร', () => {
    const lines = [{ stockProId: 'A', qtyBase: 250, net: 0 }];
    expect(evalPromo({ ...base, capType: 'bill', capValue: 2 }, lines, noUse, null).sets).toBe(2);
    const cust = { ...base, capType: 'customer' as const, capValue: 4 };
    expect(evalPromo(cust, lines, noUse, null).sets).toBe(0);
    expect(evalPromo(cust, lines, { total: {}, customer: { p1: 3 } }, 'c1').sets).toBe(1);
    const tot = evalPromo({ ...base, capType: 'total', capValue: 10 }, lines, { total: { p1: 10 }, customer: {} }, null);
    expect(tot.sets).toBe(0);
    expect(tot.reason).toContain('ครบจำนวน');
  });
  it('โปรใช้สินค้าซ้อนกัน: ระบบเลือกโปรแรก / คนเลือกเอง', () => {
    const lines = [{ stockProId: 'A', qtyBase: 50, net: 0 }, { stockProId: 'C', qtyBase: 10, net: 0 }];
    const r1 = evalPromo(base, lines, noUse, null);
    const r2 = evalPromo({ ...base, id: 'p2', no: 'PRM-2', scope: ['A'] }, lines, noUse, null);
    const r3 = evalPromo({ ...base, id: 'p3', no: 'PRM-3', scope: ['C'], unitNum: 1, minValue: 10 }, lines, noUse, null);
    const auto = choosePromos([r1, r2, r3]);
    expect(auto.applied.map((x) => x.id)).toEqual(['p1', 'p3']);
    expect(auto.conflictIds.sort()).toEqual(['p1', 'p2']);
    expect(choosePromos([r1, r2, r3], ['p2', 'p3']).applied.map((x) => x.id)).toEqual(['p2', 'p3']);
    expect(choosePromos([r1, r2, r3], ['p2', 'p1', 'p3']).applied.map((x) => x.id)).toEqual(['p2', 'p3']);
  });
  it('หน่วยของแถม: ชื่อตรง → ตัวคูณตรง → หน่วยเล็กสุด × ตัวคูณ', () => {
    const units = [{ id: 'u1', name: 'เม็ด', factorToBase: 1, isBase: true }, { id: 'u10', name: 'แผง', factorToBase: 10 }, { id: 'u100', name: 'กล่อง', factorToBase: 100 }];
    expect(rewardUnit(units, 'แผง', 1, 2)).toEqual({ unitId: 'u10', qty: 2, factor: 10 });
    expect(rewardUnit(units, 'box', 100, 1)).toEqual({ unitId: 'u100', qty: 1, factor: 100 });
    expect(rewardUnit(units, 'ซอง', 4, 2)).toEqual({ unitId: 'u1', qty: 8, factor: 1 });
  });
  it('งบของแถมจากบริษัท (ชุด): เหลือเท่าไรให้เท่านั้น หมด = ไม่ให้', () => {
    const lines = [{ stockProId: 'A', qtyBase: 150, net: 0 }];
    expect(evalPromo({ ...base, budgetSets: 10 }, lines, { total: { p1: 8 }, customer: {} }, null).sets).toBe(2);
    const out = evalPromo({ ...base, budgetSets: 10 }, lines, { total: { p1: 10 }, customer: {} }, null);
    expect(out.sets).toBe(0);
    expect(out.reason).toContain('หมด');
    expect(evalPromo({ ...base, budgetSets: null }, lines, { total: { p1: 99 }, customer: {} }, null).sets).toBe(3);
  });
});
