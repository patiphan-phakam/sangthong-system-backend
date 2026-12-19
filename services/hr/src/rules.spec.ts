import { anniversary, bkkAt, bkkDate, decodePhoto, distanceM, geoCheck, isoWeekday, leaveSpan, leaveYear, nextKinds, summarizeDay } from './rules';

const sch = { startTime: '07:40', endTime: '17:00', workDays: [1, 2, 3, 4, 5, 6], graceMinutes: 0 };
const at = (d: string, t: string) => bkkAt(d, t);

describe('เวลาไทย', () => {
  it('วันที่ตามเวลาไทย (หลังเที่ยงคืนไทยแต่ยังเป็นเมื่อวานใน UTC)', () => {
    expect(bkkDate(new Date('2026-12-17T17:30:00Z'))).toBe('2026-12-18');
    expect(isoWeekday('2026-12-20')).toBe(7); // อาทิตย์
  });
});

describe('พิกัด', () => {
  const site = { lat: 14.5289, lng: 100.9101, radiusM: 50 };
  it('ระยะทาง', () => expect(distanceM(14.5289, 100.9101, 14.5289, 100.9106)).toBeGreaterThan(50));
  it('ในรัศมี = รับ, นอกรัศมี/ไม่มีพิกัด/GPS ไม่แม่น = ไม่รับ', () => {
    expect(geoCheck(site, { lat: 14.5291, lng: 100.9102, accuracy: 10 }, 100).ok).toBe(true);
    expect(geoCheck(site, { lat: 14.53, lng: 100.92, accuracy: 10 }, 100)).toMatchObject({ ok: false });
    expect(geoCheck(site, { lat: null, lng: null }, 100).ok).toBe(false);
    expect(geoCheck(site, { lat: 14.5289, lng: 100.9101, accuracy: 500 }, 100).ok).toBe(false);
    expect(geoCheck(null, { lat: 1, lng: 1 }, 100).ok).toBe(false);
  });
});

describe('ลำดับการกด', () => {
  it('เข้า → พัก → จบพัก → ออก → เข้าใหม่', () => {
    expect(nextKinds(null)).toEqual(['in']);
    expect(nextKinds('in')).toEqual(['break_start', 'out']);
    expect(nextKinds('break_start')).toEqual(['break_end', 'out']);
    expect(nextKinds('out')).toEqual(['in']);
  });
});

describe('สรุปวัน', () => {
  const d = '2026-12-18'; // ศุกร์
  const late = new Date('2026-12-19T00:00:00+07:00');
  it('ตรงเวลา 07:40 = ไม่สาย · 07:41 = สาย 1 นาที', () => {
    expect(summarizeDay(d, sch, [{ kind: 'in', at: at(d, '07:40') }, { kind: 'out', at: at(d, '17:05') }], late)).toMatchObject({ status: 'present', lateMinutes: 0 });
    expect(summarizeDay(d, sch, [{ kind: 'in', at: new Date(at(d, '07:41').getTime() + 30000) }, { kind: 'out', at: at(d, '17:00') }], late)).toMatchObject({ status: 'late', lateMinutes: 1 });
  });
  it('ผ่อนผันตั้งได้', () => {
    expect(summarizeDay(d, { ...sch, graceMinutes: 5 }, [{ kind: 'in', at: at(d, '07:44') }, { kind: 'out', at: at(d, '17:00') }], late).lateMinutes).toBe(0);
  });
  it('พักนับนาที, กลับก่อนเวลา', () => {
    const r = summarizeDay(d, sch, [
      { kind: 'in', at: at(d, '07:30') }, { kind: 'break_start', at: at(d, '12:00') }, { kind: 'break_end', at: at(d, '12:45') }, { kind: 'out', at: at(d, '16:30') },
    ], late);
    expect(r).toMatchObject({ breakMinutes: 45, earlyLeaveMinutes: 30, status: 'present' });
  });
  it('ไม่ลงเข้า: ระหว่างวัน = ยังไม่มา, พ้นวัน = ขาด, อาทิตย์ = วันหยุด', () => {
    expect(summarizeDay(d, sch, [], at(d, '10:00')).status).toBe('not_yet');
    expect(summarizeDay(d, sch, [], late).status).toBe('absent');
    expect(summarizeDay('2026-12-20', sch, [], new Date('2026-12-21T09:00:00+07:00')).status).toBe('off');
  });
  it('ลงเข้าไม่ลงออก: ระหว่างวัน = กำลังทำงาน, พ้นวัน = ไม่ได้ลงออก', () => {
    expect(summarizeDay(d, sch, [{ kind: 'in', at: at(d, '07:30') }], at(d, '10:00')).status).toBe('working');
    expect(summarizeDay(d, sch, [{ kind: 'in', at: at(d, '07:30') }], late).status).toBe('incomplete');
  });
});

describe('รูป', () => {
  it('รับเฉพาะรูปจริงขนาดไม่เกิน', () => {
    const jpg = 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]).toString('base64');
    expect(decodePhoto(jpg, 1000)?.ext).toBe('jpg');
    expect(decodePhoto(jpg, 3)).toBeNull();
    expect(decodePhoto('data:image/jpeg;base64,' + Buffer.from('hello').toString('base64'), 1000)).toBeNull();
    expect(decodePhoto('https://x/y.jpg', 1000)).toBeNull();
  });
});

describe('ใบลา', () => {
  // 2026-12-14 จันทร์ … 2026-12-20 อาทิตย์
  it('เต็มวันนับเฉพาะวันทำงาน (ข้ามอาทิตย์)', () => {
    const r = leaveSpan({ unit: 'full', startDate: '2026-12-18', endDate: '2026-12-21' }, sch, 8);
    expect(r).toMatchObject({ days: 3, error: null });
    expect(r.startAt.toISOString()).toBe('2026-12-17T17:00:00.000Z');
    expect(r.endAt.toISOString()).toBe('2026-12-21T17:00:00.000Z');
    expect(leaveSpan({ unit: 'full', startDate: '2026-12-20', endDate: '2026-12-20' }, sch, 8).error).toBeTruthy();
  });
  it('ครึ่งวัน 0.5 · รายชั่วโมง = ชั่วโมง ÷ ชั่วโมงต่อวัน · ต้องวันเดียว', () => {
    expect(leaveSpan({ unit: 'half', startDate: '2026-12-18', endDate: '2026-12-18', halfPart: 'am' }, sch, 8)).toMatchObject({ days: 0.5, error: null });
    expect(leaveSpan({ unit: 'hour', startDate: '2026-12-18', endDate: '2026-12-18', startTime: '07:40', endTime: '09:40' }, sch, 8)).toMatchObject({ days: 0.25, hours: 2, error: null });
    expect(leaveSpan({ unit: 'hour', startDate: '2026-12-18', endDate: '2026-12-18', startTime: '07:40', endTime: '17:00' }, sch, 8).error).toBeTruthy();
    expect(leaveSpan({ unit: 'half', startDate: '2026-12-18', endDate: '2026-12-19', halfPart: 'pm' }, sch, 8).error).toBeTruthy();
  });
  it('ครบปี', () => expect(anniversary('2025-03-15', 1)).toBe('2026-03-15'));
});

describe('สรุปวันกับใบลา', () => {
  const day = '2026-12-18';
  const after = new Date('2026-12-19T08:00:00+07:00');
  const leave = (x: any, status: 'approved' | 'pending' = 'approved') => {
    const s = leaveSpan({ startDate: day, endDate: day, ...x }, sch, 8);
    return { startAt: s.startAt, endAt: s.endAt, status, label: 'ลาป่วย' };
  };
  it('ลาเต็มวันที่อนุมัติ = ลา ไม่ใช่ขาด · รออนุมัติ = ลา (รออนุมัติ)', () => {
    expect(summarizeDay(day, sch, [], after, [leave({ unit: 'full' })]).status).toBe('leave');
    expect(summarizeDay(day, sch, [], after, [leave({ unit: 'full' }, 'pending')]).status).toBe('leave_pending');
  });
  it('ลาครึ่งเช้า: นับสายจากเวลาเข้าบ่าย 13:00', () => {
    const r = summarizeDay(day, sch, [{ kind: 'in', at: at(day, '13:05') }, { kind: 'out', at: at(day, '17:00') }], after, [leave({ unit: 'half', halfPart: 'am' })]);
    expect(r).toMatchObject({ lateMinutes: 5, status: 'late' });
  });
  it('ลาครึ่งบ่าย: ออกเที่ยงไม่นับกลับก่อน', () => {
    const r = summarizeDay(day, sch, [{ kind: 'in', at: at(day, '07:35') }, { kind: 'out', at: at(day, '12:00') }], after, [leave({ unit: 'half', halfPart: 'pm' })]);
    expect(r).toMatchObject({ earlyLeaveMinutes: 0, status: 'present' });
  });
  it('ลารายชั่วโมงตอนเช้า 07:40–09:40: เข้า 09:50 = สาย 10 นาที · ใบรออนุมัติไม่ลดสาย', () => {
    const ps = [{ kind: 'in' as const, at: at(day, '09:50') }, { kind: 'out' as const, at: at(day, '17:00') }];
    expect(summarizeDay(day, sch, ps, after, [leave({ unit: 'hour', startTime: '07:40', endTime: '09:40' })]).lateMinutes).toBe(10);
    expect(summarizeDay(day, sch, ps, after, [leave({ unit: 'hour', startTime: '07:40', endTime: '09:40' }, 'pending')]).lateMinutes).toBe(130);
  });
  it('ลาครึ่งเช้า + ครึ่งบ่ายที่อนุมัติ = ลาทั้งวัน', () => {
    expect(summarizeDay(day, sch, [], after, [leave({ unit: 'half', halfPart: 'am' }), leave({ unit: 'half', halfPart: 'pm' })]).status).toBe('leave');
  });
  it('ลาครึ่งวันแต่ไม่มาอีกครึ่ง = ขาด', () => {
    expect(summarizeDay(day, sch, [], after, [leave({ unit: 'half', halfPart: 'am' })]).status).toBe('absent');
  });
});

describe('วันหยุดบริษัท (H-14)', () => {
  const d = '2026-12-31'; // พฤหัส
  const after = new Date('2027-01-05T09:00:00+07:00');
  it('ไม่มาในวันหยุดบริษัท = วันหยุด ไม่ใช่ขาด', () => {
    expect(summarizeDay(d, sch, [], after, [], undefined, 'วันสิ้นปี')).toMatchObject({ status: 'holiday', workday: false, holiday: 'วันสิ้นปี' });
  });
  it('มาทำงานวันหยุด ไม่นับสาย', () => {
    const r = summarizeDay(d, sch, [{ kind: 'in', at: at(d, '09:00') }, { kind: 'out', at: at(d, '12:00') }], after, [], undefined, 'วันสิ้นปี');
    expect(r).toMatchObject({ status: 'present', lateMinutes: 0, earlyLeaveMinutes: 0 });
  });
  it('ลาเต็มวันข้ามวันหยุด ไม่หักวันหยุด / ลาครึ่งวันในวันหยุดไม่ได้', () => {
    const hol = new Set(['2026-12-31', '2027-01-01']);
    expect(leaveSpan({ unit: 'full', startDate: '2026-12-29', endDate: '2027-01-02' }, sch, 8, undefined, hol).days).toBe(3);
    expect(leaveSpan({ unit: 'full', startDate: '2026-12-31', endDate: '2027-01-01' }, sch, 8, undefined, hol).error).toBeTruthy();
    expect(leaveSpan({ unit: 'half', startDate: '2026-12-31', endDate: '2026-12-31', halfPart: 'am' }, sch, 8, undefined, hol).error).toBe('วันที่เลือกเป็นวันหยุดบริษัท');
  });
});

describe('leaveYear (ปีพักร้อนนับรอบวันเริ่มงาน — VAL-0017 R15-H11)', () => {
  it('ปีปฏิทิน', () => {
    expect(leaveYear('calendar', '2024-05-10', '2026-03-01')).toMatchObject({ year: 2026, from: '2026-01-01', to: '2026-12-31' });
  });
  it('ครบรอบวันเริ่มงาน', () => {
    expect(leaveYear('anniversary', '2024-05-10', '2026-03-01')).toMatchObject({ year: 2025, from: '2025-05-10', to: '2026-05-09' });
    expect(leaveYear('anniversary', '2024-05-10', '2026-05-10')).toMatchObject({ year: 2026, from: '2026-05-10', to: '2027-05-09' });
    expect(leaveYear('anniversary', '2024-05-10', '2024-06-01')).toMatchObject({ year: 2024, from: '2024-05-10', to: '2025-05-09' });
  });
  it('ไม่มีวันเริ่มงาน = ปีปฏิทิน · 29 ก.พ.', () => {
    expect(leaveYear('anniversary', null, '2026-03-01')).toMatchObject({ year: 2026, basis: 'calendar' });
    expect(anniversary('2024-02-29', 1)).toBe('2025-02-28');
    expect(leaveYear('anniversary', '2024-02-29', '2025-02-28')).toMatchObject({ year: 2025, from: '2025-02-28', to: '2026-02-27' });
  });
});
