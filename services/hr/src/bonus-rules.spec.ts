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
      leaveDates: [{ date: '2026-03-03', label: 'ลาป่วย', use: 1, pool: false, deduct: true }, { date: '2026-04-01', label: 'ลากิจ ครึ่งเช้า', use: 0.5, pool: false, deduct: true }],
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

  // สิทธิ์ลารวม 6 วันต่อรอบ (VAL-0023)
  const L = (date: string, use = 1, label = 'ลาป่วย') => ({ date, label, use, pool: true });
  it('ลาไม่เกิน 6 วัน = ไม่หัก · เหลือสิทธิ์จ่ายคืน', () => {
    const x = computeBonus(R, { ...P, leaveDates: [L('2026-03-02'), L('2026-03-03'), L('2026-04-01', 0.5, 'ลากิจ ครึ่งเช้า'), L('2026-05-04', 1, 'พักร้อน')] });
    expect(x.deductDays).toBe(0);
    expect(x.amount).toBe(10800);
    expect(x.pool).toEqual({ days: 6, used: 3.5, over: 0, left: 2.5, eligible: true });
    expect(computeBonus(R, P).pool.left).toBe(6); // ไม่ลาเลย = คืน 6 วัน
  });

  it('วันที่ 7 เป็นต้นไป = หักเต็มวัน (ครึ่งวันก็หักเต็มวัน)', () => {
    const six = ['2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05', '2026-03-06', '2026-03-09'].map((d) => L(d));
    const x = computeBonus(R, { ...P, leaveDates: [...six, L('2026-06-01', 0.5, 'ลากิจ ครึ่งบ่าย'), L('2026-06-02')] });
    expect(x.deductDates.map((d) => d.date)).toEqual(['2026-06-01', '2026-06-02']);
    expect(x.deductDates[0].reasons[0]).toMatch(/เกินสิทธิ์ 6 วัน/);
    expect(x.amount).toBe(10800 - 2 * 360);
    expect(x.pool.left).toBe(0);
    expect(x.pool.over).toBe(1.5);
    // ใช้ไป 5.5 แล้วลาเต็มวัน → วันนั้นเกิน = หัก
    const y = computeBonus(R, { ...P, leaveDates: [...six.slice(0, 5), L('2026-04-01', 0.5), L('2026-04-02')] });
    expect(y.deductDates.map((d) => d.date)).toEqual(['2026-04-02']);
  });

  it('ยังไม่ครบ 1 ปี ณ วันลา = ไม่มีสิทธิ์ ลาวันไหนก็หัก · ครบปีกลางรอบ ใช้สิทธิ์ได้หลังวันครบ', () => {
    const x = computeBonus(R, { ...P, startDate: '2025-06-01', leaveDates: [L('2026-03-02'), L('2026-07-01')] });
    expect(x.deductDates.map((d) => d.date)).toEqual(['2026-03-02']);
    expect(x.deductDates[0].reasons[0]).toMatch(/ยังไม่มีสิทธิ์ลา/);
    expect(x.pool.used).toBe(1);
    expect(x.pool.left).toBe(5);
    const z = computeBonus({ ...R, poolDays: 0 }, { ...P, leaveDates: [L('2026-03-02')] });
    expect(z.deductDays).toBe(1);
    expect(z.pool.left).toBe(0);
  });

  it('ประเภทนอกสิทธิ์รวม: หักตาม deduct', () => {
    const x = computeBonus(R, { ...P, leaveDates: [{ date: '2026-03-02', label: 'ลาคลอด', use: 1, pool: false, deduct: false }, { date: '2026-03-03', label: 'ลาบวช', use: 1, pool: false, deduct: true }] });
    expect(x.deductDates.map((d) => d.date)).toEqual(['2026-03-03']);
    expect(x.pool.used).toBe(0);
  });
});
