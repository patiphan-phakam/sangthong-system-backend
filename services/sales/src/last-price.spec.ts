import { pickLastPrices } from './last-price';
import { parseCsv, toRows } from './tools/import-last-prices';

describe('pickLastPrices', () => {
  const items = [{ productId: 'a', legacyCode: 'A1' }, { productId: 'b', legacyCode: '0B1' }, { productId: 'c', legacyCode: 'C1' }];
  it('บิลในระบบใหม่ชนะ (รหัสเทียบแบบตัด 0 หน้า)ข้อมูลที่ยกมา · ไม่มีทั้งคู่ = ไม่คืน', () => {
    const r = pickLastPrices(items,
      [{ product_id: 'a', unit_name: 'กล่อง', factor_to_base: '12', net: '95.5', paid_at: '2026-12-24T05:00:00Z', doc_no: 'TV1' }],
      [{ ms_product: 'A1', unit_name: 'กล่อง', unit_factor: '12', price: '90', net_price: null, sold_at: '2026-10-01' },
       { ms_product: '00B1', unit_name: 'แผง', unit_factor: '10', price: '50', net_price: '48', sold_at: '2026-11-02' }]);
    expect(r.a).toEqual({ price: 95.5, unitName: 'กล่อง', factor: 12, at: '2026-12-24', source: 'pos', docNo: 'TV1' });
    expect(r.b).toEqual({ price: 48, unitName: 'แผง', factor: 10, at: '2026-11-02', source: 'membersoft' });
    expect(r.c).toBeUndefined();
  });
});

describe('import-last-prices CSV', () => {
  it('อ่าน BOM / เครื่องหมายคำพูด · แถวผิดนับแยก · ซ้ำใช้วันที่ใหม่กว่า', () => {
    const csv = '\uFEFFลูกค้า,สินค้า,หน่วย,ตัวคูณ,ราคา,ราคาหลังลด,วันที่\r\n' +
      'C1,P1,"กล่อง, ใหญ่",12,100,,2026-01-01\r\nC1,P1,กล่อง,12,105,,2026-02-01\r\nC2,P1,กล่อง,0,100,,\r\n,P1,กล่อง,1,1,,\r\nC3,P2,แผง,1,20.555,19,x\r\n';
    const { rows, bad } = toRows(parseCsv(csv));
    expect(bad.map((b) => b.why)).toEqual(['ตัวคูณ', 'รหัสลูกค้า']);
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.customerCode === 'C1')).toMatchObject({ price: 105, soldAt: '2026-02-01' });
    expect(rows.find((r) => r.customerCode === 'C3')).toMatchObject({ unitName: 'แผง', price: 20.56, netPrice: 19, soldAt: null });
    expect(parseCsv('a,"b ""x"""\n')[0]).toEqual(['a', 'b "x"']);
  });
});
