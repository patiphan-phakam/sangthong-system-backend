import { movingAverage, normBarcode } from './rules';
import { verifyHs256 } from './common/auth';
import { createHmac } from 'crypto';

describe('บาร์โค้ด', () => {
  it('แปลงที่ยิงตอนแป้นไทยกลับเป็นตัวเลข', () => {
    expect(normBarcode('คคถคึภๅถจจถุๅ')).toBe('8858741500561');
    expect(normBarcode(' 8850999 000017 ')).toBe('8850999000017');
  });
  it('ไม่แตะบาร์โค้ดที่มีตัวอักษรอื่น', () => {
    expect(normBarcode('ABC-123')).toBe('ABC-123');
  });
});

describe('ต้นทุนถัวเฉลี่ย', () => {
  it('รวมของเดิมกับของใหม่', () => {
    expect(movingAverage(100, 10, 100, 20)).toBe(15);
  });
  it('ซื้อ 10 แถม 1 รวมเข้าต้นทุน = ยอดจ่าย ÷ 11', () => {
    expect(movingAverage(0, 0, 11, 1000 / 11)).toBeCloseTo(90.9091, 3);
  });
  it('ยอดเดิมติดลบถือเป็น 0', () => {
    expect(movingAverage(-5, 10, 10, 20)).toBe(20);
  });
});

describe('ตรวจ token ของ core', () => {
  const sign = (payload: object, secret: string, alg = 'HS256') => {
    const b = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const head = b({ alg, typ: 'JWT' });
    const body = b(payload);
    const sig = createHmac('sha256', secret).update(`${head}.${body}`).digest('base64url');
    return `${head}.${body}.${sig}`;
  };
  it('ผ่านเมื่อ secret ตรงและยังไม่หมดอายุ', () => {
    expect(verifyHs256(sign({ userId: 'u1', username: 'ked', exp: 2000 }, 'secret-xxxxxxxxx'), 'secret-xxxxxxxxx', 1000)).toMatchObject({ username: 'ked' });
  });
  it('ไม่ผ่านเมื่อ secret ผิด / หมดอายุ / alg อื่น', () => {
    expect(verifyHs256(sign({ userId: 'u1', username: 'ked' }, 'other-xxxxxxxxxx'), 'secret-xxxxxxxxx')).toBeNull();
    expect(verifyHs256(sign({ userId: 'u1', username: 'ked', exp: 1000 }, 'secret-xxxxxxxxx'), 'secret-xxxxxxxxx', 1000)).toBeNull();
    expect(verifyHs256(sign({ userId: 'u1', username: 'ked' }, 'secret-xxxxxxxxx', 'none'), 'secret-xxxxxxxxx')).toBeNull();
  });
});

describe('ถอนออกจากต้นทุนเฉลี่ย (แก้ใบรับ)', () => {
  const { removeFromAverage, movingAverage } = require('./rules');
  it('ถอนแล้วรับใหม่ค่าเดิม = ต้นทุนเท่าเดิม', () => {
    const avg = movingAverage(100, 10, 50, 16); // 12
    expect(avg).toBe(12);
    expect(removeFromAverage(150, avg, 50, 16)).toBe(10);
  });
  it('ถอนหมด/ติดลบ = คงค่าเดิม', () => {
    expect(removeFromAverage(50, 12, 50, 16)).toBe(12);
    expect(removeFromAverage(10, 1, 5, 100)).toBe(1);
  });
});
