import { BadRequestException } from '@nestjs/common';
import { DEFAULT_SALE_TYPES, checkSaleTypes, effectiveSettings } from './settings';

const db = (rows: { scopeType: string; key: string; value: unknown }[]) => ({ posSetting: { findMany: async () => rows.map((r) => ({ ...r, scopeId: 'x' })) } }) as any;

describe('ประเภทการขาย (SRC-0121)', () => {
  it('ค่าเริ่ม = ขายหน้าร้าน ต้องมีกะ ใบเสร็จ (เหมือนเดิม)', async () => {
    const s = await effectiveSettings(db([]), 'b', 't');
    expect(s.sale_type).toBe('RETAIL');
    expect(s.require_shift).toBe(true);
    expect(s.default_doc_kind).toBe('pos');
    expect(s.sale_type_info.name).toBe('ขายหน้าร้าน');
    expect(s.default_delivery_method).toBe('ซื้อหน้าร้าน');
  });

  it('เครื่องเลือกขายส่ง = ไม่มีกะ ใบส่งสินค้า · ทับค่าสาขา', async () => {
    const s = await effectiveSettings(db([{ scopeType: 'branch', key: 'require_shift', value: true }, { scopeType: 'terminal', key: 'sale_type', value: 'WHOLESALE' }]), 'b', 't');
    expect(s.require_shift).toBe(false);
    expect(s.default_doc_kind).toBe('delivery');
  });

  it('ปุ่มชำระเงิน: หน้าร้าน = แสดง · ขายส่ง = ซ่อน · เครื่องเปิดเองได้', async () => {
    expect((await effectiveSettings(db([]), 'b', 't')).allow_payment).toBe(true);
    expect((await effectiveSettings(db([{ scopeType: 'terminal', key: 'sale_type', value: 'WHOLESALE' }]), 'b', 't')).allow_payment).toBe(false);
    expect((await effectiveSettings(db([{ scopeType: 'terminal', key: 'sale_type', value: 'WHOLESALE' }, { scopeType: 'terminal', key: 'allow_payment', value: true }]), 'b', 't')).allow_payment).toBe(true);
    expect((await effectiveSettings(db([{ scopeType: 'terminal', key: 'allow_payment', value: false }]), 'b', 't')).allow_payment).toBe(false);
  });

  it('ค่าเฉพาะเครื่องทับค่าของประเภท', async () => {
    const s = await effectiveSettings(db([{ scopeType: 'terminal', key: 'sale_type', value: 'WHOLESALE' }, { scopeType: 'terminal', key: 'require_shift', value: true }]), 'b', 't');
    expect(s.require_shift).toBe(true);
    expect(s.default_doc_kind).toBe('delivery');
  });

  it('ประเภทที่ตั้งเอง: ระดับราคา + การจัดส่งเริ่ม · การจัดส่งไม่อยู่ในรายการ = ตัวแรก', async () => {
    const types = [...DEFAULT_SALE_TYPES, { code: 'ONLINE', name: 'ออนไลน์', requireShift: false, docKind: 'pos', priceLevel: 'P3', deliveryMethod: 'ขนส่งเอกชน' }];
    let s = await effectiveSettings(db([{ scopeType: 'branch', key: 'sale_types', value: types }, { scopeType: 'terminal', key: 'sale_type', value: 'ONLINE' }]), 'b', 't');
    expect(s.default_price_level).toBe('P3');
    expect(s.default_delivery_method).toBe('ขนส่งเอกชน');
    s = await effectiveSettings(db([{ scopeType: 'branch', key: 'sale_types', value: types }, { scopeType: 'branch', key: 'delivery_methods', value: ['มารับเอง'] }, { scopeType: 'terminal', key: 'sale_type', value: 'ONLINE' }]), 'b', 't');
    expect(s.default_delivery_method).toBe('มารับเอง');
  });

  it('รหัสไม่อยู่ในรายการ = ใช้ค่าสาขาตามเดิม', async () => {
    const s = await effectiveSettings(db([{ scopeType: 'branch', key: 'require_shift', value: false }, { scopeType: 'terminal', key: 'sale_type', value: 'NOPE' }]), 'b', 't');
    expect(s.sale_type_info).toBeNull();
    expect(s.require_shift).toBe(false);
  });

  it('ตรวจรายการ', () => {
    expect(checkSaleTypes([{ code: ' retail ', name: 'ก', requireShift: true, docKind: 'pos' }])[0]).toEqual({ code: 'RETAIL', name: 'ก', requireShift: true, docKind: 'pos', priceLevel: '', deliveryMethod: '' });
    expect(() => checkSaleTypes([])).toThrow(BadRequestException);
    expect(() => checkSaleTypes([{ code: 'A', name: 'ก', requireShift: true, docKind: 'pos' }, { code: 'a', name: 'ข', requireShift: true, docKind: 'pos' }])).toThrow(/ซ้ำ/);
    expect(() => checkSaleTypes([{ code: 'A', name: 'ก', requireShift: 'y', docKind: 'pos' }])).toThrow(/true\/false/);
    expect(() => checkSaleTypes([{ code: 'A', name: 'ก', requireShift: true, docKind: 'cash' }])).toThrow(/pos หรือ delivery/);
  });
});
