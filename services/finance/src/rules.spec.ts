import { arDueDate, checkArPlan, planCreditsFirst, planOldestFirst } from './rules';
import { checkAllocations, dueDate, periodRange } from './rules';

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const iso = (x: Date) => x.toISOString().slice(0, 10);

describe('วันครบกำหนด', () => {
  it('รายใบ = วันรับ + เครดิต', () => {
    expect(iso(dueDate(d('2026-11-04'), 30, 'per_invoice'))).toBe('2026-12-04');
  });
  it('รวมจ่ายรายเดือน = สิ้นเดือนของวันรับ + เครดิต', () => {
    expect(iso(dueDate(d('2026-11-04'), 30, 'monthly'))).toBe('2026-12-31');
    expect(iso(dueDate(d('2026-01-31'), 0, 'monthly'))).toBe('2026-01-31');
  });
});

describe('รอบงบ', () => {
  it('สัปดาห์เริ่มวันจันทร์', () => {
    const r = periodRange(d('2026-11-04'), 'week'); // พุธ
    expect([iso(r.from), iso(r.to)]).toEqual(['2026-11-02', '2026-11-08']);
  });
  it('เดือน', () => {
    const r = periodRange(d('2026-02-10'), 'month');
    expect([iso(r.from), iso(r.to)]).toEqual(['2026-02-01', '2026-02-28']);
  });
});

describe('ตัดยอดจ่าย', () => {
  it('ผ่านเมื่อรวมเท่ายอดจ่าย และไม่เกินยอดค้าง', () => {
    expect(checkAllocations(1500, [{ payableId: 'a', amount: 1000, remaining: 1000 }, { payableId: 'b', amount: 500, remaining: 800 }])).toBeNull();
  });
  it('ไม่ผ่านเมื่อเกินยอดค้างหรือรวมไม่เท่า', () => {
    expect(checkAllocations(1000, [{ payableId: 'a', amount: 1000, remaining: 900 }])).toContain('เกิน');
    expect(checkAllocations(1000, [{ payableId: 'a', amount: 900, remaining: 900 }])).toContain('ไม่เท่ากับ');
  });
});

import { agingBucket, forecastAmount, noteMatch } from './rules';
describe('รายงานเจ้าหนี้ / ใบวางบิล / คาดการณ์', () => {
  const d = (s: string) => new Date(s + 'T00:00:00Z');
  it('อายุหนี้', () => {
    expect(agingBucket(d('2026-12-15'), d('2026-12-15'))).toBe('notDue');
    expect(agingBucket(d('2026-12-14'), d('2026-12-15'))).toBe('d1_30');
    expect(agingBucket(d('2026-11-15'), d('2026-12-15'))).toBe('d1_30');
    expect(agingBucket(d('2026-11-14'), d('2026-12-15'))).toBe('d31_60');
    expect(agingBucket(d('2026-09-15'), d('2026-12-15'))).toBe('d90p');
  });
  it('เทียบใบวางบิล', () => {
    expect(noteMatch(100, null)).toBe('not_found');
    expect(noteMatch(100, { remaining: 100, status: 'open' })).toBe('match');
    expect(noteMatch(100, { remaining: 90, status: 'partial' })).toBe('diff');
    expect(noteMatch(100, { remaining: 0, status: 'paid' })).toBe('paid');
    expect(noteMatch(100, { remaining: 100, status: 'void' })).toBe('not_found');
  });
  it('ยอดคาดการณ์จาก PO', () => {
    expect(forecastAmount(1000, true, false, null)).toBe(1070);
    expect(forecastAmount(1000, true, true, 2)).toBe(1048.6);
    expect(forecastAmount(1000, false, false, null)).toBe(1000);
  });
});

const D = (s: string) => new Date(s + 'T00:00:00Z');
const ymdS = (d: Date) => d.toISOString().slice(0, 10);

describe('ลูกหนี้: วันครบกำหนด (R16-A2)', () => {
  it('รายใบ = วันที่บิล + เครดิต', () => {
    expect(ymdS(arDueDate(D('2026-12-20'), 30))).toBe('2027-01-19');
    expect(ymdS(arDueDate(D('2026-12-20'), 0))).toBe('2026-12-20');
  });
  it('รายเดือน = สิ้นเดือนของบิล + เครดิต', () => {
    expect(ymdS(arDueDate(D('2026-02-03'), 15, 'monthly'))).toBe('2026-03-15');
    expect(ymdS(arDueDate(D('2026-12-31'), 0, 'monthly'))).toBe('2026-12-31');
  });
  it('รายเดือนวันวางบิล 25: บิลหลังวันที่ 25 ไปรอบเดือนหน้า · วัน 31 ในเดือนสั้น = สิ้นเดือน', () => {
    expect(ymdS(arDueDate(D('2026-03-10'), 7, 'monthly', 25))).toBe('2026-04-01');
    expect(ymdS(arDueDate(D('2026-03-26'), 0, 'monthly', 25))).toBe('2026-04-25');
    expect(ymdS(arDueDate(D('2026-12-28'), 0, 'monthly', 25))).toBe('2027-01-25');
    expect(ymdS(arDueDate(D('2026-02-10'), 0, 'monthly', 31))).toBe('2026-02-28');
  });
});

describe('ลูกหนี้: ตัดบิลเก่าสุดก่อน (R16-A4)', () => {
  const inv = [
    { id: 'b', remaining: 500, dueDate: D('2026-12-10'), billDate: D('2026-11-10'), docNo: 'B' },
    { id: 'a', remaining: 300, dueDate: D('2026-12-01'), billDate: D('2026-11-01'), docNo: 'A' },
    { id: 'c', remaining: 200, dueDate: D('2026-12-10'), billDate: D('2026-11-05'), docNo: 'C' },
  ];
  it('เรียงครบกำหนด → วันที่บิล และจ่ายบางส่วนที่ใบสุดท้าย', () => {
    expect(planOldestFirst(600, inv)).toEqual([{ invoiceId: 'a', amount: 300 }, { invoiceId: 'c', amount: 200 }, { invoiceId: 'b', amount: 100 }]);
  });
  it('เงินเกินยอดค้างทั้งหมด = ตัดเท่าที่มี', () => {
    expect(planOldestFirst(5000, inv).reduce((s, x) => s + x.amount, 0)).toBe(1000);
  });
  it('ตรวจแผน', () => {
    expect(checkArPlan(100, [{ invoiceId: 'a', amount: 100, remaining: 300 }])).toBeNull();
    expect(checkArPlan(400, [{ invoiceId: 'a', amount: 400, remaining: 300 }])).toMatch('เกินยอดค้าง');
    expect(checkArPlan(200, [{ invoiceId: 'a', amount: 100, remaining: 300 }])).toMatch('ไม่เท่ากับ');
    expect(checkArPlan(200, [{ invoiceId: 'a', amount: 100, remaining: 300 }, { invoiceId: 'a', amount: 100, remaining: 300 }])).toMatch('ซ้ำ');
    // ช่วงที่ 2: รับเกิน = เงินรับล่วงหน้า
    expect(checkArPlan(200, [{ invoiceId: 'a', amount: 100, remaining: 100 }], { allowExcess: true })).toBeNull();
    expect(checkArPlan(50, [], { allowExcess: true })).toBeNull();
    expect(checkArPlan(50, [{ invoiceId: 'a', amount: 60, remaining: 100 }], { allowExcess: true })).toMatch('เกินยอดรับ');
    expect(checkArPlan(50, [])).toMatch('อย่างน้อย 1 ใบ');
  });
});

describe('planCreditsFirst', () => {
  it('ใช้เครดิตเก่าสุดก่อน ไม่เกินยอด', () => {
    const d = (x: string) => new Date(x + 'T00:00:00Z');
    expect(planCreditsFirst(150, [{ id: 'n', remaining: 100, billDate: d('2026-12-10'), docNo: 'B' }, { id: 'o', remaining: 100, billDate: d('2026-12-01'), docNo: 'A' }]))
      .toEqual([{ invoiceId: 'o', amount: 100 }, { invoiceId: 'n', amount: 50 }]);
  });
});

describe('อายุบิล (VAL-0021 R20-A1/B1)', () => {
  const { ageIndex, ageLabels, checkEdges, daysBetween, AP_MONTH_EDGES } = require('./rules');
  const E = [7, 14, 21, 30];
  it('ลูกหนี้ 1–7 / 8–14 / 15–21 / 22–30 / >30 นับจากวันที่บิล', () => {
    expect([0, 7, 8, 14, 15, 21, 22, 30, 31, 400].map((d) => ageIndex(d, E))).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4, 4]);
    expect(ageLabels(E)).toEqual(['1–7 วัน', '8–14 วัน', '15–21 วัน', '22–30 วัน', 'เกิน 30 วัน']);
    expect(daysBetween(new Date('2026-12-01'), new Date('2026-12-21'))).toBe(20);
  });
  it('เจ้าหนี้ 1 / 2 / 3 / เกิน 3 เดือน (30 วัน)', () => {
    expect([0, 30, 31, 60, 61, 90, 91].map((d) => ageIndex(d, AP_MONTH_EDGES))).toEqual([0, 0, 1, 1, 2, 2, 3]);
    expect(ageLabels(AP_MONTH_EDGES, 'month')).toEqual(['1 เดือน', '2 เดือน', '3 เดือน', 'เกิน 3 เดือน']);
  });
  it('ตรวจช่วงที่ตั้ง', () => {
    expect(checkEdges([7, 14])).toEqual([7, 14]);
    expect(typeof checkEdges([14, 7])).toBe('string');
    expect(typeof checkEdges([])).toBe('string');
    expect(typeof checkEdges([0, 5])).toBe('string');
  });
});
