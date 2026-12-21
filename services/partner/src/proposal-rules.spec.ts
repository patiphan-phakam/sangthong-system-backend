import { cleanDocument, cleanProposal, safeName, sniff } from './proposal-rules';

const base = { nameTh: 'ยาทดสอบ', units: [{ name: 'เม็ด' }, { name: 'แผง', qty: 10, barcode: '885000000001', cost: 12.345, price: 20 }, { name: 'กล่อง', qty: 10 }] };

describe('cleanProposal', () => {
  it('รับข้อมูลครบ + ปัดราคา 2 ตำแหน่ง', () => {
    const d = cleanProposal({ ...base, deals: [{ title: 'เปิดตัว', detail: 'ซื้อ 10 แถม 1' }], drug: { drugClass: 'dangerous', strength: '500 mg' } });
    expect(d.units[0].qty).toBeNull();
    expect(d.units[1]).toMatchObject({ qty: 10, cost: 12.35, price: 20 });
    expect(d.drug).toMatchObject({ drugClass: 'dangerous', strength: '500 mg' });
    expect(d.deals).toHaveLength(1);
  });
  it('ข้อมูลยาว่างทั้งหมด = null', () => {
    expect(cleanProposal({ ...base, drug: { strength: ' ' } }).drug).toBeNull();
  });
  it('ไม่มีชื่อ / ไม่มีหน่วย / ตัวคูณผิด / บาร์โค้ดซ้ำ / ชื่อหน่วยซ้ำ', () => {
    expect(() => cleanProposal({ ...base, nameTh: '' })).toThrow('ชื่อสินค้า');
    expect(() => cleanProposal({ nameTh: 'x', units: [] })).toThrow('หน่วย');
    expect(() => cleanProposal({ nameTh: 'x', units: [{ name: 'a' }, { name: 'b', qty: 1 }] })).toThrow('จำนวนเต็ม 2');
    expect(() => cleanProposal({ nameTh: 'x', units: [{ name: 'a', barcode: '12345' }, { name: 'b', qty: 2, barcode: '12345' }] })).toThrow('ซ้ำ');
    expect(() => cleanProposal({ nameTh: 'x', units: [{ name: 'a' }, { name: 'a', qty: 2 }] })).toThrow('ซ้ำ');
    expect(() => cleanProposal({ ...base, drug: { drugClass: 'xx' } })).toThrow('ประเภทยา');
    expect(() => cleanProposal({ ...base, units: [{ name: 'a', cost: -1 }] })).toThrow('ราคาทุน');
  });
});

describe('cleanDocument', () => {
  it('ชนิด/ชื่อ/วันที่', () => {
    expect(cleanDocument({ kind: 'license', title: 'ใบอนุญาต', startDate: '2026-01-01', endDate: '2026-12-31' })).toMatchObject({ kind: 'license', title: 'ใบอนุญาต' });
    expect(() => cleanDocument({ kind: 'x', title: 'a' })).toThrow('ชนิด');
    expect(() => cleanDocument({ kind: 'other', title: '' })).toThrow('ชื่อเอกสาร');
    expect(() => cleanDocument({ kind: 'other', title: 'a', startDate: '2026-02-01', endDate: '2026-01-01' })).toThrow('วันสิ้นสุด');
    expect(() => cleanDocument({ kind: 'other', title: 'a', startDate: '2026-13-01' })).toThrow('วันเริ่ม');
  });
});

describe('ไฟล์', () => {
  it('ตรวจชนิดจากเนื้อไฟล์', () => {
    expect(sniff(Buffer.from('%PDF-1.4 xxxxxxxx'))).toBe('application/pdf');
    expect(sniff(Buffer.from([0xff, 0xd8, 0xff, 0, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe('image/jpeg');
    expect(sniff(Buffer.from('<html><script>x</script>'))).toBeNull();
  });
  it('ชื่อไฟล์ปลอดภัย + เติมนามสกุล', () => {
    expect(safeName('../../etc/passwd', 'application/pdf')).toBe('.._.._etc_passwd.pdf');
    expect(safeName('สัญญา.pdf', 'application/pdf')).toBe('สัญญา.pdf');
  });
});
