import { verifyHs256 } from './common/auth';
import { checkPassword, cookieOf, hashPassword, passwordProblem, signRepToken } from './rep-auth';

describe('rep-auth', () => {
  it('hash แล้วตรวจรหัสผ่านได้ / ผิดไม่ผ่าน', () => {
    const h = hashPassword('Secret123');
    expect(h.startsWith('scrypt$')).toBe(true);
    expect(checkPassword('Secret123', h)).toBe(true);
    expect(checkPassword('Secret124', h)).toBe(false);
    expect(checkPassword('x', null)).toBe(false);
    expect(hashPassword('Secret123')).not.toBe(h); // salt สุ่ม
  });
  it('กฎรหัสผ่าน', () => {
    expect(passwordProblem('a1', 'rep')).toMatch(/8/);
    expect(passwordProblem('abcdefgh', 'rep')).toMatch(/ตัวเลข/);
    expect(passwordProblem('12345678', 'rep')).toMatch(/ตัวอักษร/);
    expect(passwordProblem('somchai123', 'somchai')).toMatch(/ชื่อผู้ใช้/);
    expect(passwordProblem('Good1pass', 'rep')).toBeNull();
  });
  it('token ผู้แทน ตรวจด้วย secret เดียวกันเท่านั้น', () => {
    const t = signRepToken('s'.repeat(40), 'acc-1', 3);
    const p = verifyHs256(t, 's'.repeat(40));
    expect(p).toMatchObject({ sub: 'acc-1', typ: 'rep', sv: 3 });
    expect(verifyHs256(t, 'x'.repeat(40))).toBeNull();
    expect(verifyHs256(signRepToken('s'.repeat(40), 'a', 0, -1), 's'.repeat(40))).toBeNull(); // หมดอายุ
  });
  it('อ่าน cookie', () => {
    expect(cookieOf({ headers: { cookie: 'a=1; st_rep=abc%2Ed; b=2' } }, 'st_rep')).toBe('abc.d');
    expect(cookieOf({ headers: {} }, 'st_rep')).toBeNull();
  });
});
