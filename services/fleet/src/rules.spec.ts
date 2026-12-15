import { addMonths, canMove, expiryLevel, fuelEfficiency, fuelOutlier, lineTotal, maintenanceDue, mileageAnomaly } from './rules';

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const opts = { remindKm: 1000, remindDays: 14 };

describe('maintenanceDue — ไมล์หรือเวลา ถึงอันไหนก่อน', () => {
  it('ถึงรอบ กม. ก่อน', () => {
    const r = maintenanceDue({ kmInterval: 10000, monthInterval: 6 }, { doneAt: d('2026-10-01'), mileage: 50000 }, d('2026-11-01'), 60500, opts);
    expect(r.dueKm).toBe(60000);
    expect(r.kmLeft).toBe(-500);
    expect(r.level).toBe('overdue');
    expect(r.by).toBe('km');
  });
  it('ถึงรอบเวลาก่อน', () => {
    const r = maintenanceDue({ kmInterval: 10000, monthInterval: 6 }, { doneAt: d('2026-01-10'), mileage: 50000 }, d('2026-07-05'), 52000, opts);
    expect(r.dueDate?.toISOString().slice(0, 10)).toBe('2026-07-10');
    expect(r.level).toBe('soon');
    expect(r.by).toBe('time');
  });
  it('ใกล้ถึง กม. (เหลือ ≤ 1000)', () => {
    expect(maintenanceDue({ kmInterval: 10000, monthInterval: null }, { doneAt: d('2026-01-01'), mileage: 0 }, d('2026-02-01'), 9200, opts).level).toBe('soon');
  });
  it('ไม่เคยทำ: นับจากไมล์ 0 และวันได้รถ', () => {
    const r = maintenanceDue({ kmInterval: 50000, monthInterval: 24 }, null, d('2026-12-15'), 120000, { ...opts, since: d('2025-01-01') });
    expect(r.kmLeft).toBe(-70000);
    expect(r.level).toBe('overdue');
  });
  it('ยังไม่ถึง', () => {
    expect(maintenanceDue({ kmInterval: 10000, monthInterval: 6 }, { doneAt: d('2026-12-01'), mileage: 100 }, d('2026-12-15'), 500, opts).level).toBe('ok');
  });
});

describe('expiryLevel', () => {
  const now = d('2026-12-15');
  it('ระดับตามจุดเตือน', () => {
    expect(expiryLevel(d('2027-03-01'), now, [30, 15, 7]).level).toBe('ok');
    expect(expiryLevel(d('2027-01-10'), now, [30, 15, 7]).level).toBe('soon');
    expect(expiryLevel(d('2026-12-20'), now, [30, 15, 7]).level).toBe('due');
    expect(expiryLevel(d('2026-12-10'), now, [30, 15, 7])).toEqual({ level: 'overdue', daysLeft: -5 });
  });
});

describe('mileageAnomaly', () => {
  const prev = { at: d('2026-12-01'), mileage: 10000 };
  it('ลดลง', () => expect(mileageAnomaly(prev, d('2026-12-02'), 9990, 1000)).toMatch(/ลดลง/));
  it('กระโดด', () => expect(mileageAnomaly(prev, d('2026-12-02'), 11500, 1000)).toMatch(/เกิน/));
  it('ปกติ', () => expect(mileageAnomaly(prev, d('2026-12-03'), 11500, 1000)).toBeNull());
});

describe('fuelEfficiency', () => {
  it('เต็มถังถึงเต็มถัง รวมครั้งไม่เต็มระหว่างทาง', () => {
    const r = fuelEfficiency([
      { at: d('2026-12-01'), mileage: 1000, liters: 40, fullTank: true },
      { at: d('2026-12-03'), mileage: 1200, liters: 10, fullTank: false },
      { at: d('2026-12-05'), mileage: 1500, liters: 30, fullTank: true },
    ]);
    expect(r).toEqual([{ at: d('2026-12-05'), km: 500, liters: 40, kmPerL: 12.5 }]);
  });
  it('outlier เกิน 20%', () => {
    expect(fuelOutlier([10, 10, 10], 7.5, 20)).toBe(true);
    expect(fuelOutlier([10, 10, 10], 9, 20)).toBe(false);
    expect(fuelOutlier([10, 10], 5, 20)).toBe(false);
  });
});

describe('repair flow', () => {
  it('ลำดับสถานะ', () => {
    expect(canMove('pending', 'approved')).toBe(true);
    expect(canMove('pending', 'done')).toBe(false);
    expect(canMove('in_repair', 'done')).toBe(true);
    expect(canMove('done', 'in_repair')).toBe(false);
  });
  it('ยอดรวม', () => expect(lineTotal([{ qty: 2, price: 350 }, { qty: 1, price: 800.5 }])).toBe(1500.5));
});

it('addMonths ปลายเดือน', () => expect(addMonths(d('2026-01-31'), 1).toISOString().slice(0, 10)).toBe('2026-02-28'));
