import { checkFix, netByMethod } from './payment-fix';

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
});
