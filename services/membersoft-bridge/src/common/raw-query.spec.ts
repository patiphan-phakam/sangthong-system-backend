import { displayUrl, maskKey, parseRawQuery } from './raw-query';

describe('parseRawQuery', () => {
  it('อ่านภาษาไทยที่ percent-encode เป็น UTF-8', () => {
    const url = `/api/bridge/echo?pi=${encodeURIComponent(
      'ร89',
    )}&pn=${encodeURIComponent('แก้วน้ำ')}`;
    const r = parseRawQuery(url);
    expect(r.encoding).toBe('percent-utf8');
    expect(r.params).toEqual([
      ['pi', 'ร89'],
      ['pn', 'แก้วน้ำ'],
    ]);
  });

  it('แปลงไบต์ UTF-8 ที่ไม่ได้ encode (Node อ่านเป็น latin1) กลับเป็นไทย', () => {
    const latin1 = Buffer.from('/x?pi=ร89&un=โหล', 'utf8').toString('latin1');
    const r = parseRawQuery(latin1);
    expect(r.encoding).toBe('raw-utf8');
    expect(r.params).toEqual([
      ['pi', 'ร89'],
      ['un', 'โหล'],
    ]);
  });

  it('คงลำดับ ชื่อซ้ำ ค่าว่าง และแปลง + เป็นช่องว่าง', () => {
    const r = parseRawQuery('/x?a=1&a=2&b=&c&d=x+y');
    expect(r.encoding).toBe('ascii');
    expect(r.params).toEqual([
      ['a', '1'],
      ['a', '2'],
      ['b', ''],
      ['c', ''],
      ['d', 'x y'],
    ]);
  });

  it('เก็บคู่ที่ decode ไม่ได้ไว้แยก', () => {
    const r = parseRawQuery('/x?ok=1&bad=%E0%B8');
    expect(r.params).toEqual([['ok', '1']]);
    expect(r.invalid).toEqual(['bad=%E0%B8']);
  });

  it('รูปแบบจริงจาก MemberSoft: ไทยไบต์ดิบ + %20 + ช่องว่างเติมท้าย + ?xt= ต่อท้าย', () => {
    const sent =
      '/admin/api/bill/vender.php?bi=EX%20540861189&pi=ร89&un=แผง%20%20%20&ac=add&xz=z?xt=16:38:12';
    const r = parseRawQuery(Buffer.from(sent, 'utf8').toString('latin1'));
    expect(r.encoding).toBe('raw-utf8');
    expect(r.params).toEqual([
      ['bi', 'EX 540861189'],
      ['pi', 'ร89'],
      ['un', 'แผง   '],
      ['ac', 'add'],
      ['xz', 'z'],
      ['xt', '16:38:12'],
    ]);
  });

  it('ไม่มี query', () => {
    expect(parseRawQuery('/x').params).toEqual([]);
  });
});

describe('maskKey', () => {
  it('ซ่อนค่า key ทุกตำแหน่ง', () => {
    expect(maskKey('/a?key=secret&pi=1')).toBe('/a?key=***&pi=1');
    expect(maskKey('/a?pi=1&KEY=secret')).toBe('/a?pi=1&KEY=***');
    expect(maskKey('/a?monkey=1')).toBe('/a?monkey=1');
  });
});

describe('displayUrl', () => {
  it('แสดงไทยจากไบต์ดิบได้ และซ่อน key', () => {
    const latin1 = Buffer.from('/x?key=s&pi=ร89', 'utf8').toString('latin1');
    expect(displayUrl(latin1)).toBe('/x?key=***&pi=ร89');
  });
});
