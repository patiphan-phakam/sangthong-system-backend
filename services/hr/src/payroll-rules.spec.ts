import { computePay, DEFAULT_PAY, driverDaily, PayDay, PayInput, payPeriod, roundName, splitPaidLeave } from './payroll-rules';
import { eachDate, isoWeekday } from './rules';

// 2027-02 (พ.ศ. 2570): 1 ก.พ. = จันทร์ · อาทิตย์ = วันหยุดประจำสัปดาห์
const days = (from: string, to: string, over: Record<string, Partial<PayDay>> = {}): PayDay[] =>
  eachDate(from, to).map((date) => {
    const workday = isoWeekday(date) !== 7;
    return { date, status: workday ? 'present' : 'off', workday, holiday: false, worked: workday, lateMinutes: 0, ...over[date] };
  });
const base = (o: Partial<PayInput> = {}): PayInput => ({
  employmentType: 'monthly', salary: 15000, dailyWage: null, half: 1, periodFrom: '2027-02-01', periodTo: '2027-02-15',
  employedFrom: '2024-01-01', employedTo: null, days: days('2027-02-01', '2027-02-15'), leaves: [], leavePenaltyDates: [], lateBucketMinutes: 5,
  diligence: { approvedOn: '2024-04-01' }, driverDays: [], bonus: null, advances: [], ssoEnrolled: true, ssoOtherHalfWage: null, manual: [], ...o,
});
const item = (r: ReturnType<typeof computePay>, code: string) => r.items.find((i) => i.code === code);

describe('payPeriod / roundName', () => {
  it('รอบ 1 = 1–15 จ่ายวันที่ 15 · รอบ 2 = 16–สิ้นเดือน', () => {
    expect(payPeriod('2027-02', 1)).toEqual({ from: '2027-02-01', to: '2027-02-15', payDate: '2027-02-15' });
    expect(payPeriod('2027-02', 2)).toEqual({ from: '2027-02-16', to: '2027-02-28', payDate: '2027-02-27' }); // 28 ก.พ. 2027 = อาทิตย์ → เสาร์
    expect(payPeriod('2028-02', 2).to).toBe('2028-02-29');
  });
  it('วันจ่ายตรงวันหยุดบริษัท → วันทำงานก่อนหน้า', () => {
    expect(payPeriod('2027-04', 1, new Set(['2027-04-15', '2027-04-14'])).payDate).toBe('2027-04-13');
  });
  it('ชื่อรอบเป็น พ.ศ.', () => expect(roundName('2027-02', 1)).toBe('เงินเดือน ก.พ. 2570 รอบ 1'));
});

describe('รายเดือน', () => {
  it('ครึ่งเดือน + เบี้ยขยันเต็ม', () => {
    const r = computePay(DEFAULT_PAY, base());
    expect(item(r, 'salary')?.amount).toBe(7500);
    expect(item(r, 'diligence')?.amount).toBe(500);
    expect(r.net).toBe(8000);
  });
  it('ขาด 1 วัน = หัก ÷30 และเสียเบี้ยขยัน', () => {
    const r = computePay(DEFAULT_PAY, base({ days: days('2027-02-01', '2027-02-15', { '2027-02-03': { status: 'absent', worked: false } }) }));
    expect(item(r, 'absent')?.amount).toBe(500);
    expect(item(r, 'diligence')).toBeUndefined();
    expect(r.diligence.reason).toContain('ขาด');
    expect(r.wage).toBe(7000);
  });
  it('สายในช่วงผ่อน 2 ครั้ง = หักนาทีละ 10 · ครบ 3 ครั้ง = เสียทั้งรอบ · เกินช่วงผ่อนครั้งเดียว = เสีย', () => {
    const two = computePay(DEFAULT_PAY, base({ days: days('2027-02-01', '2027-02-15', { '2027-02-02': { lateMinutes: 3 }, '2027-02-04': { lateMinutes: 2 } }) }));
    expect(item(two, 'diligence')?.amount).toBe(450);
    const three = computePay(DEFAULT_PAY, base({ days: days('2027-02-01', '2027-02-15', { '2027-02-02': { lateMinutes: 1 }, '2027-02-03': { lateMinutes: 1 }, '2027-02-04': { lateMinutes: 1 } }) }));
    expect(item(three, 'diligence')).toBeUndefined();
    const big = computePay(DEFAULT_PAY, base({ days: days('2027-02-01', '2027-02-15', { '2027-02-02': { lateMinutes: 6 } }) }));
    expect(item(big, 'diligence')).toBeUndefined();
  });
  it('ยังไม่อนุมัติเบี้ยขยันครั้งแรก / อนุมัติหลังสิ้นรอบ = ไม่ได้ (ไม่ย้อนหลัง VAL-0024)', () => {
    expect(item(computePay(DEFAULT_PAY, base({ diligence: { approvedOn: null } })), 'diligence')).toBeUndefined();
    expect(item(computePay(DEFAULT_PAY, base({ diligence: { approvedOn: '2027-02-20' } })), 'diligence')).toBeUndefined();
    expect(item(computePay(DEFAULT_PAY, base({ diligence: { approvedOn: '2027-02-10' } })), 'diligence')?.amount).toBe(500);
  });
  it('ลาในสิทธิ์ไม่เสียเบี้ยขยัน · ลาเกินสิทธิ์รวม = เสีย', () => {
    const lv = [{ date: '2027-02-03', paidUse: 1, unpaidUse: 0, label: 'ลาป่วย' }];
    expect(item(computePay(DEFAULT_PAY, base({ leaves: lv })), 'diligence')?.amount).toBe(500);
    expect(item(computePay(DEFAULT_PAY, base({ leaves: lv, leavePenaltyDates: ['2027-02-03'] })), 'diligence')).toBeUndefined();
  });
  it('ลาไม่ได้ค่าจ้างครึ่งวัน = หักครึ่งวัน', () => {
    const r = computePay(DEFAULT_PAY, base({ leaves: [{ date: '2027-02-03', paidUse: 0, unpaidUse: 0.5, label: 'ลากิจ ครึ่งเช้า' }] }));
    expect(item(r, 'unpaid_leave')?.amount).toBe(250);
  });
  it('เข้ากลางรอบ = ค่าจ้างต่อวัน × วันที่เป็นพนักงาน และไม่ได้เบี้ยขยัน', () => {
    const r = computePay(DEFAULT_PAY, base({ employedFrom: '2027-02-11', days: days('2027-02-11', '2027-02-15') }));
    expect(item(r, 'salary')?.amount).toBe(2500);
    expect(item(r, 'diligence')).toBeUndefined();
  });
});

describe('รายวัน', () => {
  it('ได้ค่าแรงวันที่มา + วันหยุดบริษัท + ลาที่ได้ค่าจ้าง · ลาไม่ได้ค่าจ้างไม่ได้', () => {
    const d = days('2027-02-01', '2027-02-07', {
      '2027-02-02': { status: 'holiday', holiday: true, workday: false, worked: false },
      '2027-02-03': { status: 'leave', worked: false },
      '2027-02-04': { status: 'leave', worked: false },
      '2027-02-05': { status: 'absent', worked: false },
    });
    const r = computePay(DEFAULT_PAY, base({ employmentType: 'daily', salary: null, dailyWage: 400, periodTo: '2027-02-07', days: d,
      leaves: [{ date: '2027-02-03', paidUse: 1, unpaidUse: 0, label: 'ลาป่วย' }, { date: '2027-02-04', paidUse: 0, unpaidUse: 1, label: 'ลากิจ' }] }));
    // จ.1 มา + อ.2 วันหยุด + พ.3 ลาป่วย + ส.6 มา = 4 วัน (พฤ.4 ลาไม่ได้ค่าจ้าง, ศ.5 ขาด, อา.7 หยุด)
    expect(item(r, 'wage')?.amount).toBe(1600);
    expect(item(r, 'absent')).toBeUndefined();
  });
  it('ก่อนเปิดใช้ลงเวลา = นับว่ามา + เตือน', () => {
    const d = days('2027-02-01', '2027-02-03', { '2027-02-01': { status: 'before', worked: false } });
    const r = computePay(DEFAULT_PAY, base({ employmentType: 'daily', salary: null, dailyWage: 400, periodTo: '2027-02-03', days: d }));
    expect(item(r, 'wage')?.amount).toBe(1200);
    expect(r.warnings.join()).toContain('ก่อนเปิดใช้ลงเวลา');
  });
});

describe('ประกันสังคม / โบนัส / เบิก / รายการเอง', () => {
  it('หักเฉพาะรอบ 2 · 5% ของค่าจ้างทั้งเดือน ไม่เกินฐานสูงสุด', () => {
    expect(item(computePay(DEFAULT_PAY, base()), 'sso')).toBeUndefined();
    const r = computePay(DEFAULT_PAY, base({ half: 2, periodFrom: '2027-02-16', periodTo: '2027-02-28', days: days('2027-02-16', '2027-02-28'), ssoOtherHalfWage: 7500 }));
    expect(item(r, 'sso')?.amount).toBe(750);
    expect(item(r, 'sso')?.note).toBe('ค่าจ้างทั้งเดือน 15000');
    const hi = computePay(DEFAULT_PAY, base({ salary: 40000, half: 2, periodFrom: '2027-02-16', periodTo: '2027-02-28', days: days('2027-02-16', '2027-02-28'), ssoOtherHalfWage: 20000 }));
    expect(item(hi, 'sso')?.amount).toBe(875);
    expect(item(computePay(DEFAULT_PAY, base({ half: 2, ssoEnrolled: false })), 'sso')).toBeUndefined();
  });
  it('โบนัส + คืนวันลาแยกบรรทัด', () => {
    const r = computePay(DEFAULT_PAY, base({ bonus: { amount: 10800, payback: 1440, paybackDays: 4, round: 'ตรุษจีน 2570' } }));
    expect(item(r, 'bonus')?.amount).toBe(10800);
    expect(item(r, 'leave_payback')?.label).toContain('4 วัน');
  });
  it('เบิกล่วงหน้าหักเต็ม · เงินกู้หักงวด · ยอดไม่พอค้างไว้', () => {
    const r = computePay(DEFAULT_PAY, base({ advances: [{ id: 'a', kind: 'advance', remaining: 2000, installment: null, label: 'เบิก' }, { id: 'b', kind: 'loan', remaining: 9000, installment: 1000, label: 'กู้' }] }));
    expect(item(r, 'advance')?.amount).toBe(2000);
    expect(item(r, 'loan')?.amount).toBe(1000);
    expect(r.net).toBe(5000);
    const big = computePay(DEFAULT_PAY, base({ advances: [{ id: 'a', kind: 'advance', remaining: 9000, installment: null, label: 'เบิก' }] }));
    expect(item(big, 'advance')?.amount).toBe(8000);
    expect(big.net).toBe(0);
    expect(big.warnings.join()).toContain('ค้างรอบถัดไป');
  });
  it('ภาษีหัก ณ ที่จ่าย + มาทำวันหยุด (เข้าฐานประกันสังคม)', () => {
    const r = computePay(DEFAULT_PAY, base({ half: 2, ssoOtherHalfWage: 7500, manual: [{ kind: 'deduction', code: 'wht', label: 'ภาษี', amount: 120 }, { kind: 'earning', code: 'holiday_work', label: 'มาทำวันหยุด', amount: 1000 }] }));
    expect(r.wage).toBe(8500);
    expect(item(r, 'sso')?.amount).toBe(800);
    expect(r.net).toBe(7500 + 500 + 1000 - 120 - 800);
  });
});

describe('splitThaiName (ไฟล์ประกันสังคม)', () => {
  it('แยกคำนำหน้า ชื่อ สกุล', () => {
    const { splitThaiName } = require('./payroll.controller');
    expect(splitThaiName('นางสาว สมใจ ใจดี')).toEqual({ title: 'นางสาว', first: 'สมใจ', last: 'ใจดี' });
    expect(splitThaiName('นายสมชาย  ดีมาก มาก')).toEqual({ title: 'นาย', first: 'สมชาย', last: 'ดีมาก มาก' });
    expect(splitThaiName('น.ส.ทดสอบ')).toEqual({ title: 'นางสาว', first: 'ทดสอบ', last: '' });
    expect(splitThaiName('Mr. John Smith')).toEqual({ title: 'Mr.', first: 'John', last: 'Smith' });
  });
});

describe('splitPaidLeave / driverDaily', () => {
  it('ลาเกินวันที่ได้ค่าจ้างต่อปี = ส่วนเกินไม่ได้ค่าจ้าง', () => {
    const x = splitPaidLeave([{ date: '2027-02-03', typeId: 'biz', use: 1, paid: true, paidDays: 3, label: 'ลากิจ' }, { date: '2027-02-04', typeId: 'biz', use: 1, paid: true, paidDays: 3, label: 'ลากิจ' }], { biz: 2.5 });
    expect(x.map((u) => [u.paidUse, u.unpaidUse])).toEqual([[0.5, 0.5], [0, 1]]);
    expect(splitPaidLeave([{ date: '2027-02-03', typeId: 'x', use: 1, paid: false, paidDays: null, label: 'ลาไม่รับค่าจ้าง' }])[0].unpaidUse).toBe(1);
  });
  it('160 ต่อสายหารตามคน · วันเดียวหลายเที่ยวได้ครั้งเดียว (ที่มากกว่า)', () => {
    const x = driverDaily(160, [{ date: '2027-02-01', people: 2, label: 'a' }, { date: '2027-02-01', people: 1, label: 'b' }, { date: '2027-02-02', people: 2, label: 'c' }]);
    expect(x.map((d) => d.amount)).toEqual([160, 80]);
  });
});

describe('เบี้ยกลับเร็ว (R23-D1)', () => {
  it('รวมเป็นรายการ early_return เฉพาะวันในรอบ ไม่เข้าค่าจ้างฐานประกันสังคม', () => {
    const r = computePay(DEFAULT_PAY, base({ earlyReturnDays: [{ date: '2027-02-03', amount: 45, minutes: 90, detail: 'x' }, { date: '2027-02-20', amount: 30, minutes: 60, detail: 'y' }] }));
    expect(item(r, 'early_return')).toMatchObject({ kind: 'earning', amount: 45, label: 'เบี้ยกลับเร็ว 1 วัน (90 นาที)' });
    expect(r.wage).toBe(computePay(DEFAULT_PAY, base()).wage);
  });
});
