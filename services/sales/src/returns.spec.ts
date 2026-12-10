import { emptyPrior, restoreUses, returnTotals, sumPrior } from './returns';

const sale = (o: any = {}) => ({
  vatMode: 'inclusive' as const, itemsTotal: 300, billDiscount: 30, pointsDiscount: 0, beforeVat: 252.34, vatAmount: 17.66, exemptAmount: 0, total: 270,
  pointsEarned: 10, pointsRedeemed: 0,
  lines: [
    { id: 'a', qty: 2, qtyBase: 20, unitPrice: 100, discountPerUnit: 0, lineTotal: 200, vatRate: 7 },
    { id: 'b', qty: 1, qtyBase: 1, unitPrice: 110, discountPerUnit: 10, lineTotal: 100, vatRate: 7 },
  ],
  ...o,
});

describe('returnTotals', () => {
  it('คืนบางชิ้น: แบ่งส่วนลดท้ายบิลตามสัดส่วน + VAT ใน', () => {
    const r: any = returnTotals(sale(), [{ saleLineId: 'a', qty: 1 }], emptyPrior());
    expect(r.error).toBeUndefined();
    expect(r.itemsTotal).toBe(100);
    expect(r.discount).toBe(10);
    expect(r.total).toBe(90);
    expect(r.vatAmount).toBe(5.89);
    expect(r.lines[0].qtyBase).toBe(10);
    expect(r.full).toBe(false);
    expect(r.pointsReversed).toBe(3.33);
  });
  it('ราคาหลังลดรายแถว', () => {
    const r: any = returnTotals(sale(), [{ saleLineId: 'b', qty: 1 }], emptyPrior());
    expect(r.lines[0].netPrice).toBe(100);
    expect(r.total).toBe(90);
  });
  it('คืนเกิน / ซ้ำ / ไม่มีในบิล / ว่าง', () => {
    expect(returnTotals(sale(), [{ saleLineId: 'a', qty: 3 }], emptyPrior()).error).toMatch('ไม่เกิน 2');
    expect(returnTotals(sale(), [{ saleLineId: 'a', qty: 1 }, { saleLineId: 'a', qty: 1 }], emptyPrior()).error).toMatch('ซ้ำ');
    expect(returnTotals(sale(), [{ saleLineId: 'x', qty: 1 }], emptyPrior()).error).toMatch('ไม่พบ');
    expect(returnTotals(sale(), [], emptyPrior()).error).toBeTruthy();
    expect(returnTotals(sale(), [{ saleLineId: 'a', qty: 0 }], emptyPrior()).error).toMatch('มากกว่า 0');
  });
  it('ใบสุดท้ายใช้ยอดที่เหลือ — รวมทุกใบเท่ากับบิลพอดี', () => {
    const s = sale({ itemsTotal: 100, billDiscount: 10, total: 90, beforeVat: 84.11, vatAmount: 5.89, pointsEarned: 3, lines: [{ id: 'a', qty: 3, qtyBase: 3, unitPrice: 33.33, discountPerUnit: 0, lineTotal: 100, vatRate: 7 }] });
    const r1: any = returnTotals(s, [{ saleLineId: 'a', qty: 1 }], emptyPrior());
    const p1 = sumPrior([{ ...r1, lines: r1.lines }]);
    const r2: any = returnTotals(s, [{ saleLineId: 'a', qty: 1 }], p1);
    const p2 = sumPrior([{ ...r1, lines: r1.lines }, { ...r2, lines: r2.lines }]);
    const r3: any = returnTotals(s, [{ saleLineId: 'a', qty: 1 }], p2);
    expect(r3.full).toBe(true);
    expect(Math.round((r1.total + r2.total + r3.total) * 100) / 100).toBe(90);
    expect(Math.round((r1.vatAmount + r2.vatAmount + r3.vatAmount) * 100) / 100).toBe(5.89);
    expect(Math.round((r1.pointsReversed + r2.pointsReversed + r3.pointsReversed) * 100) / 100).toBe(3);
    expect(returnTotals(s, [{ saleLineId: 'a', qty: 1 }], sumPrior([r1, r2, r3].map((r) => ({ ...r, lines: r.lines })))).error).toMatch('คืนครบแล้ว');
  });
  it('สินค้ายกเว้น VAT ไม่มี VAT ในยอดคืน', () => {
    const s = sale({ lines: [{ id: 'a', qty: 2, qtyBase: 2, unitPrice: 100, discountPerUnit: 0, lineTotal: 200, vatRate: 0 }, { id: 'b', qty: 1, qtyBase: 1, unitPrice: 100, discountPerUnit: 0, lineTotal: 100, vatRate: 7 }] });
    const r: any = returnTotals(s, [{ saleLineId: 'a', qty: 1 }], emptyPrior());
    expect(r.vatAmount).toBe(0);
    expect(r.exemptAmount).toBe(90);
  });
  it('แต้มที่ใช้คืนตามสัดส่วน', () => {
    const r: any = returnTotals(sale({ billDiscount: 0, pointsDiscount: 30, pointsRedeemed: 120 }), [{ saleLineId: 'b', qty: 1 }], emptyPrior());
    expect(r.discount).toBe(10);
    expect(r.pointsRestored).toBe(40);
  });
});

describe('restoreUses', () => {
  it('คืนเข้าก้อนท้ายก่อน และไม่เกินที่ตัดไป', () => {
    const uses = [{ lotId: 'L1', points: 50 }, { lotId: 'L2', points: 30 }];
    expect(restoreUses(uses, [], 40)).toEqual({ uses: [{ lotId: 'L2', points: 30 }, { lotId: 'L1', points: 10 }], unplaced: 0 });
    expect(restoreUses(uses, [{ lotId: 'L2', points: 30 }, { lotId: 'L1', points: 10 }], 50)).toEqual({ uses: [{ lotId: 'L1', points: 40 }], unplaced: 10 });
  });
});

describe('หักมูลค่าของแถมตอนรับคืน', () => {
  // ซื้อ A 100 เม็ด ราคาเม็ดละ 1 (ยกเว้น VAT) โปร: ครบ 50 แถม G 1 ชิ้น (ทุน 20) → 2 ชุด แถม G 2
  const S = {
    vatMode: 'none' as const, itemsTotal: 100, billDiscount: 0, pointsDiscount: 0, beforeVat: 0, vatAmount: 0, exemptAmount: 100, total: 100, pointsEarned: 0, pointsRedeemed: 0,
    lines: [
      { id: 'a', qty: 100, qtyBase: 100, unitPrice: 1, discountPerUnit: 0, lineTotal: 100, vatRate: 0 },
      { id: 'g', qty: 2, qtyBase: 2, unitPrice: 0, discountPerUnit: 0, lineTotal: 0, vatRate: 0 },
    ],
  };
  const ctx = (priorDeduct: Record<string, number> = {}) => ({
    promos: [{ promotionId: 'P', promoNo: 'PRM-1', sets: 2, rule: { countBy: 'qty' as const, threshold: 50, repeat: true, products: ['A'] } }],
    lines: [
      { id: 'a', lineType: 'normal', promotionId: null, stockProId: 'A', qtyBase: 100, lineTotal: 100, costPerBase: 0.5 },
      { id: 'g', lineType: 'free_gift', promotionId: 'P', stockProId: 'G', qtyBase: 2, lineTotal: 0, costPerBase: 20 },
    ],
    priorDeduct,
  });
  it('คืน 10 เม็ด (เหลือ 90 → 1 ชุด) ไม่คืนของแถม → หักทุนของแถม 1 ชิ้น', () => {
    const r: any = returnTotals(S, [{ saleLineId: 'a', qty: 10 }], emptyPrior(), ctx());
    expect(r.freeDeduct).toBe(10); // ยอดคืน 10 หัก 20 → หักได้แค่ 10
    expect(r.total).toBe(0);
    expect(r.freeDeductDetail[0]).toMatchObject({ promoNo: 'PRM-1', lostSets: 1, value: 10 });
  });
  it('คืน 30 เม็ด → หัก 20 คืนเงิน 10 / คืนของแถมมาด้วย → ไม่หัก', () => {
    const r: any = returnTotals(S, [{ saleLineId: 'a', qty: 30 }], emptyPrior(), ctx());
    expect([r.freeDeduct, r.total]).toEqual([20, 10]);
    const r2: any = returnTotals(S, [{ saleLineId: 'a', qty: 30 }, { saleLineId: 'g', qty: 1 }], emptyPrior(), ctx());
    expect([r2.freeDeduct, r2.total]).toEqual([0, 30]);
  });
  it('ยังถึงเกณฑ์ = ไม่หัก; ใบถัดไปไม่หักซ้ำ; คืนครบทั้งบิล = ไม่หัก', () => {
    const once = { ...ctx(), promos: [{ ...ctx().promos[0], sets: 1, rule: { ...ctx().promos[0].rule, repeat: false } }] };
    expect((returnTotals(S, [{ saleLineId: 'a', qty: 40 }], emptyPrior(), once) as any).freeDeduct).toBe(0); // เหลือ 60 ยังครบ 50
    const prior = sumPrior([{ itemsTotal: 30, discount: 0, total: 10, lines: [{ saleLineId: 'a', qty: 30, qtyBase: 30, lineTotal: 30 }] }]);
    expect((returnTotals(S, [{ saleLineId: 'a', qty: 10 }], prior, ctx({ P: 20 })) as any).freeDeduct).toBe(0);
    const all: any = returnTotals(S, [{ saleLineId: 'a', qty: 70 }, { saleLineId: 'g', qty: 2 }], prior, ctx({ P: 20 }));
    expect([all.full, all.freeDeduct, all.total]).toEqual([true, 0, 90]);
  });
});
