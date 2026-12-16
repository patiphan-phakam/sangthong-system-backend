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
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
// รูปบังคับตอนรับสินค้า (บิล + สินค้า)
const rcvPhotos = async () => {
  const one = async (kind) => ({ fileId: (await upload(P + '/files', 'ked')).body.id, kind });
  return [await one('invoice'), await one('product')];
};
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
const noLot = await call('ked', 'POST', `${P}/pos/${po.id}/receipts`, { invoiceNo: INV, photos: await rcvPhotos(), lines: [{ poLineId: l1.id, qtyBase: 110, unitPrice: 10 }] });
ok(noLot.status === 400, 'ไม่ใส่ล็อต/หมดอายุ/จุดวาง → 400', noLot);
const r1 = await must('ked', 'POST', `${P}/pos/${po.id}/receipts`, { invoiceNo: INV, photos: await rcvPhotos(), lines: [
  { poLineId: l1.id, qtyBase: 110, unitPrice: 10, lotNo: 'L1', expDate: '2028-01-01', locationCode: 'A-01' },
  { poLineId: l2.id, qtyBase: 30, unitPrice: 20, lotNo: 'L2', expDate: '2028-06-01', locationCode: 'A-02', reason: 'ผู้แทนส่งไม่ครบ ส่งที่เหลือรอบหน้า' },
] });
ok(r1.receipt && r1.held === 0, 'ของครบ + ของขาดมีเหตุผล → รับเข้าเลย', r1);
const r2 = await must('ked', 'POST', `${P}/pos/${po.id}/receipts`, { invoiceNo: INV, photos: await rcvPhotos(), lines: [
  { poLineId: l2.id, qtyBase: 20, unitPrice: 22, lotNo: 'L2', expDate: '2028-06-01', locationCode: 'A-02', reason: 'ผู้แทนขึ้นราคา' },
] });
ok(r2.receipt && r2.held === 0 && r2.receipt.reviewStatus === 'wait_check', 'ราคาสูงกว่า PO → เข้าสต๊อกเลย รอตรวจตามหลัง', r2);
ok((await call('jae', 'POST', `${P}/receipts/${r2.receipt.id}/check`, {})).status === 403, 'คนที่ไม่ใช่ผู้ตรวจ ตรวจไม่ได้');
ok((await must('ked', 'POST', `${P}/receipts/${r2.receipt.id}/check`, {})).reviewStatus === 'wait_approve', 'เกดตรวจ → ราคาสูงกว่า ส่งพี่แจ็ค');
ok((await call('ked', 'POST', `${P}/receipts/${r2.receipt.id}/price-decision`, { approve: true })).status === 403, 'เกดอนุมัติราคาไม่ได้');
ok((await call('jack', 'POST', `${P}/receipts/${r2.receipt.id}/price-decision`, { approve: false })).status === 400, 'ไม่อนุมัติ ต้องมีเหตุผล');
ok((await must('jack', 'POST', `${P}/receipts/${r2.receipt.id}/price-decision`, { approve: true })).reviewStatus === 'approved', 'พี่แจ็คอนุมัติราคา');
ok((await call('ked', 'POST', `${P}/receipts/${r2.receipt.id}/check`, {})).status === 400, 'ตรวจซ้ำไม่ได้');
ok((await must('ked', 'POST', `${P}/receipts/${r1.receipt.id}/check`, {})).reviewStatus === 'checked', 'ใบตรง PO → ตรวจแล้วจบ');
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

console.log('รับของไม่มี PO');
ok((await call('ked', 'POST', `${P}/pos/retro`, { supplierId: sup.id, reason: 'อื่น ๆ', lines: [{ proId: P1, unitName: 'ชิ้น', unitNum: 1, qtyBase: 5, basePrice: 10 }] })).status === 400, 'เหตุผล "อื่น ๆ" ไม่ใส่รายละเอียด → 400');
const retro = await must('ked', 'POST', `${P}/pos/retro`, { supplierId: sup.id, reason: 'ผู้แทนส่งมาเองโดยไม่ได้สั่ง', lines: [{ proId: P1, unitName: 'ชิ้น', unitNum: 1, qtyBase: 5, basePrice: 10 }] });
ok(retro.isRetro && retro.status === 'agreed', 'สร้าง PO ย้อนหลัง ติดป้ายไม่มี PO', retro);
const rr = await must('ked', 'POST', `${P}/pos/${retro.id}/receipts`, { invoiceNo: INV + '-R', photos: await rcvPhotos(), lines: [{ poLineId: retro.lines[0].id, qtyBase: 5, unitPrice: 10, lotNo: 'LR', expDate: '2030-01-01', locationCode: 'A-01', reason: 'ผู้แทนส่งมาเอง' }], expiryConfirmed: true });
ok(!rr.receipt && rr.held === 1, 'ผู้รับรับของไม่มี PO → พักรอพี่แจ็คอนุมัติ', rr);
await must('su', 'POST', `${P}/receipt-approvals/${rr.approvalRequestId}/approve`); // พี่สุอนุมัติก่อนเข้าสต๊อกได้
ok((await must('jack', 'GET', `${P}/pos/${retro.id}`)).status === 'fully_received', 'พี่สุอนุมัติ → รับครบ');

console.log('รับสินค้า: ชำรุดในฟอร์มเดียว + วันหมดอายุไกล + แก้ใบรับก่อนตรวจ');
const pe = await must('su', 'POST', P + '/pos', { supplierId: sup.id, lines: [
  { proId: P1, unitName: 'ชิ้น', unitNum: 1, qtyBase: 40, basePrice: 10 },
  { proId: P2, unitName: 'ชิ้น', unitNum: 1, qtyBase: 10, basePrice: 20 },
] });
await must('su', 'POST', `${P}/pos/${pe.id}/submit`);
await must('jack', 'POST', `${P}/pos/${pe.id}/approve`);
await must('su', 'POST', `${P}/pos/${pe.id}/send`);
const [e1, e2] = (await must('su', 'GET', `${P}/pos/${pe.id}`)).lines;
const q1 = await must('ked', 'GET', `${P}/receiving/queue?q=${pe.no}`);
ok(q1.length === 1 && q1[0].lines.length === 2 && q1[0].progress.done === 0, 'PO อยู่ในคิวรอรับ', q1);
const INV_E = INV + '-E';
const farBody = { invoiceNo: INV_E, photos: await rcvPhotos(), lines: [
  { poLineId: e1.id, qtyBase: 40, unitPrice: 10, lotNo: 'LE1', expDate: '2099-01-01', locationCode: 'A-01' },
  { poLineId: e2.id, qtyBase: 8, unitPrice: 20, lotNo: 'LE2', expDate: '2028-01-01', locationCode: 'A-01', rejectQty: 2, rejectReason: 'damaged', rejectAfter: 'close', rejectNote: 'กล่องแตก' },
] };
ok((await call('ked', 'POST', `${P}/pos/${pe.id}/receipts`, farBody)).status === 400, 'วันหมดอายุเกิน 3 ปี ไม่ติ๊กยืนยัน → 400');
const re = await must('ked', 'POST', `${P}/pos/${pe.id}/receipts`, { ...farBody, expiryConfirmed: true });
ok(re.receipt && re.rejection && re.held === 0, 'รับ + ชำรุดในคำสั่งเดียว → ใบรับ + ใบไม่รับ', re);
const q2 = (await must('ked', 'GET', `${P}/receiving/queue?q=${pe.no}`))[0];
ok(!q2 || q2.lines.every((l) => l.remainingBase === 0), 'ชำรุดแล้วปิดยอด → ไม่ค้างรับ', q2);
await sleep(5000);
const payE = async (inv) => (await must('jiab', 'GET', `${F}/payables?supplierId=${sup.id}`)).find((x) => x.invoiceNo === inv);
ok(Number((await payE(INV_E)).subtotal) === 560, 'ตั้งหนี้ตามที่รับ (40×10 + 8×20)');
const gd = await must('ked', 'GET', `${P}/receipts/${re.receipt.id}`);
const g1 = gd.lines.find((l) => l.proId === P1);
ok((await call('ked', 'PUT', `${P}/receipts/${re.receipt.id}`, { lines: [{ id: g1.id, qtyBase: 38 }] })).status === 400, 'แก้ใบรับไม่มีเหตุผล → 400');
const ed = await must('ked', 'PUT', `${P}/receipts/${re.receipt.id}`, { reason: 'นับใหม่ได้ 38 + ล็อต/วันหมดอายุคีย์ผิด', lines: [{ id: g1.id, qtyBase: 38, lotNo: 'LE1B', expDate: '2028-03-01', reason: 'นับใหม่' }] });
ok(ed.editCount === 1 && ed.changes.length === 1, 'แก้ใบรับก่อนตรวจ → ครั้งที่ 1', ed);
const ed2 = await must('ked', 'PUT', `${P}/receipts/${re.receipt.id}`, { reason: 'เลขบิลตามใบจริง', invoiceNo: INV_E + 'X' });
ok(ed2.editCount === 2, 'แก้เลขบิล → ครั้งที่ 2', ed2);
await sleep(6000);
ok(Number((await payE(INV_E + 'X'))?.subtotal) === 540 && (await payE(INV_E)) === undefined, 'หนี้ย้ายไปเลขบิลใหม่ ยอดตามที่แก้ (38×10 + 8×20)');
const st = await must('ked', 'GET', `${I}/stock/${P1}`);
ok(!st.lots.some((l) => l.lotNo === 'LE1' && Number(l.qtyBase) > 0) && st.lots.some((l) => l.lotNo === 'LE1B' && Number(l.qtyBase) === 38), 'สต๊อกย้ายไปล็อตที่แก้ จำนวน 38', st.lots);
ok((await must('ked', 'GET', `${P}/receipts/${re.receipt.id}`)).edits.length === 2, 'มีประวัติการแก้ 2 ครั้ง');
await must('ked', 'POST', `${P}/receipts/${re.receipt.id}/check`, {});
ok((await call('ked', 'PUT', `${P}/receipts/${re.receipt.id}`, { reason: 'ลองแก้หลังตรวจ', invoiceNo: INV_E })).status === 400, 'ตรวจแล้วแก้ไม่ได้ → 400');

console.log('โปรโมชั่น + รายงาน + ค่าตั้ง');
const promo = await must('su', 'POST', `${P}/promotions`, { name: 'E2E ' + run, scopeType: 'products', scopeIds: [P1], countBy: 'qty', minValue: 10, rewardType: 'free', freeItems: [{ proId: P1, qty: 1, unitName: 'ชิ้น', unitNum: 1 }], startDate: '2026-01-01', endDate: '2026-01-31' });
await must('su', 'POST', `${P}/promotions/${promo.id}/submit`);
ok((await call('su', 'POST', `${P}/promotions/${promo.id}/approve`)).status === 403, 'ทีมโปรอนุมัติเองไม่ได้ → 403');
ok((await must('jack', 'POST', `${P}/promotions/${promo.id}/approve`)).status === 'approved', 'พี่แจ็คอนุมัติโปร');
const edited = await must('su', 'PUT', `${P}/promotions/${promo.id}`, { ...promo, minValue: 12, startDate: '2026-01-01', endDate: '2026-01-31' });
ok(edited.status === 'pending' && edited.version === 2, 'แก้โปรที่อนุมัติแล้ว → รออนุมัติใหม่', edited);
const an = await must('jack', 'GET', `${P}/promotions/${promo.id}/analysis`);
ok(Array.isArray(an.series) && an.verdict, 'วิเคราะห์โปรได้', an);
const rep = await must('su', 'GET', `${P}/sales-report?from=2025-12&to=2026-02&groupBy=supplier`);
ok(rep.months.length === 3 && Array.isArray(rep.effect), 'รายงานยอดขาย 3 เดือน', rep);
ok((await call('su', 'PUT', `${P}/settings`, { po_auto_cancel_days: 15 })).status === 403, 'แก้ค่าตั้ง ต้องเป็นผู้อนุมัติ');
ok((await call('jack', 'PUT', `${P}/settings`, { po_auto_cancel_days: 3 })).status === 400, 'ยกเลิกอัตโนมัติน้อยกว่า 7 วัน → 400');
ok(Array.isArray(await must('jack', 'POST', `${P}/jobs/auto-cancel`)), 'รันงานยกเลิกยอดค้างได้');

console.log('ขั้นตอนอนุมัติ/ส่งต่อแบบตั้งค่าได้');
const mkPo = async (user, qtyBase = 10, price = 10) => (await must(user, 'POST', P + '/pos', { supplierId: sup.id, lines: [{ proId: P1, unitName: 'ชิ้น', unitNum: 1, qtyBase, basePrice: price }] }));
ok((await call('jack', 'PUT', `${P}/settings`, { approval_mode: 'bogus' })).status === 400, 'approval_mode ผิดค่า → 400');
ok((await call('jack', 'PUT', `${P}/settings`, { auto_approve_limit: 0 })).status === 400, 'วงเงินต้องมากกว่า 0 → 400');
ok((await call('jack', 'PUT', `${P}/settings`, { rep_flow: 'bogus' })).status === 400, 'rep_flow ผิดค่า → 400');
await must('jack', 'PUT', `${P}/settings`, { approval_mode: 'self', rep_flow: 'merged', auto_approve_limit: null });
const sa = await mkPo('jack');
const saR = await must('jack', 'POST', `${P}/pos/${sa.id}/submit`);
ok(saR.status === 'approved' && saR.autoApproved === true, 'self: ผู้อนุมัติส่งเอง → อนุมัติในตัว', saR);
const sb = await mkPo('su');
ok((await must('su', 'POST', `${P}/pos/${sb.id}/submit`)).status === 'pending_approval', 'self: ผู้สั่งซื้อทั่วไปยังต้องรออนุมัติ');
const sendAgree = await must('jack', 'POST', `${P}/pos/${sa.id}/send-agree`);
ok(sendAgree.status === 'agreed', 'merged: ส่งผู้แทน+ยืนยันข้อตกลง ปุ่มเดียว → ตกลงแล้ว', sendAgree);
await must('jack', 'PUT', `${P}/settings`, { approval_mode: 'limit', auto_approve_limit: 1000 });
const lo = await mkPo('su', 10, 10);
ok((await must('su', 'POST', `${P}/pos/${lo.id}/submit`)).status === 'approved', 'limit: ยอด 100 ไม่เกินวงเงิน 1000 → อนุมัติเอง');
const hi = await mkPo('su', 1000, 10);
ok((await must('su', 'POST', `${P}/pos/${hi.id}/submit`)).status === 'pending_approval', 'limit: ยอด 10000 เกินวงเงิน → รออนุมัติ');
await must('jack', 'PUT', `${P}/settings`, { approval_mode: 'none', rep_flow: 'full' });
const nn = await mkPo('su');
ok((await must('su', 'POST', `${P}/pos/${nn.id}/submit`)).status === 'approved', 'none: ไม่ต้องอนุมัติ');
ok((await call('jack', 'POST', `${P}/pos/${nn.id}/send-agree`)).status === 400, 'full: ปุ่มเดียวใช้ไม่ได้ (ระบบตั้งแยกขั้น) → 400');
await must('jack', 'PUT', `${P}/settings`, { rep_flow: 'skip' });
const sk = await mkPo('su');
await must('su', 'POST', `${P}/pos/${sk.id}/submit`);
const skPo = await must('su', 'GET', `${P}/pos/${sk.id}`);
const skR = await must('ked', 'POST', `${P}/pos/${sk.id}/receipts`, { invoiceNo: INV + '-SKIP', photos: await rcvPhotos(), lines: [{ poLineId: skPo.lines[0].id, qtyBase: 10, unitPrice: 10, lotNo: 'LS', expDate: '2028-01-01', locationCode: 'A-01' }] });
ok(skR.receipt, 'skip: อนุมัติแล้วรับของได้เลย (ไม่ต้องส่งผู้แทน)', skR);
// คืนค่าตั้งเดิม
await must('jack', 'PUT', `${P}/settings`, { approval_mode: 'self', rep_flow: 'merged', auto_approve_limit: null });

console.log('ข้อตกลง / ไฟล์แนบ / ข้อเสนอผู้แทน / ลิงก์ดูสต๊อก');
// ไฟล์ตัวอย่าง (PNG 1x1) อัปโหลดผ่าน /files
async function upload(url, user) {
  const fd = new FormData(); fd.append('file', new Blob([PNG], { type: 'image/png' }), 'x.png');
  const r = await fetch(url, { method: 'POST', headers: user ? { authorization: 'Bearer ' + tok(user) } : {}, body: fd });
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { status: r.status, body: j };
}
const f1 = await upload(P + '/files', 'su'); ok(f1.status === 201 && f1.body.id, 'อัปโหลดไฟล์ข้อตกลง', f1);
const agr = await must('su', 'POST', P + '/agreements', { supplierId: sup.id, title: 'ตกลงคืนสินค้าใกล้หมดอายุได้ 6 เดือน', detail: 'ตกลงปากเปล่ากับผู้จัดการเขต', photos: [{ fileId: f1.body.id, kind: 'other' }] });
ok(agr.id, 'บันทึกข้อตกลง + แนบรูป', agr);
const agrList = await must('ked', 'GET', `${P}/agreements?supplierId=${sup.id}`);
ok(agrList.length === 1 && agrList[0].attachments.length === 1 && agrList[0].attachments[0].kind === 'agreement', 'ดูข้อตกลงพร้อมไฟล์แนบ (ทุกคนดูได้)', agrList);
ok((await call('ked', 'POST', P + '/agreements', { supplierId: sup.id, title: 'x' })).status === 403, 'ผู้รับของสร้างข้อตกลงไม่ได้ → 403');
const f2 = await upload(P + '/files', 'su');
const addAtt = await must('su', 'POST', P + '/attachments', { entityType: 'po', entityId: po.id, photos: [{ fileId: f2.body.id, kind: 'agreement' }] });
ok(addAtt.attachments.length === 1, 'แนบเอกสารข้อตกลงกับ PO');
ok((await call('su', 'POST', P + '/attachments', { entityType: 'promo_proposal', entityId: po.id, photos: [{ fileId: f2.body.id, kind: 'other' }] })).status === 400, 'แนบเข้า promo_proposal ตรง ๆ ไม่ได้ → 400');
const ctx = await must('jack', 'GET', `${P}/pos/${po.id}/context`);
ok(ctx.agreements.length === 1 && ctx.attachments.length === 1 && ctx.supplier.creditDays === 30, 'context ของ PO: ข้อตกลง + ไฟล์แนบ + เงื่อนไขบริษัท', { a: ctx.agreements.length, f: ctx.attachments.length });
// rebate แนบรูป
const f3 = await upload(P + '/files', 'su');
const reb = await must('su', 'POST', P + '/rebates', { supplierId: sup.id, fromDate: '2026-01-01', toDate: '2026-12-31', target: 100000, pct: 2, photos: [{ fileId: f3.body.id, kind: 'rebate' }] });
const rebs = await must('su', 'GET', `${P}/rebates?supplierId=${sup.id}`);
ok(rebs[0].attachments.length === 1, 'rebate แนบรูปได้');
// ลิงก์ผู้แทนดูสต๊อก (อายุสั้น)
const dept = await must('jack', 'POST', `${P}/suppliers/${sup.id}/departments`, { name: 'แผนกทดสอบ ' + run });
const repRow = await must('jack', 'POST', `${P}/departments/${dept.id}/reps`, { name: 'เซลล์ทดสอบ', phone: '0800000000' });
ok((await call('su', 'POST', `${P}/rep-links`, { repId: repRow.id, purpose: 'stock', hours: 0 })).status === 400, 'ลิงก์ดูสต๊อก 0 ชั่วโมง → 400');
ok((await call('su', 'POST', `${P}/rep-links`, { repId: repRow.id, purpose: 'stock', hours: 500 })).status === 400, 'ลิงก์ดูสต๊อก 500 ชั่วโมง → 400');
const lk = await must('su', 'POST', `${P}/rep-links`, { repId: repRow.id, purpose: 'stock' });
const hrs = (new Date(lk.expiresAt) - Date.now()) / 3600000;
ok(lk.path.startsWith('/rep-stock/') && hrs > 2.9 && hrs < 3.1, 'ลิงก์ดูสต๊อก: ค่าเริ่ม 3 ชั่วโมง', { path: lk.path.slice(0, 12), hrs });
const lk6 = await must('su', 'POST', `${P}/rep-links`, { repId: repRow.id, purpose: 'stock', hours: 6 });
ok(Math.abs((new Date(lk6.expiresAt) - Date.now()) / 3600000 - 6) < 0.1, 'ลิงก์ดูสต๊อก: ตั้งเอง 6 ชั่วโมง');
const view = await call(null, 'GET', `${P}/public/rep-stock/${lk.token}`);
ok(view.status === 200 && Array.isArray(view.body.rows) && view.body.supplier.code === sup.code && !JSON.stringify(view.body).includes('"cost"'), 'ผู้แทนเปิดดูสต๊อก (ไม่ต้อง login) เห็นเฉพาะของแผนกตัวเอง', view.body);
ok((await call(null, 'GET', `${P}/public/rep-deals/${lk.token}`)).status === 403, 'ลิงก์ดูสต๊อกใช้เป็นลิงก์ดีลไม่ได้ → 403');
ok((await call(null, 'GET', `${P}/public/rep-stock/bogus`)).status === 403, 'token มั่ว → 403');
// ข้อเสนอโปร/กิมมิกจากผู้แทน
const rf = await upload(`${P}/public/rep-files/${lk.token}`, null);
ok(rf.status === 201 && rf.body.id, 'ผู้แทนอัปโหลดรูปผ่านลิงก์', rf);
ok((await upload(`${P}/public/rep-files/bogus`, null)).status === 403, 'อัปโหลดด้วย token มั่ว → 403');
const prop = await call(null, 'POST', `${P}/public/rep-proposals/${lk.token}`, { kind: 'gimmick', title: 'ชิงโชคแจกเสื้อทุกการซื้อครบ 5 ลัง', detail: 'บริษัทออกของให้', fileIds: [rf.body.id] });
ok(prop.status === 201 || prop.status === 200, 'ผู้แทนเสนอกิมมิกพร้อมแนบรูป', prop);
ok((await call(null, 'POST', `${P}/public/rep-proposals/${lk.token}`, { title: 'x', fileIds: [f1.body.id] })).status === 400, 'แนบไฟล์ที่ไม่ได้อัปโหลดผ่านลิงก์นี้ → 400');
ok((await call(null, 'POST', `${P}/public/rep-proposals/${lk.token}`, { title: 'x', proIds: ['ไม่ใช่สินค้าของแผนกนี้'] })).status === 400, 'เสนอสินค้านอกแผนก → 400');
const mine = await call(null, 'GET', `${P}/public/rep-proposals/${lk.token}`);
ok(mine.body.length === 1 && mine.body[0].status === 'pending', 'ผู้แทนเห็นข้อเสนอของตัวเอง (รอร้านตรวจ)');
const pend = await must('su', 'GET', `${P}/proposals?status=pending`);
const theirs = pend.find((x) => x.id === prop.body.id);
ok(theirs && theirs.attachments.length === 1 && theirs.rep.name === 'เซลล์ทดสอบ', 'ร้านเห็นข้อเสนอ + ไฟล์แนบ + ชื่อเซลล์', theirs);
ok((await call('ked', 'POST', `${P}/proposals/${prop.body.id}/decide`, { action: 'accept' })).status === 403, 'ผู้รับของตัดสินข้อเสนอไม่ได้ → 403');
ok((await call('su', 'POST', `${P}/proposals/${prop.body.id}/decide`, { action: 'reject' })).status === 400, 'ไม่รับต้องใส่เหตุผล → 400');
await must('su', 'POST', `${P}/proposals/${prop.body.id}/decide`, { action: 'reject', reason: 'ไม่ตรงกับโปรที่ร้านจัด' });
const afterDecide = await call(null, 'GET', `${P}/public/rep-proposals/${lk.token}`);
ok(afterDecide.body[0].status === 'rejected' && afterDecide.body[0].reason === 'ไม่ตรงกับโปรที่ร้านจัด', 'ผู้แทนเห็นเหตุผลที่ไม่รับ');
// ลิงก์หมดอายุ / ยกเลิก
await must('su', 'POST', `${P}/rep-links/${lk.id}/revoke`);
ok((await call(null, 'GET', `${P}/public/rep-stock/${lk.token}`)).status === 403, 'ลิงก์ที่ยกเลิกแล้วใช้ไม่ได้ → 403');
// ค่าตั้งอายุลิงก์
ok((await call('jack', 'PUT', `${P}/settings`, { rep_stock_link_hours: 0 })).status === 400, 'rep_stock_link_hours 0 → 400');
await must('jack', 'PUT', `${P}/settings`, { rep_stock_link_hours: 2 });
const lk2 = await must('su', 'POST', `${P}/rep-links`, { repId: repRow.id, purpose: 'stock' });
ok(Math.abs((new Date(lk2.expiresAt) - Date.now()) / 3600000 - 2) < 0.1, 'ลิงก์ใหม่ใช้อายุตามค่าตั้ง (2 ชั่วโมง)');
await must('jack', 'PUT', `${P}/settings`, { rep_stock_link_hours: 3 });

console.log(fails ? `\n${fails} ข้อไม่ผ่าน` : '\nผ่านทั้งหมด');
console.log('RUN=' + run);
process.exit(fails ? 1 : 0);
