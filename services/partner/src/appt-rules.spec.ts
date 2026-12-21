import { cleanSettings, freeSlots, overlaps, slotAt, slotsOf, thaiDate, thaiHm, thaiTime, weekly } from './appt-rules';

const w = { startAt: thaiTime('2027-01-04', '09:00'), endAt: thaiTime('2027-01-04', '10:40'), slotMinutes: 30 };

describe('ตารางนัด', () => {
  it('เวลาไทย', () => {
    expect(thaiTime('2027-01-04', '09:00').toISOString()).toBe('2027-01-04T02:00:00.000Z');
    expect(thaiDate(new Date('2027-01-04T18:00:00Z'))).toBe('2027-01-05');
    expect(thaiHm(new Date('2027-01-04T02:30:00Z'))).toBe('09:30');
    expect(() => thaiTime('2027-1-4', '9:00')).toThrow();
  });

  it('แบ่งช่อง — ช่องสุดท้ายต้องจบในช่วง', () => {
    expect(slotsOf(w).map((s) => thaiHm(s.startAt))).toEqual(['09:00', '09:30', '10:00']);
  });

  it('ตัดช่องที่ทับนัด / ก่อนเวลาขั้นต่ำ / เกินวันล่วงหน้า', () => {
    const now = thaiTime('2027-01-04', '08:15');
    const taken = [{ startAt: thaiTime('2027-01-04', '09:45'), endAt: thaiTime('2027-01-04', '10:15') }];
    expect(freeSlots(w, taken, { maxAdvanceDays: 60, minLeadHours: 1 }, now).map((s) => thaiHm(s.startAt))).toEqual([]);
    expect(freeSlots(w, [], { maxAdvanceDays: 60, minLeadHours: 1 }, now).map((s) => thaiHm(s.startAt))).toEqual(['09:30', '10:00']);
    expect(freeSlots(w, taken, { maxAdvanceDays: 60, minLeadHours: 0 }, now).map((s) => thaiHm(s.startAt))).toEqual(['09:00']);
    expect(freeSlots(w, [], { maxAdvanceDays: 1, minLeadHours: 0 }, thaiTime('2026-12-01', '09:00'))).toEqual([]);
  });

  it('เวลาเริ่มต้องตรงช่อง', () => {
    expect(slotAt(w, thaiTime('2027-01-04', '09:30'))).not.toBeNull();
    expect(slotAt(w, thaiTime('2027-01-04', '09:15'))).toBeNull();
    expect(slotAt(w, thaiTime('2027-01-04', '10:30'))).toBeNull();
  });

  it('ทับกัน / ทำซ้ำรายสัปดาห์ / ค่าตั้ง', () => {
    const a = { startAt: thaiTime('2027-01-04', '09:00'), endAt: thaiTime('2027-01-04', '09:30') };
    expect(overlaps(a, { startAt: thaiTime('2027-01-04', '09:30'), endAt: thaiTime('2027-01-04', '10:00') })).toBe(false);
    expect(overlaps(a, { startAt: thaiTime('2027-01-04', '09:29'), endAt: thaiTime('2027-01-04', '10:00') })).toBe(true);
    expect(weekly(a, 2).map((s) => thaiDate(s.startAt))).toEqual(['2027-01-04', '2027-01-11', '2027-01-18']);
    expect(cleanSettings({ maxAdvanceDays: 999, minLeadHours: 'x' })).toEqual({ maxAdvanceDays: 365, minLeadHours: 1 });
  });
});
