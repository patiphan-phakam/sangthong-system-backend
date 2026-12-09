import { bangkokParts, checkKeymap, checkPattern, computeTotals, formatDocNo, periodKey, settle } from './rules';
import { cashRound, checkBuyer, promptPayId, thaiId13 } from './rules';

describe('เลขที่เอกสาร', () => {
  const parts = { y: 2026, m: 12, d: 9 };
  it('แทน token ครบ ทั้ง ค.ศ. และ พ.ศ.', () => {
    expect(formatDocNo('TV{BB}{MM}-{SEQ:5}', { seq: 1, parts, branch: 'HQ', terminal: 'P01' })).toBe('TV6912-00001');
    expect(formatDocNo('{BRANCH}-{TERMINAL}/{YYYY}{MM}{DD}/{SEQ:4}', { seq: 27, parts, branch: 'HQ', terminal: 'P02' })).toBe('HQ-P02/20261209/0027');
    expect(formatDocNo('INV{BBBB}-{SEQ}', { seq: 123456, parts, branch: 'HQ', terminal: 'P01' })).toBe('INV2569-123456');
    expect(formatDocNo('R{YY}{SEQ:3}', { seq: 5, parts, branch: 'HQ', terminal: 'P01' })).toBe('R26005');
  });
  it('รอบรีเซ็ต', () => {
    expect(periodKey('never', parts)).toBe('');
    expect(periodKey('year', parts)).toBe('2026');
    expect(periodKey('month', parts)).toBe('2026-12');
    expect(periodKey('day', parts)).toBe('2026-12-09');
  });
  it('รูปแบบที่ทำให้เลขชนกันถูกปฏิเสธ', () => {
    expect(checkPattern('TV{BB}{MM}-{SEQ:5}', 'branch', 'month')).toEqual([]);
    expect(checkPattern('TV-{SEQ:5}', 'branch', 'month').join()).toContain('รีเซ็ตรายเดือน');
    expect(checkPattern('TV{BB}-{SEQ:5}', 'branch', 'day').join()).toContain('รีเซ็ตรายวัน');
    expect(checkPattern('TV{BB}{MM}-{SEQ:5}', 'terminal', 'month').join()).toContain('{TERMINAL}');
    expect(checkPattern('TV{MM}', 'branch', 'never').join()).toContain('{SEQ}');
    expect(checkPattern('TV{SEQ}{SEQ}', 'branch', 'never').join()).toContain('1 ตัวพอดี');
    expect(checkPattern('TV{XX}{SEQ}', 'branch', 'never').join()).toContain('ไม่รู้จัก');
    expect(checkPattern('ใบ{SEQ}', 'branch', 'never').join()).toContain('ข้อความคงที่');
    expect(checkPattern('A{SEQ:4}', 'branch', 'never')).toEqual([]);
  });
  it('วันที่ตามเวลาไทย (ข้ามเที่ยงคืน UTC)', () => {
    expect(bangkokParts(new Date('2026-12-31T18:30:00Z'))).toEqual({ y: 2027, m: 1, d: 1 });
    expect(bangkokParts(new Date('2026-12-09T03:00:00Z'))).toEqual({ y: 2026, m: 12, d: 9 });
  });
});

describe('ยอดบิล / VAT', () => {
  it('VAT ใน: ถอด VAT จากราคารวม', () => {
    const t = computeTotals([{ qty: 1, unitPrice: 107, discountPerUnit: 0, vatRate: 7 }], 'inclusive', 0);
    expect(t).toMatchObject({ itemsTotal: 107, beforeVat: 100, vatAmount: 7, total: 107 });
  });
  it('VAT นอก: บวก VAT ท้ายบิล (แบบระบบอ้างอิง 20 → 21.40)', () => {
    const t = computeTotals([{ qty: 1, unitPrice: 20, discountPerUnit: 0, vatRate: 7 }], 'exclusive', 0);
    expect(t).toMatchObject({ beforeVat: 20, vatAmount: 1.4, total: 21.4 });
  });
  it('ไม่มี VAT', () => {
    const t = computeTotals([{ qty: 2, unitPrice: 20, discountPerUnit: 0, vatRate: 7 }], 'none', 0);
    expect(t).toMatchObject({ vatAmount: 0, total: 40, exemptAmount: 40 });
  });
  it('ส่วนลดรายแถว + ท้ายบิล กระจายตามสัดส่วน สินค้ายกเว้น VAT ไม่ถูกคิด', () => {
    const t = computeTotals(
      [
        { qty: 2, unitPrice: 60, discountPerUnit: 5, vatRate: 7 }, // 110
        { qty: 1, unitPrice: 90, discountPerUnit: 0, vatRate: 0 }, // 90 ยกเว้น
      ],
      'inclusive',
      20,
    );
    expect(t.lines.map((l) => l.lineTotal)).toEqual([110, 90]);
    expect(t.itemsTotal).toBe(200);
    expect(t.billDiscount).toBe(20);
    // ส่วนลด 20: กลุ่ม 0% ได้ 9 (90/200) กลุ่ม 7% ได้ 11
    expect(t.exemptAmount).toBe(81);
    expect(t.vatAmount).toBe(6.48); // 99 × 7/107
    expect(t.total).toBe(180);
  });
  it('ส่วนลดท้ายบิลเกินยอด = ลดเหลือ 0', () => {
    expect(computeTotals([{ qty: 1, unitPrice: 50, discountPerUnit: 0, vatRate: 7 }], 'inclusive', 80).total).toBe(0);
  });
});

describe('รับชำระ', () => {
  it('เงินสดทอนได้', () => {
    expect(settle(21.4, [{ kind: 'cash', amount: 100 }])).toEqual({ received: 100, change: 78.6, applied: [21.4] });
  });
  it('แยกจ่าย โอน + เงินสด', () => {
    expect(settle(500, [{ kind: 'transfer', amount: 300 }, { kind: 'cash', amount: 500 }])).toEqual({ received: 800, change: 300, applied: [300, 200] });
  });
  it('รับไม่ครบ / โอนเกินยอด ไม่ได้', () => {
    expect(settle(100, [{ kind: 'cash', amount: 50 }]).error).toContain('ไม่ครบ');
    expect(settle(100, [{ kind: 'qr', amount: 150 }]).error).toContain('เฉพาะเงินสด');
    expect(settle(100, []).error).toContain('อย่างน้อย');
  });
});

describe('\u0e1b\u0e38\u0e48\u0e21\u0e25\u0e31\u0e14', () => {
  it('ok + dedupe', () => {
    expect(checkKeymap({ pay: ['F12', 'F12'], 'line.delete': [], 'pay.method:CASH': ['Alt+1'] })).toEqual({ keys: { pay: ['F12'], 'line.delete': [], 'pay.method:CASH': ['Alt+1'] } });
  });
  it('reject bad shapes', () => {
    expect(checkKeymap([]).error).toBeTruthy();
    expect(checkKeymap({ pay: 'F12' }).error).toBeTruthy();
    expect(checkKeymap({ pay: ['Ctrl+'] }).error).toBeTruthy();
    expect(checkKeymap({ pay: ['F1', 'F2', 'F3', 'F4'] }).error).toBeTruthy();
    expect(checkKeymap({ 'Bad id': ['F1'] }).error).toBeTruthy();
  });
});

describe('ปัดเศษเงินสด', () => {
  it('ไม่ปัด', () => expect(cashRound(12.37, 'none')).toBe(12.37));
  it('ปัดลง 0.25 / 0.50 / 1', () => {
    expect(cashRound(12.37, 'down_0.25')).toBe(12.25);
    expect(cashRound(12.37, 'down_0.50')).toBe(12);
    expect(cashRound(12.99, 'down_1')).toBe(12);
    expect(cashRound(12.5, 'down_0.50')).toBe(12.5);
  });
  it('ปัดใกล้สุด', () => {
    expect(cashRound(12.37, 'nearest_0.25')).toBe(12.25);
    expect(cashRound(12.38, 'nearest_0.25')).toBe(12.5);
    expect(cashRound(12.5, 'nearest_1')).toBe(13);
    expect(cashRound(12.49, 'nearest_1')).toBe(12);
  });
  it('ค่าไม่รู้จัก = ไม่ปัด', () => expect(cashRound(1.11, 'up_1')).toBe(1.11));
});

describe('ผู้ซื้อในใบกำกับภาษีเต็มรูป', () => {
  it('เลข 13 หลัก', () => {
    expect(thaiId13('1-1111-11111-11-9').value).toBe('1111111111119');
    expect(thaiId13('1111111111110').error).toBeTruthy();
    expect(thaiId13('123').error).toBeTruthy();
  });
  it('ชื่อ + ที่อยู่ บังคับ, สาขาเติม 0', () => {
    expect(checkBuyer({ buyerName: 'บริษัท ก', buyerAddress: '' }).error).toMatch(/ที่อยู่/);
    expect(checkBuyer({ buyerName: '', buyerAddress: 'x' }).error).toMatch(/ชื่อ/);
    expect(checkBuyer({ buyerName: 'บริษัท ก', buyerAddress: 'x', buyerTaxId: '1111111111110' }).error).toMatch(/หลักตรวจสอบ/);
    expect(checkBuyer({ buyerName: 'บริษัท ก', buyerAddress: 'x', buyerBranchNo: '12a' }).error).toMatch(/สาขา/);
    const ok = checkBuyer({ buyerName: 'บริษัท ก', buyerAddress: '1 ถ.ทดสอบ', buyerTaxId: '1111111111119', buyerBranchNo: '0' });
    expect(ok.data).toEqual({ buyerName: 'บริษัท ก', buyerTaxId: '1111111111119', buyerBranchNo: '00000', buyerAddress: '1 ถ.ทดสอบ' });
  });
});

import { checkConsentInput, checkConsentText, consentOf, DEFAULT_CONSENT } from './consent';
describe('health consent', () => {
  it('ข้อความต้องยาวพอ', () => {
    expect(checkConsentText('สั้น').error).toBeTruthy();
    expect(checkConsentText('  ' + 'ก'.repeat(30) + '  ').value).toBe('ก'.repeat(30));
  });
  it('ต้องอ้างฉบับปัจจุบัน + วิธี', () => {
    expect(checkConsentInput({ method: 'verbal', version: 2 }, 2).method).toBe('verbal');
    expect(checkConsentInput({ method: 'signed', version: 1 }, 2).error).toMatch('ฉบับที่ 2');
    expect(checkConsentInput({ method: 'email', version: 2 }, 2).error).toBeTruthy();
    expect(checkConsentInput(undefined, 1).error).toBeTruthy();
  });
  it('ไม่มีค่าตั้ง = ข้อความเริ่มต้น', () => {
    expect(consentOf(null).version).toBe(DEFAULT_CONSENT.version);
    expect(consentOf({ value: { version: 3, text: 'x' } }).version).toBe(3);
  });
});
describe('promptPayId', () => {
  it('รับเบอร์มือถือ / เลข 13 หลัก / e-Wallet และตัดขีด', () => {
    expect(promptPayId('081-234-5678').value).toBe('0812345678');
    expect(promptPayId('1-1111-11111-11-9').value).toBe('1111111111119');
    expect(promptPayId('123456789012345').value).toBe('123456789012345');
    expect(promptPayId('  ').value).toBe('');
  });
  it('ปฏิเสธรูปแบบผิด', () => {
    expect(promptPayId('0212345678').error).toBeTruthy();
    expect(promptPayId('1111111111110').error).toBeTruthy();
    expect(promptPayId('12345').error).toBeTruthy();
    expect(promptPayId('08x2345678').error).toBeTruthy();
  });
});
