import {
  autoApproval,
  receivableStatuses,
  canTransition,
  needsApproval,
  poCashDisc,
  poGross,
  receiptExceptions,
  remainingBase,
  statusAfterCheck,
  statusAfterReceipt,
} from './rules';
import { formatDocNo } from './common/doc-number';
import { parsePeers, parseRoles, checkDatabaseUrl } from './config';

const line = (o: Partial<{ qtyBase: number; freeBase: number; netPrice: number; receivedBase: number; closed: boolean }>) => ({
  qtyBase: 100, freeBase: 0, netPrice: 2, receivedBase: 0, closed: false, ...o,
});

describe('สถานะ PO', () => {
  it('อนุญาตตามแผนภาพ spec ข้อ 4', () => {
    expect(canTransition('draft', 'pending_approval')).toBe(true);
    expect(canTransition('pending_approval', 'approved')).toBe(true);
    expect(canTransition('approved', 'sent')).toBe(true);
    expect(canTransition('draft', 'approved')).toBe(false);
    expect(canTransition('closed', 'draft')).toBe(false);
  });
  it('รับครบเมื่อทุกบรรทัดจบ (รวมของแถม และบรรทัดที่ปิดยอด)', () => {
    expect(statusAfterReceipt([line({ receivedBase: 100 }), line({ closed: true })])).toBe('fully_received');
    expect(statusAfterReceipt([line({ freeBase: 10, receivedBase: 100 })])).toBe('partially_received');
  });
});

describe('ยอดเงิน', () => {
  it('ไม่นับบรรทัดที่ปิดโดยไม่ได้รับ', () => {
    expect(poGross([line({}), line({ closed: true })])).toBe(200);
    // ปิดยอดค้างหลังรับไปครึ่งหนึ่ง → นับเฉพาะที่รับ
    expect(poGross([line({ closed: true, receivedBase: 50 })])).toBe(100);
    // ซื้อ 100 แถม 10 รับ 55 แล้วปิด → ส่วนที่ซื้อจริง 50 (ของแถมไม่นับ)
    expect(poGross([line({ freeBase: 10, closed: true, receivedBase: 55 })])).toBe(100);
  });
  it('ส่วนลดเงินสดเฉพาะเมื่อจ่ายสด', () => {
    expect(poCashDisc(15796.03, true, 2)).toBe(315.92);
    expect(poCashDisc(15796.03, false, 2)).toBe(0);
  });
  it('ยอดค้างรับรวมของแถม', () => {
    expect(remainingBase(line({ freeBase: 10, receivedBase: 30 }))).toBe(80);
  });
});

describe('ความต่างตอนรับ (spec ข้อ 5)', () => {
  const base = { remaining: 100, qty: 100, poPrice: 2, invoicePrice: 2, minExpiryMonths: 12, isRetro: false, now: new Date('2026-11-01') };
  it('ตรงทุกอย่าง = ไม่มีความต่าง', () => {
    expect(receiptExceptions({ ...base, expDate: new Date('2028-11-01') })).toEqual([]);
  });
  it('ของขาด/ราคาต่ำกว่า ผู้รับบันทึกเองได้', () => {
    const ex = receiptExceptions({ ...base, qty: 80, invoicePrice: 1.9 });
    expect(ex.map((e) => e.type)).toEqual(['ของขาด', 'ราคาต่ำกว่า PO']);
    expect(needsApproval(ex)).toBe(false);
  });
  it('ราคาต่างไม่เกิน 0.05% ถือว่าตรง; สูงกว่านั้นเข้าสต๊อกได้แต่ส่งตรวจ+อนุมัติตามหลัง', () => {
    expect(receiptExceptions({ ...base, invoicePrice: 2.001 })).toEqual([]);
    expect(receiptExceptions({ ...base, invoicePrice: 1.999 })).toEqual([]);
    const ex = receiptExceptions({ ...base, invoicePrice: 2.0011 });
    expect(ex.map((e) => e.type)).toEqual(['ราคาสูงกว่า PO']);
    expect(needsApproval(ex)).toBe(false);
    const lines = [{ exceptions: ex.map((e) => e.type) }];
    expect(statusAfterCheck(lines, null, false)).toBe('wait_approve');
    expect(statusAfterCheck(lines, 'jack', false)).toBe('checked');
    expect(statusAfterCheck([{ exceptions: [] }], null, false)).toBe('checked');
    expect(statusAfterCheck([{ exceptions: [] }], null, true)).toBe('wait_approve');
  });
  it('ของเกิน/หมดอายุสั้น ต้องอนุมัติก่อนเข้าสต๊อก', () => {
    expect(needsApproval(receiptExceptions({ ...base, qty: 120 }))).toBe(true);
    expect(needsApproval(receiptExceptions({ ...base, expDate: new Date('2027-05-01') }))).toBe(true);
  });
  it('รับของไม่มี PO ต้องผู้อนุมัติเสมอ (VAL-0008 X-09)', () => {
    expect(receiptExceptions({ ...base, isRetro: true })[0]).toEqual({ type: 'รับไม่มี PO', self: false });
  });
});

describe('config', () => {
  it('อ่านบทบาทและ URL', () => {
    expect(parseRoles('approver:jack,su; receiver:ked')).toEqual({ approver: ['jack', 'su'], receiver: ['ked'] });
    expect(parsePeers('inventory=http://a:1/,finance=http://b:2')).toEqual({ inventory: 'http://a:1', finance: 'http://b:2' });
  });
  it('ไม่ยอมชี้ schema อื่น', () => {
    expect(() => checkDatabaseUrl('postgresql://u:p@h:5432/d?schema=public')).toThrow();
    expect(checkDatabaseUrl('postgresql://u:p@h:5432/d?schema=purchasing')).toContain('purchasing');
  });
  it('เลขเอกสาร', () => {
    expect(formatDocNo('PO', 2026, 12)).toBe('PO-2026-000012');
  });
});

describe('รูปแบบการอนุมัติ/ส่งต่อ (ตั้งได้)', () => {
  it('always: ทุกใบต้องรออนุมัติ แม้ผู้อนุมัติส่งเอง', () => {
    expect(autoApproval('always', null, true, 100).auto).toBe(false);
    expect(autoApproval('always', 1000, false, 100).auto).toBe(false);
  });
  it('self: ผู้อนุมัติส่งเอง = อนุมัติในตัว · ผู้สั่งซื้อทั่วไปยังต้องรอ', () => {
    expect(autoApproval('self', null, true, 1e9)).toEqual({ auto: true, reason: 'ผู้อนุมัติสร้างเอง' });
    expect(autoApproval('self', null, false, 1)).toEqual({ auto: false, reason: null });
  });
  it('limit: ยอดไม่เกินวงเงินอนุมัติเอง · เกินวงเงินต้องรอ · ไม่ตั้งวงเงิน = ไม่มีอนุมัติอัตโนมัติจากยอด', () => {
    expect(autoApproval('limit', 5000, false, 5000).auto).toBe(true);
    expect(autoApproval('limit', 5000, false, 5000.01).auto).toBe(false);
    expect(autoApproval('limit', null, false, 1).auto).toBe(false);
    expect(autoApproval('limit', 5000, true, 9e6).auto).toBe(true); // ผู้อนุมัติ = self
  });
  it('none: ไม่ต้องอนุมัติเลย', () => {
    expect(autoApproval('none', null, false, 9e9).auto).toBe(true);
  });
  it('โหมด skip รับของได้ตั้งแต่อนุมัติแล้ว · โหมดอื่นต้องส่งผู้แทนก่อน', () => {
    expect(receivableStatuses('skip')).toContain('approved');
    expect(receivableStatuses('full')).not.toContain('approved');
    expect(receivableStatuses('merged')).not.toContain('approved');
    expect(receivableStatuses('merged')).toContain('agreed');
  });
});

describe('รับสินค้า: วันหมดอายุไกล + สรุปการแก้ใบรับ', () => {
  const { expiryTooFar, receiptChanges } = require('./rules');
  const now = new Date('2026-12-14T05:00:00Z');
  it('เกิน 3 ปีจากวันรับ = เตือน, พอดี 3 ปี/ว่าง = ไม่เตือน', () => {
    expect(expiryTooFar('2029-12-15', now)).toBe(true);
    expect(expiryTooFar('2569-06-01', now)).toBe(true); // คีย์ปี พ.ศ.
    expect(expiryTooFar('2029-12-14', now)).toBe(false);
    expect(expiryTooFar(null, now)).toBe(false);
  });
  it('บอกเฉพาะช่องที่เปลี่ยน', () => {
    const l = { id: 'a', proId: 'P1', qtyBase: 10, unitPrice: 5, lotNo: 'L1', expDate: '2028-01-01', locationCode: 'A-01' };
    expect(receiptChanges({ invoiceNo: 'INV1', vat: true, lines: [l] }, { invoiceNo: 'INV1', vat: true, lines: [{ ...l }] })).toEqual([]);
    expect(receiptChanges({ invoiceNo: 'INV1', vat: true, lines: [l] }, { invoiceNo: 'INV2', vat: true, lines: [{ ...l, qtyBase: 8, lotNo: 'L2' }] })).toEqual([
      'เลขที่ Invoice INV1 → INV2',
      'P1: จำนวน 10 → 8, ล็อต L1 → L2',
    ]);
  });
});
