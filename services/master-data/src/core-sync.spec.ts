import { corePayload } from './core-sync';

const unit = (o: any) => ({ status: 'active', isBase: false, label: null, barcodes: [], ...o });
const P = (o: any = {}) => ({
  nameTh: 'พาราเซตามอล',
  nameEn: null,
  units: [
    unit({ uom: { nameTh: 'แผง' }, factorToBase: 1, isBase: true, barcodes: [{ code: '885001', isPrimary: true }] }),
    unit({ uom: { nameTh: 'กล่อง' }, factorToBase: '10', barcodes: [{ code: '885002', isPrimary: true }, { code: '885009', active: false }] }),
    unit({ uom: { nameTh: 'ลัง' }, factorToBase: 100, status: 'inactive' }),
  ],
  categories: [{ category: { nameTh: 'แก้ปวด', categoryType: { code: 'LEGACY_GROUP' } } }, { category: { nameTh: 'X', categoryType: { code: 'SYMPTOM' } } }],
  shelfLocation: { code: '1018', name: 'ชั้น A', sortOrder: 3 },
  shelfSlot: 2,
  ...o,
});

describe('corePayload', () => {
  it('หน่วยที่ใช้งาน + ตัวคูณ + บาร์โค้ด + กลุ่มเดิม + จุดวาง', () => {
    expect(corePayload(P())).toEqual({
      nameThai: 'พาราเซตามอล',
      nameEnglish: null,
      barcode: '885001',
      typeName: 'แก้ปวด',
      units: [{ unitName: 'แผง', unitNum: 1 }, { unitName: 'กล่อง', unitNum: 10 }],
      barcodes: [{ barcode: '885001', unitName: 'แผง' }, { barcode: '885002', unitName: 'กล่อง' }],
      removedBarcodes: ['885009'],
      shelf: { code: '1018', name: 'ชั้น A', sortOrder: 3, slot: 2 },
    });
  });
  it('ไม่มีกลุ่มเดิม = ไม่ส่ง typeName · ไม่มีจุดวาง = shelf null · ใช้ label แทนชื่อหน่วย', () => {
    const p = corePayload(P({ categories: [], shelfLocation: null, units: [unit({ uom: { nameTh: 'ชิ้น' }, label: 'ซอง', factorToBase: 1, isBase: true })] }));
    expect(p).not.toHaveProperty('typeName');
    expect(p.shelf).toBeNull();
    expect(p.units).toEqual([{ unitName: 'ซอง', unitNum: 1 }]);
    expect(p.barcode).toBeNull();
  });
  it('ตัวคูณทศนิยม / ชื่อหน่วยซ้ำ = error (core รับไม่ได้)', () => {
    expect(() => corePayload(P({ units: [unit({ uom: { nameTh: 'กรัม' }, factorToBase: 1, isBase: true }), unit({ uom: { nameTh: 'ขีด' }, factorToBase: 2.5 })] }))).toThrow('ไม่ใช่จำนวนเต็ม');
    expect(() => corePayload(P({ units: [unit({ uom: { nameTh: 'ชิ้น' }, factorToBase: 1 }), unit({ uom: { nameTh: 'ชิ้น' }, factorToBase: 6 })] }))).toThrow('ชื่อหน่วยซ้ำ');
  });
});
