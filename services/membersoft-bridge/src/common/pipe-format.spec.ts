import { cleanField, pipeDocument } from './pipe-format';

describe('pipe format', () => {
  it('แทน | และขึ้นบรรทัดในค่าด้วยช่องว่าง', () => {
    expect(cleanField('a|b\r\nc')).toBe('a b c');
    expect(cleanField(null)).toBe('');
    expect(cleanField(12.5)).toBe('12.5');
  });

  it('ปิดท้ายด้วย END|จำนวนแถว และใช้ CRLF', () => {
    expect(
      pipeDocument([
        ['OK', 'echo'],
        ['P', 'pi', 'ร89'],
      ]),
    ).toBe('OK|echo\r\nP|pi|ร89\r\nEND|2\r\n');
    expect(pipeDocument([])).toBe('END|0\r\n');
  });
});
