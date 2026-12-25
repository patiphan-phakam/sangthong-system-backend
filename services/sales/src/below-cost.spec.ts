import { BelowCost, lockedLines } from './below-cost';

const L = (o: any) => ({ idx: 0, name: 'ยา', belowCost: true, lineType: 'normal', manualPrice: false, discountPerUnit: 0, ...o });

describe('lockedLines', () => {
  it('ล็อกเฉพาะที่คีย์ราคา/ส่วนลดเองจนต่ำกว่าทุน', () => {
    const q = { lines: [L({ idx: 0, manualPrice: true }), L({ idx: 1, discountPerUnit: 2 }), L({ idx: 2 }), L({ idx: 3, manualPrice: true, belowCost: false }), L({ idx: 4, manualPrice: true, lineType: 'free_gift' })] };
    expect(lockedLines(q).map((l) => l.idx)).toEqual([0, 1]);
  });
  it('skip = บรรทัดเดิมที่ไม่ได้แก้', () => {
    const q = { lines: [L({ idx: 0, manualPrice: true }), L({ idx: 1, manualPrice: true })] };
    expect(lockedLines(q, (l) => l.idx === 0).map((l) => l.idx)).toEqual([1]);
  });
});

describe('BelowCost ticket', () => {
  const perms: Record<string, string[]> = { jack: ['sale.below_cost'], cashier: ['pos.sell'] };
  const svc = new BelowCost({ jwtSecret: 's'.repeat(32) } as any, { actorFor: async (u: string) => ({ roles: [], permissions: perms[u] || [] }) } as any);
  const actor = (u: string) => ({ userId: 1, username: u, roles: [], permissions: perms[u] || [] }) as any;
  const q = { lines: [L({ manualPrice: true })] };
  it('ไม่มีสิทธิ์ ไม่มี ticket = 400', async () => {
    await expect(svc.assert(actor('cashier'), q)).rejects.toThrow('ต่ำกว่าทุน');
  });
  it('ticket ของผู้มีสิทธิ์ = ผ่าน บันทึกชื่อผู้ปลดล็อก', async () => {
    const t = svc.issue(actor('jack'));
    await expect(svc.assert(actor('cashier'), q, t.ticket)).resolves.toBe('jack');
  });
  it('ผู้ขายมีสิทธิ์เอง = ผ่าน', async () => {
    await expect(svc.assert(actor('jack'), q)).resolves.toBe('jack');
  });
  it('ticket ปลอม/token อื่น = 400 · คนไม่มีสิทธิ์ออก ticket ไม่ได้', async () => {
    await expect(svc.assert(actor('cashier'), q, 'a.b.c')).rejects.toThrow('หมดอายุหรือไม่ถูกต้อง');
    expect(() => svc.issue(actor('cashier'))).toThrow('ไม่มีสิทธิ์');
  });
  it('บิลไม่มีบรรทัดติดล็อก = null', async () => {
    await expect(svc.assert(actor('cashier'), { lines: [L({})] })).resolves.toBeNull();
  });
});
