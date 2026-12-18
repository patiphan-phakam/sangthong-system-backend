import { decodeTis620, fieldValue, parseHeader } from './dbf';
import { nameSimilarity, NAME_RISK, sameName, sameNameLoose, isCancelled, matchKey, msBarcodes, msBranch, msCreditLimit, msPriceLevel, msPrices, MsProduct, msSaleMode, msTaxId, msUnits, planStock, validDate } from './membersoft-map';

const prod = (x: Partial<MsProduct>): MsProduct => ({ ID: 'ก001', NAME: 'ยา', UNIT_TYPE: 'ขวด', UNIT_SA: 'ขวด', QTY_P_SA: 1, ...x });

describe('dbf', () => {
  it('ถอดภาษาไทย cp874', () => {
    expect(decodeTis620(Buffer.from([0xa1, 0xd2, 0x20, 0x41]))).toBe('กา A');
    expect(decodeTis620(Buffer.from([0x41, 0x0b, 0x42]))).toBe('A B');
  });
  it('อ่านหัวไฟล์ + ค่าช่อง', () => {
    const h = Buffer.alloc(32 + 32 * 2 + 1);
    h[1] = 26; h[2] = 12; h[3] = 14;
    h.writeUInt32LE(1, 4);
    h.writeUInt16LE(h.length, 8);
    h.writeUInt16LE(1 + 4 + 6, 10);
    h.write('ID', 32, 'latin1'); h[32 + 11] = 'C'.charCodeAt(0); h[32 + 16] = 4;
    h.write('QTY', 64, 'latin1'); h[64 + 11] = 'N'.charCodeAt(0); h[64 + 16] = 6;
    h[96] = 0x0d;
    const hd = parseHeader(h);
    expect(hd.updated).toBe('2026-12-14');
    expect(hd.fields.map((f) => [f.name, f.off])).toEqual([['ID', 1], ['QTY', 5]]);
    const rec = Buffer.concat([Buffer.from(' '), Buffer.from([0xa1, 0x30, 0x31, 0x20]), Buffer.from('  12.5')]);
    expect(fieldValue(hd.fields[0], rec)).toBe('ก01');
    expect(fieldValue(hd.fields[1], rec)).toBe(12.5);
  });
});

describe('membersoft-map', () => {
  it('รหัสตัวเลขตัด 0 หน้าเพื่อจับคู่', () => {
    expect(matchKey('01004')).toBe('1004');
    expect(matchKey('ก001')).toBe('ก001');
    expect(matchKey('000')).toBe('0');
  });
  it('สินค้ายกเลิก / การขาย', () => {
    expect(isCancelled('พารา (ยกเลิก)')).toBe(true);
    expect(msSaleMode('แถม ผ้าเย็น', '1001')).toBe('freebie_only');
    expect(msSaleMode('แก้ว', 'Reward')).toBe('not_for_sale');
    expect(msSaleMode('พารา', '1008')).toBe('normal');
  });
  it('หน่วย: เล็กสุด + หน่วยขาย + ลัง', () => {
    const u = msUnits(prod({ UNIT_TYPE: 'ขวด', UNIT_SA: 'โหล', QTY_P_SA: 12, PACK_UNIT: 'ลัง', PACK_QTY1: 144 }));
    expect(u.units.map((x) => [x.name, x.factor, x.role])).toEqual([['ขวด', 1, 'base'], ['โหล', 12, 'sale'], ['ลัง', 144, 'pack']]);
    expect(msUnits(prod({ PACK_UNIT: ']', PACK_QTY1: 24 })).warnings[0]).toContain('ใช้ไม่ได้');
    expect(msUnits(prod({ UNIT_SA: 'โหล', QTY_P_SA: 12, PACK_UNIT: 'ลัง', PACK_QTY1: 12 })).warnings[0]).toContain('ซ้ำ');
    expect(msUnits(prod({ UNIT_TYPE: null })).errors.length).toBe(1);
  });
  it('ราคาอยู่ที่หน่วยขาย · ติดลบไม่นำเข้า · ต่ำกว่าทุนเตือน', () => {
    const p = prod({ UNIT_SA: 'โหล', QTY_P_SA: 12, PRICE_1: 100, PRICE_2: -5, COST_PA: 10 });
    const r = msPrices(p, msUnits(p).units);
    expect(r.prices).toEqual([{ level: 'P1', unit: 'โหล', factor: 12, price: 100 }]);
    expect(r.warnings.join()).toContain('ติดลบ');
    expect(r.warnings.join()).toContain('ต่ำกว่าทุน');
  });
  it('บาร์โค้ดผูกหน่วยตาม QTY_BAR', () => {
    const p = prod({ UNIT_SA: 'แพ็ค', QTY_P_SA: 6, PACK_UNIT: 'ลัง', PACK_QTY1: 24, BARCODE: '8850007815648', QTY_BAR1: 1, BARCODE2: '18850007815645', QTY_BAR2: 24, BARCODE3: '8850007815641', QTY_BAR3: 0 });
    const r = msBarcodes(p, msUnits(p).units);
    expect(r.barcodes).toEqual([{ code: '8850007815648', unit: 'ขวด' }, { code: '18850007815645', unit: 'ลัง' }]);
    expect(r.issues[0]).toContain('เลขตรวจสอบ');
    const s = prod({ BARCODE: '0261' });
    expect(msBarcodes(s, msUnits(s).units)).toEqual({ barcodes: [{ code: '0261', unit: 'ขวด' }], issues: [], warnings: ['บาร์โค้ด 0261 ไม่ใช่ GTIN — นำเข้าเป็นรหัสภายใน'] });
    const q = prod({ BARCODE: '8850007815648', QTY_BAR1: 7 });
    expect(msBarcodes(q, msUnits(q).units).issues[0]).toContain('ไม่มีหน่วยตัวคูณ');
  });
  it('ลูกค้า: ระดับราคา วงเงิน ภาษี สาขา', () => {
    expect(msPriceLevel('ขายปลีก')).toBe('P4');
    expect(msPriceLevel('ขายส่ง 6')).toBe('P6');
    expect(msPriceLevel('VIP')).toBeNull();
    expect(msCreditLimit(10_000_000)).toBeNull();
    expect(msCreditLimit(50_000)).toBe(50_000);
    expect(msTaxId('0-1955-57001-14-9').taxId).toBe('0195557001149');
    expect(msTaxId('12345').why).toBeDefined();
    expect(msBranch('สำนักงานใหญ่')).toBe('00000');
    expect(msBranch('1')).toBe('00001');
  });
  it('สต๊อกตั้งต้น: ล็อตตรงยอด = ใช้ล็อต · ไม่ตรง = ยอดคลัง · ติดลบ = ไม่นำเข้า', () => {
    const lots = [{ lot: 'A', exp: '2027-01-01', qty: 4, cost: 10, date: null, vendor: null, doc: null }, { lot: 'B', exp: '2026-01-01', qty: 6, cost: 11, date: null, vendor: null, doc: null }];
    const a = planStock(10, lots, 9, 'lots', '2026-12-14');
    expect(a.source).toBe('lots');
    expect(a.notes.join()).toContain('หมดอายุ');
    const b = planStock(12, lots, 9, 'lots', '2026-12-14');
    expect([b.source, b.lines[0].qty, b.lines[0].cost]).toEqual(['total', 12, 9]);
    expect(planStock(10, lots, 9, 'total', '2026-12-14').source).toBe('total');
    expect(planStock(-3, lots, 9, 'lots', '2026-12-14').lines).toEqual([]);
  });
  it('เทียบชื่อ', () => {
    expect(sameName('ร้านเจ๊ตา', 'ร้าน เจ๊ตา')).toBe(true);
    expect(sameNameLoose("กลูโคฝาส 50X10'S", 'กลูโคฝาส 50X10S')).toBe(true);
    expect(sameNameLoose('(ยกเลิก)ขมิ้นผง', 'ขมิ้นผง')).toBe(true);
    expect(sameNameLoose('ขมิ้นผง', 'ขิงผง')).toBe(false);
    expect(nameSimilarity('แถม**มะขามป้อมน้ำ 60 มล.', 'ถ355')).toBeLessThan(NAME_RISK);
    expect(nameSimilarity('กลูโคฝาส 500 มก. 50X10', 'กลูโคฝาส 500 มก. 50X10 (ใหม่)')).toBeGreaterThanOrEqual(NAME_RISK);
    expect(nameSimilarity('', '')).toBe(1);
  });
  it('วันที่เพี้ยนเป็น null', () => {
    expect(validDate('2027-02-25')).toBe('2027-02-25');
    expect(validDate('0027-02-25')).toBeNull();
    expect(validDate('2800-02-20')).toBeNull();
    expect(validDate('2026-02-30')).toBeNull();
  });
});
