import { coreConfirm, customerCorePayload, diffProfile, extProfile, phoneDigits, profileOf } from './customer-profile';
import { legacyKey } from './customers-ext';

const base = {
  code: 'C000123', legacyCode: null, displayName: 'ร้านยาสุขใจ', approval: 'approved',
  party: { kind: 'org', taxId: null, branchNo: null, addresses: [{ kind: 'shipping', isDefault: true, line1: '1 ถ.หลัก', line2: null, lat: '13.700001', lng: '100.500002' }], contacts: [{ name: 'สมชาย ใจดี', phone: '081-234-5678', email: null, lineId: 'sc' }] },
  documents: [{ kind: 'storefront_photo', url: 'https://x/a.jpg', active: true }],
  account: null, customerType: { code: 'PHARMACY', name: 'ร้านยา' }, priceLevel: { code: 'P4' },
};

describe('extProfile', () => {
  it('ชื่อร้านมาก่อนชื่อคน และคำนวณชื่อใหม่ทั้งชุด', () => {
    expect(extProfile({ storeName: ' ร้าน  ก ', firstName: 'สม', lastName: 'ใจ' })).toEqual({ displayName: 'ร้าน ก', kind: 'org', contactName: 'สม ใจ' });
    expect(extProfile({ titleName: 'นาย', firstName: 'สม', lastName: 'ใจ' })).toMatchObject({ displayName: 'นาย สม ใจ', kind: 'person' });
  });
  it('ส่งเฉพาะช่องที่มี — ช่องที่ไม่ส่งไม่อยู่ใน profile', () => {
    expect(extProfile({ phone: '0812345678' })).toEqual({ phone: '0812345678' });
  });
  it('พิกัด 0,0 = ไม่มีพิกัด, ส่งข้างเดียว = ผิด, เลขภาษีต้อง 13 หลัก', () => {
    expect(extProfile({ latitude: 0, longitude: 0 })).toEqual({ lat: null, lng: null });
    expect(() => extProfile({ latitude: 13.7 })).toThrow();
    expect(() => extProfile({ taxId: '123' })).toThrow();
  });
});

describe('diffProfile', () => {
  it('ไม่นับช่องว่าง/null ต่างกัน และพิกัดปัดเศษ', () => {
    const cur = profileOf(base);
    expect(diffProfile(cur, { address2: '', lat: 13.700001, lng: 100.500002, phone: '081-234-5678' })).toEqual([]);
    expect(diffProfile(cur, { phone: '0899999999' })).toEqual([{ field: 'phone', label: 'เบอร์โทร', from: '081-234-5678', to: '0899999999' }]);
  });
});

describe('core', () => {
  it('confirm: pending/rejected ส่งเสมอ, approved = yes เฉพาะมีบัญชี ecommerce (ลูกค้าเดิม New ไม่แตะ)', () => {
    expect(coreConfirm({ approval: 'pending' })).toBe('pending');
    expect(coreConfirm({ approval: 'rejected' })).toBe('no');
    expect(coreConfirm({ approval: 'approved', account: null })).toBeUndefined();
    expect(coreConfirm({ approval: 'approved', account: { username: 'a' } })).toBe('yes');
  });
  it('payload: ระดับราคา → priceKey, ประเภท → ชื่อแบบ core, ไม่มี username/password/coin, ไม่มีรหัส MemberSoft ใช้รหัสใหม่', () => {
    const p: any = customerCorePayload(base);
    expect(p).toMatchObject({ cusIdMembersoft: 'C000123', storeName: 'ร้านยาสุขใจ', fullName: 'สมชาย ใจดี', priceKey: '4', typeName: 'ลูกค้าร้านยา', latitude: 13.700001, storefrontPhoto: 'https://x/a.jpg' });
    expect(p).not.toHaveProperty('confirm');
    for (const k of ['username', 'password', 'coin', 'reference']) expect(p).not.toHaveProperty(k);
  });
  it('เบอร์และรหัส MemberSoft เทียบกันแบบปกติ', () => {
    expect(phoneDigits('+66 81-234-5678')).toBe('0812345678');
    expect(legacyKey(' 00123 ')).toBe('123');
    expect(legacyKey('c001')).toBe('C001');
  });
});
