import { checkControlInput, checkRules, checkTemplate, effectiveRules, mergeRules, ruleFor } from './pharmacy';

describe('กฎยาควบคุม', () => {
  const rules = effectiveRules(null);
  it('ค่าเริ่ม: ยาอันตรายถาม, ควบคุมพิเศษบังคับเภสัชกร, ยาสามัญไม่ถาม', () => {
    expect(ruleFor(rules, 'DANGEROUS')!.pharmacist).toBe('ask');
    expect(ruleFor(rules, 'SPECIAL_CONTROLLED')!.pharmacist).toBe('required');
    expect(ruleFor(rules, 'HOUSEHOLD')).toBeNull();
    expect(ruleFor(rules, null)).toBeNull();
  });
  it('ค่าที่ตั้งทับค่าเริ่ม / ปิดทุกช่อง = ไม่ใช่ยาควบคุม', () => {
    const r = effectiveRules({ DANGEROUS: { buyerName: 'required' }, NARCOTIC: { buyerName: 'off', buyerIdNo: 'off', pharmacist: 'off', reason: 'off' } });
    expect(r.DANGEROUS).toEqual({ buyerName: 'required', buyerIdNo: 'off', pharmacist: 'off', reason: 'off' });
    expect(ruleFor(r, 'NARCOTIC')).toBeNull();
  });
  it('รวมหลายรายการ = เข้มที่สุด', () => {
    expect(mergeRules([rules.DANGEROUS, rules.SPECIAL_CONTROLLED])).toEqual({ buyerName: 'ask', buyerIdNo: 'ask', pharmacist: 'required', reason: 'ask' });
    expect(mergeRules([])).toBeNull();
  });
  it('ตรวจรูปแบบที่ตั้ง', () => {
    expect(checkRules({ dangerous: {} }).error).toBeTruthy();
    expect(checkRules({ DANGEROUS: { pharmacist: 'must' } }).error).toBeTruthy();
    expect(checkRules({ DANGEROUS: { pharmacist: 'required' } }).data!.DANGEROUS.buyerName).toBe('off');
  });
  it('ค่าที่กรอกตอนขาย', () => {
    expect(checkControlInput(rules.SPECIAL_CONTROLLED, {}).error).toMatch(/เภสัชกร/);
    expect(checkControlInput(rules.SPECIAL_CONTROLLED, { pharmacist: 'ภก.เอ' }).data).toEqual({ buyerName: null, buyerIdNo: null, pharmacist: 'ภก.เอ', reason: null });
    expect(checkControlInput(rules.DANGEROUS, { buyerIdNo: '1234567890123' }).error).toMatch(/หลักตรวจสอบ/);
    expect(checkControlInput(rules.DANGEROUS, { buyerIdNo: '1-1037-00000-00-9' }).error).toBeTruthy();
    expect(checkControlInput(rules.DANGEROUS, { buyerIdNo: '1-1111-11111-11-9' }).data!.buyerIdNo).toBe('1111111111119');
    expect(checkControlInput({ buyerName: 'off', buyerIdNo: 'off', pharmacist: 'off', reason: 'off' }, { buyerName: 'x' }).data!.buyerName).toBeNull();
  });
});

describe('แบบฉลาก', () => {
  it('ตรวจ', () => {
    expect(checkTemplate({ name: 'a', widthMm: 10, heightMm: 50, fields: [{ key: 'name' }] }, false).error).toMatch(/ขนาด/);
    expect(checkTemplate({ name: 'a', widthMm: 70, heightMm: 50, fields: [] }, false).error).toBeTruthy();
    expect(checkTemplate({ name: 'a', widthMm: 70, heightMm: 50, fields: [{ key: 'x' }] }, false).error).toMatch(/ไม่รู้จัก/);
    expect(checkTemplate({ name: 'a', widthMm: 70, heightMm: 50, fields: [{ key: 'name' }, { key: 'name' }] }, false).error).toMatch(/ซ้ำ/);
    expect(checkTemplate({ name: ' a ', widthMm: 70, heightMm: 50, fields: [{ key: 'usage', size: 12, bold: 1 }] }, false).data).toEqual({ name: 'a', widthMm: 70, heightMm: 50, fields: [{ key: 'usage', show: true, size: 12, bold: true }] });
    expect(checkTemplate({ isDefault: true }, true).data).toEqual({ isDefault: true });
  });
});
