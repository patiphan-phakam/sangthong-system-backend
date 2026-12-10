import { aliasesOf, categoryCode, saleModeOf, checkBarcode, CORE_CUSTOMER_TYPE, CORE_PRODUCT_TYPE, customerNames, LEGACY_PRICE_LEVEL, levelCode, planUnits, safeSchema, typeMap, unitPrices, validLatLng } from './core-map';

describe('นำเข้าจาก core', () => {
  // ตัวอย่างจริง SRC-0048: ม093 โหล (12, ราคาหาร 1) / หลอด (1, ราคาหาร 12)
  const m093 = [
    { unitName: 'โหล', unitNum: 12, unitNumPrice: 1 },
    { unitName: ' หลอด ', unitNum: 1, unitNumPrice: 12 },
  ];

  it('หน่วย: เรียงเล็ก→ใหญ่ หน่วยฐาน seq 1 บรรจุหน่วยที่หารลงตัว', () => {
    const { units, errors } = planUnits(m093);
    expect(errors).toEqual([]);
    expect(units.map((u) => [u.name, u.factor, u.seq, u.containsSeq, u.containsQty])).toEqual([
      ['หลอด', 1, 1, null, null],
      ['โหล', 12, 2, 1, 12],
    ]);
    const chain = planUnits([
      { unitName: 'ขวด', unitNum: 1, unitNumPrice: 240 },
      { unitName: 'โหล', unitNum: 12, unitNumPrice: 20 },
      { unitName: 'ลัง', unitNum: 240, unitNumPrice: 1 },
      { unitName: 'แพ็ค', unitNum: 5, unitNumPrice: 48 },
    ]).units;
    expect(chain.find((u) => u.name === 'ลัง')).toMatchObject({ containsSeq: 3, containsQty: 20 }); // ลัง = 20 โหล
    expect(chain.find((u) => u.name === 'โหล')).toMatchObject({ containsSeq: 1, containsQty: 12 }); // 12 ไม่หาร 5 ลงตัว → ขวด
  });

  it('หน่วยผิด → error ไม่สร้าง', () => {
    expect(planUnits([]).errors).toEqual(['ไม่มีหน่วย']);
    expect(planUnits([{ unitName: 'ลัง', unitNum: 12, unitNumPrice: 1 }]).errors[0]).toMatch('ไม่มีหน่วยตัวคูณ 1');
    expect(planUnits([{ unitName: 'ขวด', unitNum: 1, unitNumPrice: 1 }, { unitName: 'ขวด ', unitNum: 6, unitNumPrice: 1 }]).errors[0]).toMatch('ซ้ำ');
    expect(planUnits([{ unitName: 'ขวด', unitNum: 1, unitNumPrice: 1 }, { unitName: 'ชิ้น', unitNum: 1, unitNumPrice: 1 }]).errors.join()).toMatch('มากกว่า 1');
    expect(planUnits([{ unitName: 'ขวด', unitNum: 1, unitNumPrice: 1 }, { unitName: 'แพ็ค', unitNum: 0, unitNumPrice: 1 }]).errors.join()).toMatch('ไม่ถูกต้อง');
  });

  it('ราคา: ราคา ÷ unit_num_price (สูตรเดียวกับ core)', () => {
    const { units } = planUnits(m093);
    expect(unitPrices(120, units)).toEqual({ prices: [{ seq: 1, price: 10 }, { seq: 2, price: 120 }], warning: null });
    expect(unitPrices(100, units).prices[0].price).toBe(8.3333);
    // ข้อมูลไม่สอดคล้อง (ราคาหาร 1 ทุกหน่วย) → ยังนำเข้าตามสูตร แต่เตือน
    const odd = planUnits([{ unitName: 'ขวด', unitNum: 1, unitNumPrice: 1 }, { unitName: 'โหล', unitNum: 12, unitNumPrice: 1 }]).units;
    expect(unitPrices(50, odd).warning).toMatch('ไม่เท่ากัน');
    // ไม่มีตัวหาร → ไม่ใส่ราคาหน่วยนั้น (master คูณจากหน่วยเล็กเอง)
    const noDiv = planUnits([{ unitName: 'ขวด', unitNum: 1, unitNumPrice: 12 }, { unitName: 'โหล', unitNum: 12, unitNumPrice: null }]).units;
    expect(unitPrices(120, noDiv).prices).toEqual([{ seq: 1, price: 10 }]);
  });

  it('ระดับราคา / บาร์โค้ด / ชื่อเรียกอื่น', () => {
    expect(levelCode(1)).toBe('P1');
    expect(levelCode('6')).toBe('P6');
    expect(levelCode(0)).toBeNull();
    expect(checkBarcode('8850000000010').code).toBe('8850000000010');
    expect(checkBarcode('8850000000017').why).toMatch('เลขตรวจสอบ');
    expect(checkBarcode(' ABC-12 ').code).toBe('ABC-12');
    expect(checkBarcode('').code).toBeNull();
    expect(aliasesOf('para, พารา; Paracetamol 500|para', ['Paracetamol 500'])).toEqual(['para', 'พารา']);
  });

  it('ลูกค้า: ชื่อร้านก่อนชื่อคน, พิกัดต้องถูกช่วง', () => {
    expect(customerNames({ firstName: 'สมชาย', lastName: 'ใจดี', storeName: ' ร้านยาสมชาย ' })).toEqual({ display: 'ร้านยาสมชาย', person: 'สมชาย ใจดี', kind: 'org' });
    expect(customerNames({ titleName: 'นาย', firstName: 'สมชาย', lastName: null, storeName: '' }).kind).toBe('person');
    expect(validLatLng(13.75, 100.5)).toEqual({ lat: 13.75, lng: 100.5 });
    expect(validLatLng(0, 0)).toBeNull();
    expect(validLatLng(95, 100)).toBeNull();
    expect(validLatLng(null, 100)).toBeNull();
  });

  it('ประเภทลูกค้า core → master / schema ต้นทาง', () => {
    expect(CORE_CUSTOMER_TYPE['ลูกค้าร้านยา']).toBe('PHARMACY');
    expect(CORE_CUSTOMER_TYPE['ลูกค้าคลินิก']).toBe('CLINIC');
    expect(safeSchema('ecom')).toBe('ecom');
    expect(() => safeSchema('public; drop table x')).toThrow();
  });

  it('ประเภทสินค้า: ค่าเริ่ม + ไฟล์ทับได้ / ระดับราคาแบบเก่า / รหัสหมวด', () => {
    const m = typeMap(CORE_PRODUCT_TYPE, { 'ของรางวัล': 'premium', 'ยาครีม': '' });
    expect(m.get('แก้ปวด')).toBe('DRUG');
    expect(m.get('เครื่องมือแพทย์/อุปกรณ์การแพทย์')).toBe('DEVICE');
    expect(m.get('ของรางวัล')).toBe('PREMIUM'); // ไฟล์ทับ
    expect(m.get('ยาครีม')).toBe('DRUG'); // ค่าว่างในไฟล์ไม่ลบค่าเริ่ม
    expect(LEGACY_PRICE_LEVEL['ขายปลีก']).toBe('P4');
    expect(LEGACY_PRICE_LEVEL['ขายส่ง 2']).toBe('P2');
    expect(categoryCode('PT001', 'x')).toBe('PT001');
    expect(categoryCode(null, 'ยา น้ำ')).toBe('ยา_น้ำ');
  });

  it('การขายของสินค้าที่นำเข้า', () => {
    expect(saleModeOf('ของรางวัล', true)).toBe('not_for_sale');
    expect(saleModeOf('แก้ปวด', false)).toBe('freebie_only');
    expect(saleModeOf('แก้ปวด', true)).toBe('normal');
    expect(saleModeOf(null, true)).toBe('normal');
  });
});
