import { approvalWhy, claimDeadline, cnAmount, cnNumber, DEFAULT_SETTINGS as S, lineDone, outOfWindow, overReturn, routeError, srOverdue, statusAfterInspect, lotCheck, lotNeedsApprover } from './rules';
import { parsePeers, parseRoles, checkDatabaseUrl } from './config';

const d = (s: string) => new Date(`${s}T00:00:00Z`);

describe('กำหนดเวลาแจ้งคืน', () => {
  it('ร้านสั่งผิด เกิน 14 วัน = นอกเงื่อนไข', () => {
    expect(outOfWindow('wrong_order', d('2026-10-01'), d('2026-10-20'), S).out).toBe(true);
    expect(outOfWindow('wrong_order', d('2026-10-10'), d('2026-10-20'), S).out).toBe(false);
  });
  it('ของเสียหาย/ส่งผิด เกิน 14 วัน = นอกเงื่อนไข; หมดอายุใช้ policy ไม่ใช่กำหนดนี้', () => {
    expect(outOfWindow('damaged', d('2026-09-01'), d('2026-10-01'), S).out).toBe(true);
    expect(outOfWindow('expired', d('2025-01-01'), d('2026-10-01'), S).out).toBe(false);
  });
});

describe('เส้นทาง', () => {
  it('ของหมดอายุกลับสต๊อกขายไม่ได้ (acceptance 3)', () => {
    expect(routeError('expired', 'restock', 'sellable', true)).toContain('หมดอายุ');
  });
  it('ของขายไม่ได้/ไม่ใช่ของเรา กลับสต๊อกไม่ได้; ส่งบริษัทได้', () => {
    expect(routeError('wrong_order', 'restock', 'unsellable', true)).toBeTruthy();
    expect(routeError('wrong_order', 'restock', 'sellable', false)).toBeTruthy();
    expect(routeError('expired', 'supplier', 'unsellable', true)).toBeNull();
  });
  it('กลับสต๊อก/ตัดทิ้ง ต้องพี่แจ็คอนุมัติ (เว้นพี่แจ็คทำเอง)', () => {
    expect(statusAfterInspect('restock', false, false)).toBe('pending_restock');
    expect(statusAfterInspect('restock', true, false)).toBe('restocked');
    expect(statusAfterInspect('writeoff', false, false)).toBe('pending_writeoff');
    expect(statusAfterInspect('supplier', false, false)).toBe('wait_supplier');
  });
});

describe('คืนเกินที่ซื้อ (acceptance 2)', () => {
  it('รวมการคืนครั้งก่อน', () => {
    expect(overReturn(10, 6, 5, true)).toContain('เกิน');
    expect(overReturn(10, 6, 4, true)).toBeNull();
  });
  it('ไม่ใช่ของเรา ไม่ตรวจ', () => {
    expect(overReturn(0, 0, 5, false)).toBeNull();
  });
});

describe('CN ลูกค้า', () => {
  it('ยอด = จำนวน × ราคาซื้อ − ของแถม แล้วหัก %', () => {
    expect(cnAmount([{ qtyBase: 10, priceBase: 50, promoDeduct: 30 }, { qtyBase: 2, priceBase: 100 }])).toEqual({ gross: 670, amount: 670 });
    expect(cnAmount([{ qtyBase: 10, priceBase: 100 }], 10)).toEqual({ gross: 1000, amount: 900 });
  });
  it('ต้องพี่แจ็คเมื่อ หัก % / เกิน 2,000 / ไม่มีของคืน', () => {
    expect(approvalWhy({ topic: 'return', amount: 1500, deductPct: 0 }, S)).toEqual([]);
    expect(approvalWhy({ topic: 'return', amount: 2500, deductPct: 10 }, S)).toEqual(['cn_pct', 'over_limit']);
    expect(approvalWhy({ topic: 'price_fix', amount: 100, deductPct: 0 }, S)).toEqual(['no_return']);
  });
  it('เลขที่ CN ปี พ.ศ. แยกชุดภาษี/ทั่วไป', () => {
    expect(cnNumber(true, 2026, 1)).toBe('CNV-2569-00001');
    expect(cnNumber(false, 2026, 12)).toBe('CN-2569-00012');
  });
});

describe('ส่งคืนบริษัท', () => {
  it('หมดสิทธิ์คืน = วันหมดอายุ + เดือนหลังหมดอายุ', () => {
    expect(claimDeadline(d('2026-03-31'), 2)!.toISOString().slice(0, 10)).toBe('2026-05-31');
  });
  it('เกิน SLA เมื่อส่งแล้วเกินกำหนดและยังไม่มีผล', () => {
    expect(srOverdue(d('2026-10-01'), 14, false, d('2026-10-20'))).toBe(true);
    expect(srOverdue(d('2026-10-01'), 14, true, d('2026-10-20'))).toBe(false);
  });
  it('บรรทัดจบเมื่อของถึงปลายทางและชดเชยไม่ค้าง', () => {
    expect(lineDone('restocked', 'done')).toBe(true);
    expect(lineDone('restocked', 'pending')).toBe(false);
    expect(lineDone('wait_supplier', 'na')).toBe(false);
  });
});

describe('config', () => {
  it('อ่านบทบาท/peer และกันชี้ schema อื่น', () => {
    expect(parseRoles('handler:ked,jack;cn_check:imm')).toEqual({ handler: ['ked', 'jack'], cn_check: ['imm'] });
    expect(parsePeers('core=http://x:4000/')).toEqual({ core: 'http://x:4000' });
    expect(() => checkDatabaseUrl('postgresql://u:p@h/db?schema=public')).toThrow();
    expect(checkDatabaseUrl('postgresql://u:p@h/db?schema=returns')).toContain('returns');
  });
});

describe('ล็อตของคืนเทียบล็อตที่ขาย', () => {
  const sold = [{ proId: 'P1', lot: 'L 2851' }, { proId: 'P2', lot: 'X' }];
  it('ตรง / ไม่ตรง / ไม่มีข้อมูล', () => {
    expect(lotCheck(sold, 'P1', 'l2851')).toBe('match');
    expect(lotCheck(sold, 'P1', 'L9999')).toBe('mismatch');
    expect(lotCheck(sold, 'P3', 'L2851')).toBe('no_data');
  });
  it('ไม่ตรง: คืนของให้ลูกค้าได้เอง รับคืนทางอื่นต้องผู้อนุมัติ', () => {
    expect(lotNeedsApprover('match', 'restock', 'cn')).toBe(false);
    expect(lotNeedsApprover('mismatch', 'customer', 'return_goods')).toBe(false);
    expect(lotNeedsApprover('mismatch', 'supplier', 'wait')).toBe(true);
    expect(lotNeedsApprover('no_data', 'customer', 'cn')).toBe(true);
  });
});
