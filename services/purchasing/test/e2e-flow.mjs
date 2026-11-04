// ทดสอบครบ flow ข้าม 3 service: PO → อนุมัติ → ส่ง → รับ (ตรง + พักรออนุมัติ) → สต๊อก → เจ้าหนี้ → จ่าย
// ⚠️ เขียนข้อมูลจริง — รันกับ DB dev ในเครื่องหรือ Postgres ชั่วคราวของ CI เท่านั้น ห้ามชี้ production
// ใช้: CORE_JWT_SECRET=… INTERNAL_EVENT_KEY=… node services/purchasing/test/e2e-flow.mjs
// ผู้ใช้ทดสอบ (jack/su/ked/jiab) ต้องมีบทบาทตาม .env.example
import { createHmac } from 'crypto';
const SECRET = process.env.CORE_JWT_SECRET;
const KEY = process.env.INTERNAL_EVENT_KEY;
if (!SECRET || !KEY) { console.error('ตั้ง CORE_JWT_SECRET และ INTERNAL_EVENT_KEY ก่อน'); process.exit(2); }
const host = process.env.E2E_HOST || 'http://127.0.0.1';
const P = `${host}:4200/api/purchasing`, I = `${host}:4300/api/inventory`, F = `${host}:4400/api/finance`;
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const tok = (u) => { const h = b64({ alg: 'HS256', typ: 'JWT' }), p = b64({ userId: 'u-' + u, username: u, exp: Math.floor(Date.now() / 1000) + 3600 }); return `${h}.${p}.${createHmac('sha256', SECRET).update(`${h}.${p}`).digest('base64url')}`; };
let fails = 0;
const ok = (cond, msg, extra) => { console.log((cond ? '  ✓ ' : '  ✗ ') + msg + (cond || extra === undefined ? '' : '  → ' + JSON.stringify(extra).slice(0, 300))); if (!cond) fails++; };
async function call(user, method, url, body) {
  const r = await fetch(url, { method, headers: { 'content-type': 'application/json', ...(user ? { authorization: 'Bearer ' + tok(user) } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
  return { status: r.status, body: j };
}
const must = async (user, method, url, body) => { const r = await call(user, method, url, body); if (r.status >= 300) { console.log('FAIL', method, url, r.status, JSON.stringify(r.body)); process.exit(1); } return r.body; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const run = Date.now().toString(36).toUpperCase();
const P1 = `E2E-${run}-A`, P2 = `E2E-${run}-B`, INV = `E2E-INV-${run}`;

console.log('สิทธิ์');
ok((await call(null, 'GET', P + '/pos')).status === 401, 'ไม่มี token → 401');
ok((await call('ked', 'POST', P + '/suppliers', { code: 'x', name: 'x' })).status === 403, 'ked สร้างผู้ขาย → 403');

console.log('PO');
const sup = await must('jack', 'POST', P + '/suppliers', { code: 'E2E-' + run, name: 'ผู้ขายทดสอบ ' + run, creditDays: 30, minExpiryMonths: 6 });
const po = await must('su', 'POST', P + '/pos', { supplierId: sup.id, lines: [
  { proId: P1, unitName: 'ชิ้น', unitNum: 1, qtyBase: 100, freeBase: 10, basePrice: 10 },
  { proId: P2, unitName: 'ชิ้น', unitNum: 1, qtyBase: 50, basePrice: 20 },
] });
ok(po.totals.total === 2000, 'ยอด PO = 2000', po.totals);
await must('su', 'POST', `${P}/pos/${po.id}/submit`);
ok((await call('su', 'POST', `${P}/pos/${po.id}/approve`)).status === 403, 'su อนุมัติเองไม่ได้ → 403');
await must('jack', 'POST', `${P}/pos/${po.id}/approve`);
ok((await call('ked', 'POST', `${P}/pos/${po.id}/receipts`, { lines: [] })).status >= 400, 'ยังไม่ส่งผู้แทน รับไม่ได้');
await must('su', 'POST', `${P}/pos/${po.id}/send`);
const [l1, l2] = (await must('su', 'GET', `${P}/pos/${po.id}`)).lines;

console.log('รับสินค้า');
const noLot = await call('ked', 'POST', `${P}/pos/${po.id}/receipts`, { invoiceNo: INV, lines: [{ poLineId: l1.id, qtyBase: 110, unitPrice: 10 }] });
ok(noLot.status === 400, 'ไม่ใส่ล็อต/หมดอายุ/จุดวาง → 400', noLot);
const r1 = await must('ked', 'POST', `${P}/pos/${po.id}/receipts`, { invoiceNo: INV, lines: [
  { poLineId: l1.id, qtyBase: 110, unitPrice: 10, lotNo: 'L1', expDate: '2028-01-01', locationCode: 'A-01' },
  { poLineId: l2.id, qtyBase: 30, unitPrice: 20, lotNo: 'L2', expDate: '2028-06-01', locationCode: 'A-02', reason: 'ผู้แทนส่งไม่ครบ ส่งที่เหลือรอบหน้า' },
] });
ok(r1.receipt && r1.held === 0, 'ของครบ + ของขาดมีเหตุผล → รับเข้าเลย', r1);
const r2 = await must('ked', 'POST', `${P}/pos/${po.id}/receipts`, { invoiceNo: INV, lines: [
  { poLineId: l2.id, qtyBase: 20, unitPrice: 22, lotNo: 'L2', expDate: '2028-06-01', locationCode: 'A-02', reason: 'ผู้แทนขึ้นราคา' },
] });
ok(!r2.receipt && r2.held === 1 && r2.approvalRequestId, 'ราคาสูงกว่า PO → พักรออนุมัติ', r2);
ok((await call('ked', 'POST', `${P}/receipt-approvals/${r2.approvalRequestId}/approve`)).status === 403, 'ked อนุมัติเองไม่ได้');
await must('jack', 'POST', `${P}/receipt-approvals/${r2.approvalRequestId}/approve`);
const after = await must('su', 'GET', `${P}/pos/${po.id}`);
ok(after.status === 'fully_received', 'PO = รับครบ', after.status);
ok(after.history.length >= 8, `ประวัติ PO ${after.history.length} รายการ`);

console.log('รอ outbox ส่งเหตุการณ์ (≤ 15 วิ)');
let s1, pay;
for (let i = 0; i < 15; i++) {
  await sleep(1000);
  s1 = await must('ked', 'GET', `${I}/stock/${P1}`);
  pay = (await must('jiab', 'GET', `${F}/payables?supplierId=${sup.id}`))[0];
  if (s1.total === 110 && pay && pay.grnNos.length === 2) break;
}
ok(s1.total === 110 && s1.lots[0].location === 'A-01', 'สต๊อก A = 110 ที่ A-01', s1);
ok(Math.abs(s1.avgCost - 1000 / 110) < 0.001, 'ต้นทุนเฉลี่ย A = 1000/110 (รวมของแถม)', s1.avgCost);
const s2 = await must('ked', 'GET', `${I}/stock/${P2}`);
ok(s2.total === 50, 'สต๊อก B = 50 (2 ครั้ง)', s2);
ok(pay && pay.grnNos.length === 2 && Number(pay.subtotal) === 2040, 'เจ้าหนี้ Invoice เดียวรวม 2 ใบรับ ยอดก่อน VAT 2040', pay);
ok(pay && Number(pay.total) === 2182.8, 'รวม VAT 7% = 2182.80', pay?.total);
ok(pay && pay.dueDate.slice(0, 10) === new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10), 'ครบกำหนด = วันนี้ + 30 วัน', pay?.dueDate);

console.log('กันทำซ้ำ');
const dup = await fetch(`${I}/internal/events`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-internal-key': KEY }, body: JSON.stringify({ eventId: pay.eventId, type: 'goods.received', payload: {} }) }).then((r) => r.json());
ok(dup.duplicate === true, 'ส่ง event เดิมซ้ำ → ไม่ทำซ้ำ', dup);
const badKey = await fetch(`${I}/internal/events`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-internal-key': 'x'.repeat(64) }, body: '{}' });
ok(badKey.status === 401, 'key ผิด → 401');

console.log('จ่ายเงิน');
ok((await call('jiab', 'POST', `${F}/payments`, { method: 'transfer', amount: 3000, allocations: [{ payableId: pay.id, amount: 3000 }] })).status === 400, 'จ่ายเกินยอดค้าง → 400');
await must('jiab', 'POST', `${F}/payments`, { method: 'transfer', amount: 1000, allocations: [{ payableId: pay.id, amount: 1000 }] });
let p2 = (await must('jiab', 'GET', `${F}/payables?supplierId=${sup.id}`))[0];
ok(p2.status === 'partial' && p2.remaining === 1182.8, 'จ่ายบางส่วน → ค้าง 1182.80', p2);
await must('jiab', 'POST', `${F}/payments`, { method: 'cash', amount: 1182.8, allocations: [{ payableId: pay.id, amount: 1182.8 }] });
p2 = await must('jiab', 'GET', `${F}/payables?supplierId=${sup.id}&status=paid`);
ok(p2.length === 1, 'จ่ายครบ → paid');

console.log(fails ? `\n${fails} ข้อไม่ผ่าน` : '\nผ่านทั้งหมด');
console.log('RUN=' + run);
process.exit(fails ? 1 : 0);
