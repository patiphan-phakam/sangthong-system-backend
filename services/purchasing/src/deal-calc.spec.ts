import { DealDef, dealInfo } from './deal-calc';

// สินค้า P: 1 ลัง = 100 หน่วยย่อย, ราคาซื้อล่าสุด 2 บาท/หน่วยย่อย
const small: DealDef = { name: 'เล็ก', unitName: 'ลัง', unitNum: 100, minQty: 1, listPrice: null, cashDiscPct: 0, frees: [], discounts: [5] };
const big: DealDef = {
  name: 'ใหญ่', unitName: 'ลัง', unitNum: 100, minQty: 5, listPrice: 250, cashDiscPct: 2,
  frees: [{ proId: 'P', qty: 1, unitName: 'ลัง', unitNum: 100 }, { proId: 'X', qty: 2, unitName: 'กล่อง', unitNum: 10 }],
  discounts: [10, 5],
};
const today = '2026-11-12';

describe('ดีล', () => {
  it('ไม่มีดีล → null', () => {
    expect(dealInfo('P', [], 100, 2)).toBeNull();
  });
  it('อัตโนมัติ: จำนวนถึงดีลเล็ก ลด 5% และบอกว่าสั่งอีก 3 ลังได้ดีลใหญ่', () => {
    const r = dealInfo('P', [small, big], 200, 2, 'auto', today)!;
    expect(r.hit!.name).toBe('เล็ก');
    expect(r.netUnit).toBe(1.9);
    expect(r.next!.name).toBe('ใหญ่');
    expect(r.needMore).toBe(3);
  });
  it('ดีลใหญ่: ราคาตั้ง 250/ลัง ลดต่อกัน 10% แล้ว 5%, แถมทุกครั้งที่ครบ, ต้นทุนจริงรวมแถมสินค้าเดิม', () => {
    const r = dealInfo('P', [small, big], 1000, 2, 'auto', today)!; // 10 ลัง = ครบ 2 ครั้ง
    expect(r.hit!.name).toBe('ใหญ่');
    expect(r.times).toBe(2);
    expect(r.listBase).toBe(2.5);
    expect(r.netUnit).toBeCloseTo(2.5 * 0.9 * 0.95, 4); // 2.1375
    expect(r.discPct).toBeCloseTo(14.5, 4);
    expect(r.freeBase).toBe(200); // แถมสินค้าเดิม 2 ลัง
    expect(r.freeItems).toEqual([{ proId: 'X', qty: 4, qtyBase: 40, unitName: 'กล่อง', unitNum: 10 }]);
    expect(r.effCost).toBeCloseTo((1000 * 2.1375) / 1200, 3);
    expect(r.cashPct).toBe(2);
  });
  it('เลือกดีลที่จำนวนยังไม่ถึง → ไม่ได้ดีล แต่บอกว่าต้องสั่งเพิ่ม', () => {
    const r = dealInfo('P', [small, big], 300, 2, 'ใหญ่', today)!;
    expect(r.hit).toBeNull();
    expect(r.needMore).toBe(2);
  });
  it('ไม่ใช้ดีล', () => {
    expect(dealInfo('P', [small, big], 1000, 2, 'none', today)!.netUnit).toBe(2);
  });
  it('นอกช่วงวันที่หรือปิดใช้ ไม่ถูกเลือก', () => {
    const expired = { ...small, validTo: '2026-01-31' };
    expect(dealInfo('P', [expired], 200, 2, 'auto', today)).toBeNull();
    expect(dealInfo('P', [{ ...small, active: false }], 200, 2, 'auto', today)).toBeNull();
  });
});
