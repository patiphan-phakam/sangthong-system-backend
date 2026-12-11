import { needReasons, roundChanges } from './po-thread';

const line = (x: any = {}) => ({ key: 'a', proId: 'P1', unitName: 'กล่อง', qty: 10, free: 0, price: 5, eta: null, status: 'ok', subProId: null, ...x });

describe('roundChanges', () => {
  it('ไม่แก้อะไร = ไม่มีความต่าง', () => expect(roundChanges([line()], [line({ note: 'x' })])).toEqual([]));
  it('บอกค่าเดิม → ค่าใหม่ พร้อมเหตุผล', () => {
    const [c] = roundChanges([line()], [line({ qty: 8, price: 6, reason: 'ราคาขึ้น' })]);
    expect(c).toMatchObject({ kind: 'changed', reason: 'ราคาขึ้น', fields: [{ field: 'qty', from: 10, to: 8 }, { field: 'price', from: 5, to: 6 }] });
  });
  it('ไม่มีของ ไม่แสดงจำนวนเป็น 0 ซ้ำ', () => expect(roundChanges([line()], [line({ status: 'out', qty: 0 })])[0].fields).toEqual([{ field: 'status', from: 'ok', to: 'out' }]));
  it('เพิ่ม / ลบ รายการ', () => expect(roundChanges([line()], [line({ key: 'new-1', proId: 'P2' })]).map((c) => c.kind)).toEqual(['added', 'removed']));
});

describe('needReasons', () => {
  it('แก้จำนวนต้องมีเหตุผล', () => {
    expect(() => needReasons([line()], [line({ qty: 8 })])).toThrow('เหตุผล');
    expect(() => needReasons([line()], [line({ qty: 8, reason: 'ของไม่พอ' })])).not.toThrow();
  });
  it('ใส่วันส่งอย่างเดียว หรือเพิ่มยา ไม่ต้องมีเหตุผล', () => expect(() => needReasons([line()], [line({ eta: '2026-12-20' }), line({ key: 'new-2', proId: 'P2', isNew: true })])).not.toThrow());
  it('ลบบรรทัดที่ร้านสั่งไม่ได้', () => expect(() => needReasons([line()], [line({ key: 'new-1', proId: 'P2', isNew: true })])).toThrow('ลบ'));
});
