import { bkkAt, bkkDate, decodePhoto, distanceM, geoCheck, isoWeekday, nextKinds, summarizeDay } from './rules';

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
