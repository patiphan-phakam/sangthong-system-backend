import { attachPaymentNet, checkFix, netByMethod } from './payment-fix';

describe('payment fix', () => {
  const pays = [{ methodCode: 'CASH', methodName: 'เงินสด', kind: 'cash', amount: '500' }, { methodCode: 'CREDIT', methodName: 'ลงบัญชี', kind: 'credit', amount: '100' }];
  it('net = pay + settle + fixes', () => {
    const net = netByMethod(pays, [{ method: 'TRANSFER', name: 'โอน', kind: 'transfer', amount: 50 }, { method: 'CASH', amount: -20 }], [{ fromMethod: 'CASH', fromName: 'เงินสด', toMethod: 'TRANSFER', toName: 'โอน', amount: '200' }]);
    expect(net.find((x) => x.method === 'CASH')!.amount).toBe(280);
    expect(net.find((x) => x.method === 'TRANSFER')!.amount).toBe(250);
  });
  it('drops methods netting to zero', () => {
    const net = netByMethod([pays[0]], [], [{ fromMethod: 'CASH', fromName: 'เงินสด', toMethod: 'TRANSFER', toName: 'โอน', amount: 500 }]);
    expect(net.map((x) => x.method)).toEqual(['TRANSFER']);
  });
  const net = netByMethod(pays, [], []);
  const tr = { code: 'TRANSFER', kind: 'transfer', active: true, needsRef: false };
  it('valid', () => expect(checkFix(net, 'CASH', tr, 500, null)).toBeNull());
  it('over amount', () => expect(checkFix(net, 'CASH', tr, 500.01, null)).toMatch(/เกิน/));
  it('same method', () => expect(checkFix(net, 'CASH', { ...tr, code: 'CASH', kind: 'cash' }, 1, null)).toMatch(/ต่าง/));
  it('no credit either side', () => {
    expect(checkFix(net, 'CASH', { ...tr, code: 'CREDIT', kind: 'credit' }, 1, null)).toMatch(/ลงบัญชี/);
    expect(checkFix(net, 'CREDIT', tr, 1, null)).toMatch(/ลงบัญชี/);
  });
  it('needs ref / inactive / missing source', () => {
    expect(checkFix(net, 'CASH', { ...tr, needsRef: true }, 1, null)).toMatch(/อ้างอิง/);
    expect(checkFix(net, 'CASH', { ...tr, active: false }, 1, null)).toMatch(/ปิดใช้/);
    expect(checkFix(net, 'QR', tr, 1, null)).toMatch(/ไม่มียอด/);
  });

  it('attachPaymentNet: เฉพาะบิลที่มีการแก้ ได้ paymentNet (รวมรับเพิ่มจากแก้ไขบิล)', async () => {
    const db = {
      salePaymentFix: { findMany: async () => [{ saleId: 'a', fromMethod: 'CASH', fromName: 'เงินสด', toMethod: 'TRANSFER', toName: 'โอน', amount: '200' }] },
      saleRevision: { findMany: async () => [{ saleId: 'a', settle: [{ method: 'CASH', name: 'เงินสด', kind: 'cash', amount: 50 }] }] },
      salePayment: { findMany: async () => [{ saleId: 'a', methodCode: 'CASH', methodName: 'เงินสด', kind: 'cash', amount: '500' }] },
      paymentMethod: { findMany: async () => [{ code: 'TRANSFER', kind: 'transfer' }] },
    };
    const [a, b] = await attachPaymentNet(db, [{ id: 'a' }, { id: 'b' }]);
    expect(a.paymentFixCount).toBe(1);
    expect(a.paymentNet).toEqual([{ method: 'CASH', name: 'เงินสด', kind: 'cash', amount: 350 }, { method: 'TRANSFER', name: 'โอน', kind: 'transfer', amount: 200 }]);
    expect(b.paymentNet).toBeUndefined();
  });
});
