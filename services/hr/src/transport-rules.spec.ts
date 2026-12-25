import { checkRoster, earlyReturnDaily, Line, Member, monthDates, pairKey, proposePairs, proposeRoster } from './transport-rules';

const S = (...a: string[]) => new Set(a);

describe('proposePairs', () => {
  const members: Member[] = [
    { id: 'd1', name: 'ก', role: 'driver' },
    { id: 'd2', name: 'ข', role: 'driver' },
    { id: 'h1', name: 'ค', role: 'helper' },
    { id: 'h2', name: 'ง', role: 'helper' },
    { id: 'd3', name: 'จ', role: 'driver' },
  ];
  const knows = new Map([['d1', S('a', 'b', 'c')], ['d2', S('a')], ['h1', S()], ['h2', S('a', 'b')], ['d3', S('a', 'b')]]);
  it('คนขับจำทางมากจับเด็กรถจำทางน้อย, คนขับที่เหลือไปคนเดียว', () => {
    const { pairs } = proposePairs(members, knows, new Set());
    expect(pairs).toEqual([['d1', 'h1'], ['d3', 'h2'], ['d2']]);
  });
  it('ไม่ซ้ำคู่เดือนก่อน', () => {
    const { pairs, warnings } = proposePairs(members, knows, S(pairKey('d1', 'h1')));
    expect(pairs[0]).toEqual(['d1', 'h2']);
    expect(pairs.some((p) => p.length === 2 && pairKey(p[0], p[1]!) === pairKey('d1', 'h1'))).toBe(false);
    expect(warnings).toEqual([]);
  });
  it('คนขับคู่กันเองได้ เด็กรถที่ไม่มีคนขับ = เตือน', () => {
    const r = proposePairs([{ id: 'a', name: 'A', role: 'driver' }, { id: 'b', name: 'B', role: 'driver' }], new Map(), new Set());
    expect(r.pairs).toEqual([['a', 'b']]);
    const r2 = proposePairs([{ id: 'h', name: 'H', role: 'helper' }], new Map(), new Set());
    expect(r2.pairs).toEqual([]);
    expect(r2.warnings[0]).toContain('ไม่มีคนขับ');
  });
  it('เลี่ยงไม่ได้ = ใช้คู่ซ้ำแต่เตือน', () => {
    const r = proposePairs([{ id: 'a', name: 'A', role: 'driver' }, { id: 'h', name: 'H', role: 'helper' }], new Map(), S(pairKey('a', 'h')));
    expect(r.pairs).toEqual([['a', 'h']]);
    expect(r.warnings[0]).toContain('ซ้ำ');
  });
});

describe('proposeRoster', () => {
  const lines: Line[] = [
    { tptlId: 'far', name: 'ไกล', tier: 'far', weekdays: [1, 2, 3, 4, 5, 6], solo: false },
    { tptlId: 'near', name: 'ใกล้', tier: 'near', weekdays: [1, 2, 3, 4, 5, 6], solo: false },
  ];
  const names = new Map([['a', 'A'], ['b', 'B'], ['c', 'C'], ['d', 'D']]);
  const knows = new Map([['a', S('far', 'near')], ['c', S('far', 'near')]]);
  it('สลับสายไกลให้เท่ากัน และวันอาทิตย์/วันหยุดไม่มีงาน', () => {
    const r = proposeRoster({ month: '2027-03', lines, pairs: [['a', 'b'], ['c', 'd']], knows, holidays: S('2027-03-02'), offBy: new Map(), names });
    const days = monthDates('2027-03').filter((d) => new Date(`${d}T00:00:00Z`).getUTCDay() !== 0 && d !== '2027-03-02');
    expect(r.assignments.length).toBe(days.length * 2);
    expect(r.assignments.some((x) => x.date === '2027-03-02' || x.date === '2027-03-07')).toBe(false);
    expect(Math.abs(r.fairness.a.far - r.fairness.c.far)).toBeLessThanOrEqual(1);
    expect(r.fairness.a.total).toBe(r.fairness.c.total);
  });
  it('คนลา = คู่เหลือคนเดียว + เตือน, ทั้งคู่ลา = สายไม่มีคู่ว่าง', () => {
    const off = new Map([['2027-03-01', S('b', 'c', 'd')]]);
    const r = proposeRoster({ month: '2027-03', lines, pairs: [['a', 'b'], ['c', 'd']], knows, holidays: new Set(), offBy: off, names });
    const d1 = r.assignments.filter((x) => x.date === '2027-03-01');
    expect(d1).toEqual([{ date: '2027-03-01', tptlId: 'far', employeeIds: ['a'] }]);
    expect(r.warnings.some((w) => w.date === '2027-03-01' && w.message.includes('คนเดียว'))).toBe(true);
    expect(r.warnings.some((w) => w.message.includes('ไม่มีคู่ว่าง'))).toBe(true);
  });
  it('ให้คู่ที่จำทางได้ก่อน — ไม่มีใครจำ = เตือน', () => {
    const k2 = new Map([['c', S('far')]]);
    const r = proposeRoster({ month: '2027-03', lines: [lines[0]], pairs: [['a', 'b'], ['c', 'd']], knows: k2, holidays: new Set(), offBy: new Map(), names });
    expect(r.assignments.every((x) => x.employeeIds.includes('c'))).toBe(true);
    const r3 = proposeRoster({ month: '2027-03', lines: [lines[0]], pairs: [['a', 'b']], knows: new Map(), holidays: new Set(), offBy: new Map(), names });
    expect(r3.warnings[0].message).toContain('จำทาง');
  });
  it('ช่องที่ล็อกไว้ไม่เสนอทับ และนับเข้าเสมอภาค', () => {
    const fixed = [{ date: '2027-03-01', tptlId: 'far', employeeIds: ['c', 'd'] }];
    const r = proposeRoster({ month: '2027-03', lines, pairs: [['a', 'b'], ['c', 'd']], knows, holidays: new Set(), offBy: new Map(), names, fixed });
    expect(r.assignments.filter((x) => x.date === '2027-03-01')).toEqual([{ date: '2027-03-01', tptlId: 'near', employeeIds: ['a', 'b'] }]);
  });
});

describe('checkRoster', () => {
  it('เตือนลา ซ้ำวัน ไม่มีคนขับ ไม่มีใครจำทาง คู่ซ้ำเดือนก่อน', () => {
    const lines = new Map<string, Line>([['x', { tptlId: 'x', name: 'X', tier: 'near', weekdays: [1], solo: false }], ['y', { tptlId: 'y', name: 'Y', tier: 'far', weekdays: [1], solo: false }]]);
    const w = checkRoster({
      assignments: [{ date: '2027-03-01', tptlId: 'x', employeeIds: ['a', 'h'] }, { date: '2027-03-01', tptlId: 'y', employeeIds: ['a'] }, { date: '2027-03-02', tptlId: 'y', employeeIds: ['h'] }],
      lines, knows: new Map([['a', S('x')]]), offBy: new Map([['2027-03-01', S('h')]]), names: new Map(), prevPairs: S(pairKey('a', 'h')), roles: new Map([['a', 'driver'], ['h', 'helper']]),
    }).map((x) => x.message);
    expect(w.some((m) => m.includes('ลาวันนี้'))).toBe(true);
    expect(w.some((m) => m.includes('2 สาย'))).toBe(true);
    expect(w.some((m) => m.includes('ไม่มีคนขับ'))).toBe(true);
    expect(w.some((m) => m.includes('ไม่มีใครจำทาง'))).toBe(true);
    expect(w.some((m) => m.includes('เดือนก่อน'))).toBe(true);
  });
});

describe('earlyReturnDaily', () => {
  const s = { perMinute: 0.5, until: '18:00', minTotal: 200000 };
  it('ตัวอย่างผู้ตอบ: กลับ 16:30 → 90 นาที = 45 บาท', () => {
    expect(earlyReturnDaily(s, [{ date: '2027-03-01', time: '16:30' }], [{ date: '2027-03-01', total: 250000, label: 'ลพบุรี' }])).toEqual([
      { date: '2027-03-01', minutes: 90, amount: 45, detail: expect.stringContaining('90 นาที') },
    ]);
  });
  it('R24-D1: ลงออกงานก่อน 18:00 = นับถึงเวลาออก · ออกหลัง 18:00 = นับถึง 18:00', () => {
    const s = { perMinute: 0.5, until: '18:00', minTotal: 200000 };
    const trip = [{ date: 'd', total: 250000, label: 'A' }];
    expect(earlyReturnDaily(s, [{ date: 'd', time: '16:30' }], trip, new Map([['d', '17:00']]))[0]).toMatchObject({ minutes: 30, amount: 15 });
    expect(earlyReturnDaily(s, [{ date: 'd', time: '16:30' }], trip, new Map([['d', '18:30']]))[0]).toMatchObject({ minutes: 90, amount: 45 });
    expect(earlyReturnDaily(s, [{ date: 'd', time: '16:30' }], trip, new Map([['d', '16:00']]))).toEqual([]);
  });
  it('ยอดไม่เกิน 200,000 / กลับหลัง 18:00 / ไม่มีเที่ยว = ไม่ได้', () => {
    expect(earlyReturnDaily(s, [{ date: 'd', time: '15:00' }], [{ date: 'd', total: 200000, label: '' }])).toEqual([]);
    expect(earlyReturnDaily(s, [{ date: 'd', time: '18:10' }], [{ date: 'd', total: 300000, label: '' }])).toEqual([]);
    expect(earlyReturnDaily(s, [{ date: 'd', time: '15:00' }], [])).toEqual([]);
  });
  it('หลายเที่ยว = ใช้ยอดเที่ยวที่สูงสุด', () => {
    const r = earlyReturnDaily(s, [{ date: 'd', time: '17:00' }], [{ date: 'd', total: 100000, label: 'A' }, { date: 'd', total: 210000, label: 'B' }]);
    expect(r[0].amount).toBe(30);
  });
});
