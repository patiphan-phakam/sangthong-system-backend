import { computeBonus } from './bonus-rules';

const R = { periodFrom: '2026-02-17', periodTo: '2027-02-05', payDate: '2027-02-05', dailyRate: 360, fullDays: 30, warningDays: 1 };
const P = { startDate: '2020-01-01', resignedOn: null, absentDates: [], leaveDates: [], warnings: [] };

describe('computeBonus', () => {
  it('เต็ม 10,800 เมื่อไม่ขาด/ลา/ใบเตือน', () => {
    const x = computeBonus(R, P);
    expect(x.eligible).toBe(true);
    expect(x.gross).toBe(10800);
    expect(x.amount).toBe(10800);
  });

  it('ขาด + ลา + ใบเตือน หักวันละ 360 · วันเดียวกันหักครั้งเดียว · นอกรอบไม่นับ', () => {
    const x = computeBonus(R, {
      ...P,
      absentDates: ['2026-03-02', '2026-03-03', '2026-01-10'],
      leaveDates: [{ date: '2026-03-03', label: 'ลาป่วย' }, { date: '2026-04-01', label: 'ลากิจ ครึ่งเช้า' }],
      warnings: [{ date: '2026-05-01', subject: 'มาสาย' }, { date: '2027-03-01', subject: 'นอกรอบ' }],
    });
    expect(x.deductDates.map((d) => d.date)).toEqual(['2026-03-02', '2026-03-03', '2026-04-01']);
    expect(x.deductDates[1].reasons).toEqual(['ขาด', 'ลาป่วย']);
    expect(x.absentDays).toBe(2);
    expect(x.leaveDays).toBe(2);
    expect(x.warningCount).toBe(1);
    expect(x.deductDays).toBe(4);
    expect(x.amount).toBe(10800 - 4 * 360);
  });

  it('หักได้ไม่เกินยอดเต็ม (ไม่ติดลบ)', () => {
    const absentDates = Array.from({ length: 40 }, (_, i) => `2026-06-${String((i % 28) + 1).padStart(2, '0')}`).concat(Array.from({ length: 20 }, (_, i) => `2026-07-${String(i + 1).padStart(2, '0')}`));
    const x = computeBonus(R, { ...P, absentDates });
    expect(x.deduction).toBe(10800);
    expect(x.amount).toBe(0);
  });

  it('ยังไม่ครบ 1 ปี ณ วันจ่าย / ไม่มีวันเริ่มงาน / ลาออกก่อนวันจ่าย = ไม่ได้', () => {
    expect(computeBonus(R, { ...P, startDate: '2026-03-01' }).reason).toMatch(/ไม่ครบ 1 ปี/);
    expect(computeBonus(R, { ...P, startDate: '2026-02-05' }).eligible).toBe(true); // ครบพอดีวันจ่าย
    expect(computeBonus(R, { ...P, startDate: null }).eligible).toBe(false);
    const q = computeBonus(R, { ...P, resignedOn: '2027-01-31' });
    expect(q.reason).toBe('ลาออกก่อนวันจ่าย');
    expect(q.amount).toBe(0);
    expect(computeBonus(R, { ...P, resignedOn: '2027-02-05' }).eligible).toBe(true);
  });

  it('ปรับโดย HR บวก/ลบ ได้ แต่ยอดไม่ติดลบ', () => {
    expect(computeBonus(R, { ...P, adjust: 500 }).amount).toBe(11300);
    expect(computeBonus(R, { ...P, adjust: -20000 }).amount).toBe(0);
    expect(computeBonus(R, { ...P, startDate: null, adjust: 1000 }).amount).toBe(1000);
  });
});
