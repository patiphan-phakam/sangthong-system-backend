import { freebieBase, mapPromos, matchFreebies, msCode, MsProduct } from './ms-promo-map';

const P = (id: string, name: string, extra: Partial<MsProduct> = {}): MsProduct => ({ id, name, unitType: 'เม็ด', unitSa: 'แผง', qtySa: 10, proFg: 0, ...extra });

describe('ms-promo-map (VAL-0028)', () => {
  it('รหัสตัด 0 หน้า / ชื่อแถม', () => {
    expect(msCode('000123')).toBe('123');
    expect(msCode('A01')).toBe('A01');
    expect(freebieBase('แถม ยาเอ 10 เม็ด')).toBe('ยาเอ 10 เม็ด');
    expect(freebieBase('(แถม) ยาเอ')).toBe('ยาเอ');
    expect(freebieBase('แถม**แก้วน้ำ ลายการ์ตูน / ยาบี**')).toBe('แก้วน้ำ ลายการ์ตูน');
    expect(freebieBase('แถม**(จบ)')).toBe('(จบ)');
    expect(freebieBase('ยาเอ แถมฟรี')).toBeNull();
  });

  it('จับคู่รหัสแถม: ชื่อตรง / หลายตัว / ไม่เจอ / ไฟล์กำหนดเอง', () => {
    const ps = [P('1', 'ยาเอ 10 เม็ด'), P('2', 'แถม ยาเอ 10เม็ด'), P('3', 'ยาบี'), P('4', 'ยาบี'), P('5', 'แถม ยาบี'), P('6', 'แถม ยาซี'), P('7', 'ยาซีจริง')];
    const m = matchFreebies(ps);
    expect(m.get('2')).toMatchObject({ realId: '1', how: 'name' });
    expect(m.get('5')).toMatchObject({ realId: null, how: 'ambiguous' });
    expect(m.get('6')).toMatchObject({ realId: null, how: 'none' });
    expect(matchFreebies(ps, new Map([['6', '7']])).get('6')).toMatchObject({ realId: '7', how: 'file' });
  });

  it('1 ขั้น = 1 โปร · ขั้นสูงก่อน · ซื้อครบหน่วยขาย · ของแถมหน่วยเล็กสุดของตัวจริง · ติดป้ายเปิดอยู่', () => {
    const ps = [P('0001', 'ยาเอ', { proFg: 3 }), P('0009', 'ยาจริง', { unitType: 'ซอง', unitSa: 'กล่อง', qtySa: 12 }), P('0010', 'แถม ยาจริง')];
    const pro = [{ id: '0001', qty: [10, 50, 0] as [number, number, number] }];
    const free = [{ id: '0001', tier: 1, freeId: '0010', qty: 2 }, { id: '0001', tier: 2, freeId: '0010', qty: 12 }, { id: '0001', tier: 2, freeId: '0010', qty: 3 }];
    const { promos, issues } = mapPromos(ps, pro, free, matchFreebies(ps));
    expect(issues).toEqual([]);
    expect(promos.map((p) => p.tier)).toEqual([2, 1]);
    expect(promos[0]).toMatchObject({ sourceRef: 'ms:1:2', legacyActive: true, scopeIds: ['1'], minValue: 50, unitName: 'แผง', unitNum: 10 });
    expect(promos[0].freeItems).toEqual([{ proId: '9', qty: 15, unitName: 'ซอง', unitNum: 1, msFreeId: '0010' }]);
    expect(promos[1]).toMatchObject({ sourceRef: 'ms:1:1', minValue: 10 });
  });

  it('ปัญหา: ไม่มีสินค้า / ขั้นไม่มีของแถม / รหัสแถมจับคู่ไม่ได้', () => {
    const ps = [P('1', 'ยาเอ'), P('6', 'แถม ยาซ้ำ'), P('7', 'ยาซ้ำ'), P('8', 'ยาซ้ำ')];
    const pro = [{ id: '99', qty: [5, 0, 0] as [number, number, number] }, { id: '1', qty: [5, 8, 0] as [number, number, number] }];
    const free = [{ id: '1', tier: 1, freeId: '6', qty: 1 }];
    const { promos, issues } = mapPromos(ps, pro, free, matchFreebies(ps));
    expect(promos).toHaveLength(1);
    expect(promos[0].freeItems[0].proId).toBe('6');
    expect(issues.map((i) => i.problem)).toEqual(expect.arrayContaining(['ไม่พบสินค้าใน mprod', 'ขั้นนี้ไม่มีของแถม', expect.stringContaining('ชื่อตรงสินค้าหลายตัว')]));
  });
});
