import { allergyHits, checkProgram, checkRule, earnPoints, expiryOf, Program, redeemCheck, roundPoints, Rule } from './loyalty';

const prog: Program = { earnPerBaht: 25, rounding: 'floor', redeemValue: 0.25, redeemMin: 100, redeemMaxPct: 50, eligibleTypes: null };
const ctx = { customerType: 'POS_MEMBER', groupIds: ['g1'], billTotal: 500, date: '2026-12-09', weekday: 3 };
const L = (code: string, amount: number, extra: any = {}) => ({ productCode: code, categoryIds: [], brand: null, amount, ...extra });
const R = (x: Partial<Rule>): Rule => ({ name: 'r', target: 'line', cond: {}, op: 'mul', value: 1, stop: false, ...x });

describe('earnPoints', () => {
  it('ฐาน: ยอด ÷ บาทต่อแต้ม แล้วปัดลง', () => {
    expect(earnPoints(prog, [], [L('A', 260), L('B', 240)], ctx).points).toBe(20);
    expect(earnPoints(prog, [], [L('A', 24)], ctx).points).toBe(0);
  });
  it('กฎรายสินค้า × เฉพาะสินค้าที่ตรง', () => {
    const r = earnPoints(prog, [R({ cond: { productCodes: ['A'] }, op: 'mul', value: 2 })], [L('A', 100), L('B', 100)], ctx);
    expect(r.points).toBe(12);
    expect(r.applied).toHaveLength(1);
  });
  it('ทำต่อกันตามลำดับ: ×2 แล้ว +1', () => {
    expect(earnPoints(prog, [R({ op: 'mul', value: 2 }), R({ op: 'add', value: 1 })], [L('A', 100)], ctx).points).toBe(9);
  });
  it('stop = ไม่ดูกฎถัดไป; none = ไม่ให้แต้ม', () => {
    expect(earnPoints(prog, [R({ op: 'mul', value: 2, stop: true }), R({ op: 'add', value: 10 })], [L('A', 100)], ctx).points).toBe(8);
    expect(earnPoints(prog, [R({ cond: { brands: ['X'] }, op: 'none' })], [L('A', 100, { brand: 'X' }), L('B', 100)], ctx).points).toBe(4);
  });
  it('ลบไม่ติดลบ', () => {
    expect(earnPoints(prog, [R({ op: 'sub', value: 100 })], [L('A', 100)], ctx).points).toBe(0);
  });
  it('กฎทั้งบิล + เงื่อนไขวัน/ยอดขั้นต่ำ/กลุ่ม', () => {
    const bill = R({ target: 'bill', op: 'add', value: 50, cond: { minBill: 500, weekdays: [3], customerGroupIds: ['g1'] } });
    expect(earnPoints(prog, [bill], [L('A', 100)], ctx).points).toBe(54);
    expect(earnPoints(prog, [bill], [L('A', 100)], { ...ctx, billTotal: 499 }).points).toBe(4);
    expect(earnPoints(prog, [bill], [L('A', 100)], { ...ctx, weekday: 4 }).points).toBe(4);
    expect(earnPoints(prog, [bill], [L('A', 100)], { ...ctx, groupIds: [] }).points).toBe(4);
  });
  it('ช่วงวันที่ + หมวด', () => {
    const r = R({ op: 'mul', value: 3, cond: { dateFrom: '2026-12-01', dateTo: '2026-12-31', categoryIds: ['c1'] } });
    expect(earnPoints(prog, [r], [L('A', 100, { categoryIds: ['c1'] })], ctx).points).toBe(12);
    expect(earnPoints(prog, [r], [L('A', 100, { categoryIds: ['c1'] })], { ...ctx, date: '2027-01-01' }).points).toBe(4);
  });
});

describe('roundPoints / redeemCheck / expiryOf', () => {
  it('ปัด', () => {
    expect(roundPoints(4.6, 'round')).toBe(5);
    expect(roundPoints(4.567, 'none')).toBe(4.56);
    expect(roundPoints(-3, 'floor')).toBe(0);
  });
  it('ใช้แต้ม: ขั้นต่ำ / ไม่พอ / เพดาน % / ผ่าน', () => {
    expect(redeemCheck(prog, 50, 500, 1000).error).toMatch(/ขั้นต่ำ/);
    expect(redeemCheck(prog, 200, 150, 1000).error).toMatch(/ไม่พอ/);
    expect(redeemCheck(prog, 400, 500, 100).error).toMatch(/50%/);
    expect(redeemCheck(prog, 200, 500, 1000)).toEqual({ discount: 50 });
    expect(redeemCheck(prog, 0, 0, 0)).toEqual({ discount: 0 });
  });
  it('หมดอายุ', () => {
    const at = new Date('2026-12-09T03:00:00Z');
    expect(expiryOf('never', null, at)).toBeNull();
    expect(expiryOf('months', 12, at)!.toISOString()).toBe('2027-12-09T03:00:00.000Z');
    expect(expiryOf('year_end', null, at)!.toISOString()).toBe('2026-12-31T16:59:59.000Z');
    expect(expiryOf('year_end', 1, at)!.toISOString()).toBe('2027-12-31T16:59:59.000Z');
  });
});

describe('ตรวจค่าที่ตั้ง', () => {
  it('โปรแกรม', () => {
    expect(checkProgram({ earnPerBaht: 0 }).error).toBeTruthy();
    expect(checkProgram({ redeemMaxPct: 120 }).error).toBeTruthy();
    expect(checkProgram({ expiryMode: 'months' }).error).toBeTruthy();
    expect(checkProgram({ earnPerBaht: 20, rounding: 'round' }).data).toEqual({ earnPerBaht: 20, rounding: 'round' });
  });
  it('กฎ', () => {
    expect(checkRule({ name: 'x', target: 'bill', op: 'mul', value: 2, cond: { productCodes: ['A'] } }, false).error).toMatch(/ทั้งบิล/);
    expect(checkRule({ name: 'x', target: 'line', op: 'pow', value: 2 }, false).error).toBeTruthy();
    expect(checkRule({ name: 'x', target: 'line', op: 'add', value: 1, cond: { weekdays: [7] } }, false).error).toBeTruthy();
    expect(checkRule({ name: 'x', target: 'line', op: 'add', value: 1, cond: { dateFrom: '2026-12-10', dateTo: '2026-12-01' } }, false).error).toBeTruthy();
    expect(checkRule({ name: ' x ', target: 'line', op: 'mul', value: 2, cond: { brands: ['B'], weekdays: [1, 1] } }, false).data).toEqual({ name: 'x', target: 'line', op: 'mul', value: 2, cond: { brands: ['B'], weekdays: [1] } });
  });
});

describe('allergyHits', () => {
  const p = { nameTh: 'พาราเซตามอล 500', ingredients: [{ id: 'i1', genericName: 'Paracetamol' }, { id: 'i2', genericName: 'Ibuprofen' }] };
  it('ตรงตัวยา / ชื่อ / ไม่ตรง / ชื่อสั้นไม่เทียบ', () => {
    expect(allergyHits([{ name: 'x', ingredientId: 'i2' }], p)).toHaveLength(1);
    expect(allergyHits([{ name: 'ibuprofen' }], p)).toHaveLength(1);
    expect(allergyHits([{ name: 'Penicillin' }], p)).toHaveLength(0);
    expect(allergyHits([{ name: 'Pa' }], p)).toHaveLength(0);
  });
});
