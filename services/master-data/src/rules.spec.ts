import {
  belowCost, breakdown, computeFactors, gs1CheckDigit, internalEan13, isValidGs1, normBarcode, parseGs1, resolvePrice, suggestPrice,
} from './rules';

describe('หน่วย', () => {
  const A = [
    { key: 'BOX', containsQty: 24, containsKey: 'DOZ' },
    { key: 'DOZ', containsQty: 12, containsKey: 'PACK' },
    { key: 'PACK', containsQty: 6, containsKey: 'BTL' },
    { key: 'BTL' },
  ];
  it('คำนวณตัวคูณตามตัวอย่างผู้ใช้ (ลัง/โหล/แพ็ค/ขวด)', () => {
    expect(computeFactors(A)).toEqual({ BOX: 1728, DOZ: 72, PACK: 6, BTL: 1 });
  });
  it('หน่วยไม่ต้องเรียงเป็นสายเดียว (กล่อง = 10 แผง, ลัง = 50 กล่อง, ซอง = 4 เม็ด)', () => {
    expect(computeFactors([
      { key: 'TAB' }, { key: 'STRIP', containsQty: 10, containsKey: 'TAB' }, { key: 'CTN', containsQty: 10, containsKey: 'STRIP' },
      { key: 'BOX', containsQty: 50, containsKey: 'CTN' }, { key: 'SACHET', containsQty: 4, containsKey: 'TAB' },
    ])).toEqual({ TAB: 1, STRIP: 10, CTN: 100, BOX: 5000, SACHET: 4 });
  });
  it('ไม่มีหน่วยฐาน / มีสองตัว / วน / อ้างหน่วยที่ไม่มี / จำนวน 0 → error', () => {
    expect(() => computeFactors([{ key: 'A', containsQty: 2, containsKey: 'B' }, { key: 'B', containsQty: 2, containsKey: 'A' }])).toThrow('1 หน่วยพอดี');
    expect(() => computeFactors([{ key: 'A' }, { key: 'B' }])).toThrow('1 หน่วยพอดี');
    expect(() => computeFactors([{ key: 'X' }, { key: 'A', containsQty: 2, containsKey: 'B' }, { key: 'B', containsQty: 2, containsKey: 'A' }])).toThrow('วง');
    expect(() => computeFactors([{ key: 'X' }, { key: 'A', containsQty: 2, containsKey: 'Z' }])).toThrow('ไม่มี');
    expect(() => computeFactors([{ key: 'X' }, { key: 'A', containsQty: 0, containsKey: 'X' }])).toThrow('มากกว่า 0');
  });
  it('แตกหน่วยสำหรับแสดงสต๊อก', () => {
    const u = [{ name: 'ลัง', factor: 1728 }, { name: 'โหล', factor: 72 }, { name: 'แพ็ค', factor: 6 }, { name: 'ขวด', factor: 1 }];
    expect(breakdown(3455, u).map((x) => x.qty)).toEqual([1, 23, 11, 5]);
    expect(breakdown(6, u).map((x) => x.qty)).toEqual([0, 0, 1, 0]);
  });
});

describe('บาร์โค้ด', () => {
  it('check digit ตาม GS1', () => {
    expect(gs1CheckDigit('885000000001')).toBe(0);
    expect(gs1CheckDigit('400638133393')).toBe(1);
    expect(isValidGs1('4006381333931')).toBe(true);
    expect(isValidGs1('4006381333932')).toBe(false);
  });
  it('บาร์โค้ดภายใน = 20 + รหัสสินค้า 7 หลัก + ลำดับหน่วย + check digit', () => {
    const c = internalEan13('20', '1000001', 4);
    expect(c.startsWith('201000001004')).toBe(true);
    expect(c).toHaveLength(13);
    expect(isValidGs1(c)).toBe(true);
    expect(() => internalEan13('20', 'A123', 1)).toThrow();
    expect(() => internalEan13('20', '1000001', 1000)).toThrow();
  });
  it('แป้นไทยค้าง → ตัวเลข', () => {
    expect(normBarcode('ค ถ ถ จ')).toBe('8550');
    expect(normBarcode('ABC-1')).toBe('ABC-1');
  });
  it('อ่าน GS1 DataMatrix ทั้งแบบวงเล็บและแบบดิบ', () => {
    expect(parseGs1('(01)08851234567893(17)271231(10)LOT-A1')).toEqual({ gtin: '08851234567893', exp: '2027-12-31', lot: 'LOT-A1' });
    expect(parseGs1('0108851234567893' + '10AB12\x1d' + '17270600')).toEqual({ gtin: '08851234567893', lot: 'AB12', exp: '2027-06-30' });
    expect(parseGs1('8851234567893')).toBeNull();
    expect(parseGs1('(01)08851234567893(17)271399')).toBeNull();
  });
});

describe('ราคา', () => {
  const units = [{ id: 'BTL', factor: 1 }, { id: 'PACK', factor: 6 }, { id: 'DOZ', factor: 72 }, { id: 'BOX', factor: 1728 }];
  const levelRows = [
    { id: 'l-btl', unitId: 'BTL', minQty: 1, price: 25 },
    { id: 'l-pack', unitId: 'PACK', minQty: 1, price: 145 },
    { id: 'l-box', unitId: 'BOX', minQty: 1, price: 40000 },
    { id: 'l-box10', unitId: 'BOX', minQty: 10, price: 38500 },
  ];
  const base = { units, levelRows, specials: [], fallbackCompute: true };

  it('ราคาระดับของหน่วยนั้น + ขั้นจำนวน', () => {
    expect(resolvePrice({ ...base, unitId: 'BOX', qty: 2 })).toMatchObject({ price: 40000, source: 'LEVEL', rowId: 'l-box' });
    expect(resolvePrice({ ...base, unitId: 'BOX', qty: 10 })).toMatchObject({ price: 38500, rowId: 'l-box10' });
  });
  it('หน่วยไม่มีราคา → คูณจากหน่วยเล็กที่ใหญ่ที่สุดที่มีราคา (ค่า default)', () => {
    expect(resolvePrice({ ...base, unitId: 'DOZ', qty: 1 })).toMatchObject({ price: 1740, source: 'COMPUTED', fromUnitId: 'PACK' });
    expect(resolvePrice({ ...base, unitId: 'DOZ', qty: 1, fallbackCompute: false })).toBeNull();
  });
  it('ราคาพิเศษรายสินค้า (ตั้งต่อแพ็ค) ใช้กับทุกหน่วยโดยแปลงตัวคูณ', () => {
    const specials = [{ id: 's1', priceUnitId: 'PACK', price: 138, conditionUnitId: null, minQty: 1 }];
    expect(resolvePrice({ ...base, specials, unitId: 'PACK', qty: 1 })).toMatchObject({ price: 138, source: 'CUSTOMER_SPECIAL', levelPrice: 145 });
    expect(resolvePrice({ ...base, specials, unitId: 'DOZ', qty: 1 })).toMatchObject({ price: 1656, source: 'CUSTOMER_SPECIAL' });
    // ซื้อเป็นขวด 3 ขวด ยังไม่ถึง 1 แพ็ค → ไม่เข้าเงื่อนไข ใช้ราคาปกติ
    expect(resolvePrice({ ...base, specials, unitId: 'BTL', qty: 3 })).toMatchObject({ price: 25, source: 'LEVEL' });
  });
  it('ราคาพิเศษแบบมีเงื่อนไข "ต้องยกลัง" ใช้เฉพาะตอนขายเป็นลัง', () => {
    const specials = [{ id: 's2', priceUnitId: 'BTL', price: 21, conditionUnitId: 'BOX', minQty: 1 }];
    expect(resolvePrice({ ...base, specials, unitId: 'BOX', qty: 1 })).toMatchObject({ price: 36288, source: 'CUSTOMER_SPECIAL' });
    expect(resolvePrice({ ...base, specials, unitId: 'PACK', qty: 300 })).toMatchObject({ source: 'LEVEL' });
  });
  it('ราคาพิเศษชนะแม้ราคาปกติถูกกว่า (คำตอบผู้ใช้)', () => {
    const specials = [{ id: 's3', priceUnitId: 'BOX', price: 39000, conditionUnitId: null, minQty: 1 }];
    expect(resolvePrice({ ...base, specials, unitId: 'BOX', qty: 10 })).toMatchObject({ price: 39000, source: 'CUSTOMER_SPECIAL', levelPrice: 38500 });
  });
  it('ไม่มีราคาเลย → null', () => {
    expect(resolvePrice({ ...base, levelRows: [], unitId: 'BOX', qty: 1 })).toBeNull();
  });
  it('เตือนขายต่ำกว่าทุน (เทียบก่อน VAT ต่อหน่วยฐาน)', () => {
    expect(belowCost(21.4, true, 7, 20.5)).toBe(true); // 21.40/1.07 = 20.00
    expect(belowCost(21.4, true, 7, 19.99)).toBe(false);
    expect(belowCost(10, false, 0, null)).toBe(false);
  });
  it('ช่วยตั้งราคาหน่วยใหญ่', () => {
    expect(suggestPrice(25, 1728, 7.4, 10)).toBe(40000);
    expect(suggestPrice(25, 6, 3)).toBe(145.5);
  });
});
