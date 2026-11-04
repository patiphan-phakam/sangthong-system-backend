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
