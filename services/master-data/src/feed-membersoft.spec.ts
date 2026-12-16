import { cleanSetting, encodeTis620, MS_FEED_DEFAULT, toCsv } from './feed-membersoft';

const item = {
  code: '1000001', legacyCode: 'A1', coreProId: '1004', nameTh: 'ยา "เม็ด", ใหญ่', nameEn: null, status: 'active', deleted: false, saleMode: 'normal', legacyGroup: 'แก้แพ้',
  units: [ { id: 'u2', name: 'กล่อง', factorToBase: 10, barcodes: ['222'] }, { id: 'u1', name: 'แผง', factorToBase: 1, barcodes: ['111', '112'] } ],
  prices: [ { unitId: 'u1', level: 'P1', minQty: 1, price: 8 }, { unitId: 'u1', level: 'P1', minQty: 10, price: 7 }, { unitId: 'u2', level: 'P2', minQty: 1, price: 90 } ],
  shelf: { code: '1009', name: 'จุด 1009', slot: 1 }, stock: { sellableBase: 50 }, updatedAt: '2026-12-16T00:00:00.000Z',
};

describe('MemberSoft feed', () => {
  it('CSV: 1 แถวต่อหน่วย หน่วยฐานก่อน ราคาขั้น 1 ตามระดับ escape ถูก', () => {
    const csv = toCsv([item], ['P1', 'P2'], { ...MS_FEED_DEFAULT });
    const lines = csv.split('\r\n');
    expect(lines[0]).toBe('code,legacy_code,pro_id,name_th,name_en,status,deleted,sale_mode,legacy_group,unit,factor,is_base,barcode,barcodes,P1,P2,shelf_code,shelf_name,shelf_slot,stock_base,updated_at');
    expect(lines[1]).toBe('1000001,A1,1004,"ยา ""เม็ด"", ใหญ่",,active,0,normal,แก้แพ้,แผง,1,1,111,111 112,8,,1009,จุด 1009,1,50,2026-12-16T00:00:00.000Z');
    expect(lines[2]).toContain(',กล่อง,10,0,222,222,,90,');
    expect(lines[3]).toBe('');
  });
  it('ตัวคั่น | ไม่มีหัว ขึ้นบรรทัด LF', () => {
    const csv = toCsv([item], ['P1'], cleanSetting({ delimiter: '|', header: false, lineEnd: 'lf' }));
    expect(csv.split('\n')[0].startsWith('1000001|A1|1004|"ยา ""เม็ด"", ใหญ่"|')).toBe(true);
  });
  it('TIS-620 แปลงไทยเป็น 1 ไบต์', () => {
    expect([...encodeTis620('กa๛€')]).toEqual([0xa1, 0x61, 0xfb, 0x3f]);
  });
  it('ค่าตั้งผิดถูกปฏิเสธ', () => {
    expect(() => cleanSetting({ format: 'xml' })).toThrow();
  });
});
