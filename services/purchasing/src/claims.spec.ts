import { budgetSets, claimProgress, giftValue } from './claims';

describe('ของแถมจากบริษัท', () => {
  it('งบ (ชุด): ทุกบริษัทใส่จำนวน = รวม, มีรายที่ไม่ใส่ / ไม่มีผู้ออกงบ = ไม่จำกัด', () => {
    expect(budgetSets([{ supplierId: 'a', kind: 'goods', qty: 100, money: null }, { supplierId: 'b', kind: 'money', qty: 20, money: 500 }])).toBe(120);
    expect(budgetSets([{ supplierId: 'a', kind: 'goods', qty: null, money: null }])).toBeNull();
    expect(budgetSets([])).toBeNull();
  });
  it('มูลค่าเบิก: ของ = จำนวนสุทธิ × ทุน / เงิน = เงิน ÷ ชุด × ชุดที่ได้', () => {
    const goods = { funders: [{ supplierId: 'S', kind: 'goods' as const, qty: 100, money: null }], freeItems: [{}], claimable: true };
    expect(giftValue({ promotionId: 'p', sets: 2, qtyBase: 20, returnedBase: 5, costPerBase: 3 }, goods)).toMatchObject({ kind: 'goods', netBase: 15, value: 45, supplierId: 'S', claimable: true });
    const money = { funders: [{ supplierId: 'S', kind: 'money' as const, qty: 50, money: 1000 }], freeItems: [{}], claimable: true };
    expect(giftValue({ promotionId: 'p', sets: 2, qtyBase: 20, returnedBase: 10, costPerBase: 3 }, money).value).toBe(20); // เหลือ 1 ชุด × 20 บาท
    expect(giftValue({ promotionId: null, sets: null, qtyBase: 1, returnedBase: 0, costPerBase: 3 }, null)).toMatchObject({ kind: null, value: 0, claimable: false });
  });
  it('สถานะใบเบิก: ส่งแล้ว → ได้คืนบางส่วน → ได้คืนครบ', () => {
    const lines = [{ proId: 'G', kind: 'goods', qtyBase: 10, value: 30 }, { proId: 'G', kind: 'goods', qtyBase: 5, value: 15 }, { proId: 'H', kind: 'money', qtyBase: 1, value: 40 }];
    expect(claimProgress(lines, []).status).toBe('sent');
    const part = claimProgress(lines, [{ kind: 'goods', amount: null, lines: [{ proId: 'G', qtyBase: 15 }] }]);
    expect([part.status, part.goods[0].outstanding, part.moneyOutstanding]).toEqual(['partial', 0, 40]);
    expect(claimProgress(lines, [{ kind: 'goods', amount: null, lines: [{ proId: 'G', qtyBase: 15 }] }, { kind: 'money', amount: 40, lines: [] }]).status).toBe('done');
  });
});
