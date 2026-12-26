import { csvItems, parseCsv } from './import-opening';

describe('import-opening --csv (stock-opening.csv ของ MemberSoft)', () => {
  const head = '\uFEFFรหัส MemberSoft,ชื่อ,หน่วยเล็ก,จำนวน (หน่วยเล็ก),ทุน/หน่วยเล็ก,มูลค่า,ล็อต,หมดอายุ,วันที่รับ,ผู้ขาย,เอกสาร,ใช้ข้อมูลจาก,ยอดคลัง,ผลรวมล็อต,หมายเหตุ,pro_id (core)';
  it('อ่านช่องที่มีคอมมา/เครื่องหมายคำพูด', () => {
    expect(parseCsv('a,"b,c","d""e"\r\n1,2,3')).toEqual([['a', 'b,c', 'd"e'], ['1', '2', '3']]);
  });
  it('รวมเป็นรายสินค้า · ล็อตว่าง = UNKNOWN · ล็อตเดียวกันซ้ำ = บวกกัน · จำนวนผิด = ปัญหา', () => {
    const issues: string[][] = [];
    const items = csvItems(
      [head,
        '01004,ยา ก,เม็ด,100,0.5,50,L1,2027-05-01,2026-11-02,V01,GR1,lots,150,150,,1004',
        '01004,ยา ก,เม็ด,50,0.6,30,L2,2027-09-01,2026-12-01,V01,GR2,lots,150,150,,1004',
        '01004,ยา ก,เม็ด,5,0.6,3,L2,2027-09-01,2026-12-01,V01,GR3,lots,150,150,,1004',
        '02000,ยา ข,ขวด,12,10,120,,,2026-12-24,,,total,12,0,ไม่มีล็อต,2000',
        '03000,ยา ค,ขวด,abc,10,,,,,,,total,,,,3000'].join('\n'),
      issues,
    );
    expect(items.map((i) => [i.proId, i.qty, i.lines.length])).toEqual([['1004', 155, 2], ['2000', 12, 1]]);
    expect(items[0].lines[1]).toMatchObject({ lotNo: 'L2', qty: 55, cost: 0.6 });
    expect(items[1].lines[0]).toMatchObject({ lotNo: 'UNKNOWN', cost: 10 });
    expect(items[1].lines[0].exp.toISOString().slice(0, 10)).toBe('2099-12-31');
    expect(issues).toHaveLength(1);
  });
  it('ไฟล์รุ่นเก่า (ไม่มี pro_id) = หยุด', () => {
    expect(() => csvItems('รหัส MemberSoft,จำนวน (หน่วยเล็ก)\n1,2', [])).toThrow(/pro_id/);
  });
});
