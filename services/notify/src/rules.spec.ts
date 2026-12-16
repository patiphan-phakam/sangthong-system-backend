import { canSee, clean, cleanSettings, plan, sortItems, Stored } from './rules';

const base = { kind: 'po', level: 'due', title: 'PO-1 รออนุมัติ', detail: 'ผู้ขาย A', link: '/page/purchasing/pos/1', permission: 'po.approve' };
const st = (o: Partial<Stored>): Stored => ({ id: 'x', key: 'purchasing:po:1', rev: '', resolvedAt: null, ...base, ...o } as Stored);

describe('clean', () => {
  it('ใส่ชื่อ service หน้า key และรับเฉพาะลิงก์ในระบบ', () => {
    expect(clean('purchasing', { key: 'po:1', ...base })?.key).toBe('purchasing:po:1');
    expect(clean('purchasing', { key: 'po:1', ...base, link: 'https://evil.example/x' })).toBeNull();
    expect(clean('purchasing', { key: 'po:1', ...base, link: 'javascript:alert(1)' })).toBeNull();
    expect(clean('purchasing', { key: '', ...base })).toBeNull();
  });
  it('ระดับแปลก = ใกล้ถึง, ตัดความยาว', () => {
    const a = clean('x', { key: 'k', ...base, level: 'weird', title: 'ก'.repeat(400) })!;
    expect(a.level).toBe('soon');
    expect(a.title.length).toBe(300);
  });
});

describe('plan', () => {
  const inc = clean('purchasing', { key: 'po:1', ...base })!;
  it('ใหม่ = สร้าง', () => expect(plan([], [inc]).create).toHaveLength(1));
  it('เหมือนเดิม = ไม่ทำอะไร', () => expect(plan([st({})], [inc])).toEqual({ create: [], update: [], resolve: [] }));
  it('หายไป = จบ', () => expect(plan([st({})], []).resolve).toEqual(['x']));
  it('rev เปลี่ยน = แจ้งใหม่', () => expect(plan([st({ rev: 'a' })], [{ ...inc, rev: 'b' }]).update[0].renotify).toBe(true));
  it('จบแล้วกลับมา = แจ้งใหม่', () => expect(plan([st({ resolvedAt: new Date() })], [inc]).update[0].renotify).toBe(true));
  it('ข้อความเปลี่ยน = แก้แต่ไม่แจ้งใหม่', () => {
    const p = plan([st({})], [{ ...inc, detail: 'ผู้ขาย B' }]);
    expect(p.update).toHaveLength(1);
    expect(p.update[0].renotify).toBe(false);
  });
  it('key ซ้ำในรายการนับครั้งเดียว', () => expect(plan([], [inc, inc]).create).toHaveLength(1));
});

describe('canSee / sortItems', () => {
  it('ต้องมีสิทธิ์ใน service นั้น', () => {
    expect(canSee({ service: 'purchasing', permission: 'po.approve' }, { purchasing: ['po.approve'] })).toBe(true);
    expect(canSee({ service: 'purchasing', permission: 'po.approve' }, { finance: ['po.approve'] })).toBe(false);
  });
  it('ยังไม่อ่าน → เลยกำหนด → ใหม่ก่อน', () => {
    const d = (s: number) => new Date(s * 1000);
    const xs = sortItems([
      { id: 'a', read: true, level: 'overdue', notifiedAt: d(9) },
      { id: 'b', read: false, level: 'soon', notifiedAt: d(5) },
      { id: 'c', read: false, level: 'overdue', notifiedAt: d(1) },
      { id: 'd', read: false, level: 'soon', notifiedAt: d(8) },
    ]);
    expect(xs.map((x) => x.id)).toEqual(['c', 'd', 'b', 'a']);
  });
});

describe('ตั้งค่ารายเรื่อง', () => {
  const n = { service: 'finance', kind: 'payable', permission: 'payment.create' };
  it('ปิดเรื่อง = ไม่มีใครเห็น แม้มีสิทธิ์', () => {
    expect(canSee(n, { finance: ['payment.create'] }, 'a', { 'finance:payable': { off: true } })).toBe(false);
  });
  it('เพิ่มรายคน = เห็นแม้ไม่มีสิทธิ์ · ตัดออก = ไม่เห็นแม้มีสิทธิ์', () => {
    expect(canSee(n, {}, 'b', { 'finance:payable': { users: ['b'] } })).toBe(true);
    expect(canSee(n, { finance: ['payment.create'] }, 'a', { 'finance:payable': { exclude: ['a'] } })).toBe(false);
    expect(canSee(n, { finance: ['payment.create'] }, 'c', { 'finance:payable': { exclude: ['a'] } })).toBe(true);
  });
  it('cleanSettings ตัดค่าเกินช่วง/ชื่อผิดรูป และไม่เก็บเรื่องที่ไม่ได้ตั้งอะไร', () => {
    const P = [{ key: 'finance.soonDays', def: 7, min: 1, max: 90 }];
    const s = cleanSettings({ params: { 'finance.soonDays': 500 }, kinds: { 'finance:payable': { users: ['ok.user', '<x>'] }, 'master:price': {}, 'BAD KEY': { off: true } } }, P);
    expect(s.params['finance.soonDays']).toBe(90);
    expect(s.kinds).toEqual({ 'finance:payable': { users: ['ok.user'] } });
    expect(cleanSettings({}, P).params['finance.soonDays']).toBe(7);
  });
});
