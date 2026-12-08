// ทดสอบระบบคืนสินค้าครบ flow (spec returns-cn ข้อ 10) — ⚠️ เขียนข้อมูลจริง ใช้กับ DB dev ในเครื่องเท่านั้น
// ต้องมี: core (4000) + purchasing/inventory/finance/returns + ข้อมูลจาก tools/dev-db (ลูกค้า DEMO-CUS-02, บิล DEMO-B-C2-RECENT, ผู้ขาย DEMO-V02)
// ใช้: node services/returns/test/e2e-returns.mjs
const CORE = 'http://127.0.0.1:4000/api', R = 'http://127.0.0.1:4500/api/returns', P = 'http://127.0.0.1:4200/api/purchasing', I = 'http://127.0.0.1:4300/api/inventory', F = 'http://127.0.0.1:4400/api/finance';
const tok = {};
const login = async (u) => tok[u] || (tok[u] = (await (await fetch(`${CORE}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: u, password: 'dev1234' }) })).json()).accessToken);
async function call(u, m, url, body) {
  const r = await fetch(url, { method: m, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + (await login(u)) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
  return { status: r.status, body: j };
}
const must = async (...a) => { const r = await call(...a); if (r.status >= 300) { console.log('FAIL', a[1], a[2], r.status, JSON.stringify(r.body).slice(0, 300)); process.exit(1); } return r.body; };
let fails = 0; const ok = (c, m, x) => { console.log((c ? '  ✓ ' : '  ✗ ') + m + (c || x === undefined ? '' : ' → ' + JSON.stringify(x).slice(0, 300))); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
async function upload(u) {
  const fd = new FormData();
  fd.append('file', new Blob([PNG], { type: 'image/png' }), 'photo.png');
  const r = await fetch(`${R}/files`, { method: 'POST', headers: { authorization: 'Bearer ' + (await login(u)) }, body: fd });
  return (await r.json()).id;
}
const lineOf = (rt, no) => rt.lines.find((l) => l.lineNo === no);
// ล็อตไม่ซ้ำต่อรอบ — รันซ้ำได้โดยไม่ปนกับข้อมูลรอบก่อน
const RUN = Date.now().toString(36).toUpperCase();
const LOT = (s) => `${s}-${RUN}`;
// บิลใหม่ทุกรอบ (กันคืนเกินที่ซื้อจากบิลเดียวกันข้ามรอบ) — เขียนลง DB dev ใน docker เท่านั้น
import { execSync } from 'child_process';
const BILL = `DEMO-B-E2E-${RUN}`;
execSync(`docker exec -i sangthong-dev-db psql -U postgres -d sangthong_admin -q -v ON_ERROR_STOP=1`, {
  input: `INSERT INTO bill (bill_id, cus_id, store_name, total_price, bill_status, payment_type, payment_period, shipping_address, create_at, bill_date, delivery_status)
VALUES ('${BILL}', 'DEMO-CUS-02', 'ร้านยาทดสอบ สาขาสอง', 3420, 'success', 'credit', '30', '-', now() - interval '5 days', now() - interval '5 days', 'สายส่ง');
INSERT INTO bill_detail (bill_detail_id, bill_id, pro_id, pro_name, pro_num, pro_unit, pro_price, pro_price_total, discount, create_at) VALUES
('${BILL}-1', '${BILL}', 'DEV-001', 'DEV-001', 2, 'โหล', '420', '840', 0, now() - interval '5 days'),
('${BILL}-2', '${BILL}', 'DEV-002', 'DEV-002', 10, 'ขวด', '200', '2000', 0, now() - interval '5 days'),
('${BILL}-3', '${BILL}', 'DEV-004', 'DEV-004', 10, 'ขวด', '60', '600', 20, now() - interval '5 days');
-- ล็อตที่ขาย (ปกติ MemberSoft ส่งผ่าน bridge ช่อง F)
INSERT INTO bridge.sold_lot (bill_no, line_no, lot, pro_id, unit, qty, updated_at) VALUES
('${BILL}', 1, '${LOT('PA-01')}', 'DEV-001', 'โหล', 2, now()),
('${BILL}', 2, '${LOT('VC-OLD')}', 'DEV-002', 'ขวด', 10, now()),
('${BILL}', 3, '${LOT('AL-09')}', 'DEV-004', 'ขวด', 10, now());`,
});

console.log('ไฟล์');
const photo = await upload('driver01');
ok(/^[0-9a-f-]{36}$/.test(photo), 'อัปโหลดรูปได้');
const fake = new FormData(); fake.append('file', new Blob([Buffer.from('#!/bin/sh\necho hi\n'.repeat(5))], { type: 'image/png' }), 'x.png');
ok((await fetch(`${R}/files`, { method: 'POST', headers: { authorization: 'Bearer ' + (await login('driver01')) }, body: fake })).status === 400, 'ไฟล์ปลอมนามสกุลรูป → 400');
const sig = await upload('driver01');

console.log('รับคืนหน้างาน (คนขับ)');
const hist = await must('driver01', 'GET', `${R}/customers/DEMO-CUS-02/purchases`);
const h = (p) => hist.find((x) => x.billId === BILL && x.proId === p);
ok(h('DEV-001')?.qtyBase === 24 && h('DEV-004')?.priceBase === 58, 'ประวัติซื้อจาก core: DEV-001 24 หน่วยย่อย, DEV-004 ราคาหลังส่วนลด 58/ขวด', hist);
const base = (p, extra) => ({ proId: p, billId: BILL, billDate: h(p).billDate, priceBase: h(p).priceBase, photoIds: [photo], ...extra });
ok((await call('driver01', 'POST', `${R}/rts`, { cusId: 'DEMO-CUS-02', cusName: 'ร้านยาทดสอบ สาขาสอง', lines: [{ ...base('DEV-001', { unitName: 'ขวด', unitNum: 1, qty: 1, reason: 'wrong_order' }), photoIds: [] }] })).status === 400, 'ไม่มีรูปสินค้า → บันทึกไม่ได้');
const rt0 = await must('driver01', 'POST', `${R}/rts`, {
  cusId: 'DEMO-CUS-02', cusName: 'ร้านยาทดสอบ สาขาสอง', routeName: 'สาย 3', returnerName: 'เภสัชร้าน',
  lines: [
    base('DEV-001', { unitName: 'โหล', unitNum: 12, qty: 1, reason: 'wrong_order' }),
    base('DEV-002', { unitName: 'ขวด', unitNum: 1, qty: 3, reason: 'expired', lotNo: LOT('VC-OLD'), expDate: '2026-12-31' }),
    base('DEV-004', { unitName: 'ขวด', unitNum: 1, qty: 2, reason: 'damaged' }),
    { reason: 'other', reasonNote: 'คนขับไม่ทราบสินค้า', photoIds: [photo] },
  ],
});
ok(rt0.no.startsWith('RT-') && lineOf(rt0, 4).status === 'need_items' && rt0.lines.length === 4, `${rt0.no} 4 บรรทัด หลายสาเหตุ, บรรทัดที่ไม่ทราบสินค้า = รอระบุรายการ`);

console.log('รับเข้าคลังและตรวจ (เกด)');
await must('ked', 'POST', `${R}/rts/${rt0.id}/arrive`);
await must('ked', 'POST', `${R}/rts/${rt0.id}/lines/${lineOf(rt0, 4).id}/items`, { proId: 'DEV-002', unitName: 'ขวด', unitNum: 1, qty: 1 });
const sups = await must('jack', 'GET', `${P}/suppliers`);
const v02 = sups.find((s) => s.code === 'DEMO-V02');
await must('jack', 'POST', `${R}/policies`, { supplierId: v02.id, repName: 'คุณบี (ทดสอบ)', beforeExpiryMonths: 6, afterExpiryMonths: 3, ratePct: 100, compTypes: ['cn', 'same'], mode: 'strict', slaDays: 14 });
const insp = (l, body) => call('ked', 'POST', `${R}/rts/${rt0.id}/lines/${l.id}/inspect`, body);
ok((await insp(lineOf(rt0, 2), { countedQty: 3, ours: true, condition: 'sellable', lotNo: LOT('VC-OLD'), route: 'restock', locationCode: 'A-01', comp: 'cn' })).body.message?.includes('หมดอายุ'), 'ของหมดอายุกลับสต๊อกขายไม่ได้ (acceptance 3)');
ok((await insp(lineOf(rt0, 1), { countedQty: 3, countNote: 'นับได้ 3 โหล', ours: true, condition: 'sellable', lotNo: LOT('PA-01'), route: 'restock', locationCode: 'A-01', comp: 'cn' })).body.message?.includes('คืนเกินที่ซื้อ'), 'คืนเกินที่ซื้อจากบิลเดิมไม่ได้ (acceptance 2)');
const wrongLot = await insp(lineOf(rt0, 1), { countedQty: 1, ours: true, condition: 'sellable', lotNo: LOT('NOPE'), route: 'restock', locationCode: 'A-01-01', comp: 'cn' });
ok(wrongLot.status === 400 && wrongLot.body.message?.includes('ล็อตไม่ตรง'), 'ล็อตไม่ตรงกับที่ขาย → เกดรับคืนไม่ได้', wrongLot.body);
const i1 = await insp(lineOf(rt0, 1), { countedQty: 1, ours: true, condition: 'sellable', lotNo: LOT('PA-01'), expDate: '2028-01-01', route: 'restock', locationCode: 'A-01-01', comp: 'cn' });
ok(i1.body.status === 'pending_restock', 'ร้านสั่งผิด สภาพดี → เสนอกลับสต๊อก รอพี่แจ็ค', i1.body);
await must('ked', 'POST', `${R}/rts/${rt0.id}/lines/${lineOf(rt0, 2).id}/inspect`, { countedQty: 3, ours: true, condition: 'unsellable', lotNo: LOT('VC-OLD'), expDate: '2026-12-31', route: 'supplier', supplierId: v02.id, comp: 'wait' });
await must('ked', 'POST', `${R}/rts/${rt0.id}/lines/${lineOf(rt0, 3).id}/inspect`, { countedQty: 2, ours: true, condition: 'unsellable', lotNo: LOT('AL-09'), expDate: '2027-06-30', route: 'writeoff', comp: 'cn' });
await must('ked', 'POST', `${R}/rts/${rt0.id}/lines/${lineOf(rt0, 4).id}/inspect`, { countedQty: 1, ours: false, condition: 'unsellable', lotNo: LOT('XX-1'), route: 'customer', comp: 'return_goods' });
ok((await call('ked', 'POST', `${R}/rts/${rt0.id}/lines/${lineOf(rt0, 1).id}/decide`, { approve: true })).status === 403, 'เกดอนุมัติกลับสต๊อกเองไม่ได้');
await must('jack', 'POST', `${R}/rts/${rt0.id}/lines/${lineOf(rt0, 1).id}/decide`, { approve: true });
await must('jack', 'POST', `${R}/rts/${rt0.id}/lines/${lineOf(rt0, 3).id}/decide`, { approve: true, photoIds: [photo] });
let rt = await must('ked', 'GET', `${R}/rts/${rt0.id}`);
ok(lineOf(rt, 1).status === 'restocked' && lineOf(rt, 2).status === 'wait_supplier' && lineOf(rt, 3).status === 'written_off' && lineOf(rt, 4).status === 'wait_return_customer', '4 บรรทัดไปคนละเส้นทาง (acceptance 4)', rt.lines.map((l) => l.status));

console.log('CN ลูกค้า');
const balBefore = ((await must('jack', 'GET', `${R}/credit-balances`)).find((b) => b.cusId === 'DEMO-CUS-02')?.left) || 0;
const c1 = await must('ked', 'POST', `${R}/credits`, { topic: 'return', rtId: rt0.id, lineIds: [lineOf(rt0, 1).id, lineOf(rt0, 3).id], settle: 'next_bill' });
ok(Number(c1.amount) === 12 * 35 + 2 * 58 && c1.status === 'pending_check', `ร่าง CN ${c1.draftNo} ${c1.amount} บาท = ราคาที่ลูกค้าซื้อ รอผู้ตรวจ`, c1);
ok((await call('jack', 'POST', `${R}/credits/${c1.id}/approve`)).status === 400, 'ข้ามผู้ตรวจ CN ไปอนุมัติไม่ได้ (acceptance 5)');
ok((await call('imm', 'POST', `${R}/credits/${c1.id}/check`, { lines: [{ i: 0, priceBase: 99 }] })).status === 400, 'ผู้ตรวจแก้ราคาเกินราคาที่ลูกค้าซื้อไม่ได้');
const chk = await must('imm', 'POST', `${R}/credits/${c1.id}/check`, {});
ok(chk.status === 'issued' && /^CN-\d{4}-\d{5}$/.test(chk.no), `อิ๋มตรวจ ยอด ≤ 2,000 → ออก ${chk.no}`, chk);
await must('jiab', 'POST', `${R}/credits/${c1.id}/allocate`, { billRef: 'บิลถัดไป DEMO-NEXT-1', amount: 300 });
ok((await call('jiab', 'POST', `${R}/credits/${c1.id}/allocate`, { billRef: 'DEMO-NEXT-2', amount: 300 })).status === 400, 'หัก CN เกินยอดคงเหลือไม่ได้');
const bal = await must('jack', 'GET', `${R}/credit-balances`);
ok(Math.abs((bal.find((b) => b.cusId === 'DEMO-CUS-02')?.left || 0) - balBefore - 236) < 0.01, 'ยอด CN คงเหลือของร้านเพิ่ม 236 (536 − หัก 300)', bal);
const c2 = await must('ked', 'POST', `${R}/credits`, { topic: 'price_fix', cusId: 'DEMO-CUS-02', cusName: 'ร้านยาทดสอบ สาขาสอง', billId: BILL, lines: [{ proId: 'DEV-002', qtyBase: 10, oldPriceBase: 200, newPriceBase: 190 }] });
const chk2 = await must('imm', 'POST', `${R}/credits/${c2.id}/check`, {});
ok(chk2.status === 'pending_approval', 'CN แก้ราคา (ไม่มีของคืน) → ต้องพี่แจ็คอนุมัติ', chk2);
await must('jack', 'POST', `${R}/credits/${c2.id}/approve`);

console.log('ส่งคืนบริษัท');
const q = await must('ked', 'GET', `${R}/supplier-queue`);
const g = q.find((x) => x.supplierId === v02.id);
ok(g && g.lines.some((l) => l.id === lineOf(rt0, 2).id) && g.lines[0].deadline, 'คิวรอส่งบริษัท จัดตามผู้ขาย มีวันหมดสิทธิ์คืน', g);
const sr = await must('ked', 'POST', `${R}/srs`, { supplierId: v02.id, lineIds: [lineOf(rt0, 2).id] });
await must('ked', 'POST', `${R}/srs/${sr.id}/send`, { receiverName: 'คุณบี (ทดสอบ)', photoIds: [photo] });
await must('ked', 'POST', `${R}/srs/${sr.id}/ack`, { ackNo: 'ACK-DEMO-7788' });
const srd = await must('ked', 'GET', `${R}/srs/${sr.id}`);
const srl = srd.lines[0];
ok((await call('ked', 'POST', `${R}/srs/${sr.id}/result`, { lines: [{ id: srl.id, approvedQty: 2, rejectedQty: 0, compType: 'cn' }] })).status === 400, 'อนุมัติ + ไม่อนุมัติ ต้องเท่ากับที่ส่ง');
await must('ked', 'POST', `${R}/srs/${sr.id}/result`, { lines: [{ id: srl.id, approvedQty: 2, rejectedQty: 1, approvedValue: 380, compType: 'cn', rejectReason: 'ล็อตนี้เกินกำหนดรับคืน' }] });
rt = await must('ked', 'GET', `${R}/rts/${rt0.id}`);
ok(lineOf(rt, 2).status === 'wait_customer_choice', 'อนุมัติ 2 ไม่อนุมัติ 1 → รอลูกค้าเลือก (acceptance 7)');
await must('jiab', 'POST', `${R}/srs/${sr.id}/credit`, { lineIds: [srl.id], cnNo: 'SUP-CN-DEMO-1', amount: 380, vat: 0 });
let fc;
for (let i = 0; i < 15 && !fc; i++) { await sleep(1000); fc = (await must('jiab', 'GET', `${F}/supplier-credits?supplierId=${v02.id}`)).find((c) => c.refNo === sr.no); }
ok(fc && Number(fc.amount) === 380 && fc.refType === 'SR', 'CN บริษัทไปถึงการเงิน (หักเจ้าหนี้ได้)', fc);
const found = await must('ked', 'GET', `${R}/search?q=ACK-DEMO-7788`);
ok(found.srs.some((s) => s.id === sr.id), 'ค้นด้วยเลขรับเรื่องของบริษัทเจอ (acceptance 11)');

console.log('ลูกค้าเลือก + ส่งคืน');
await must('su', 'POST', `${R}/rts/${rt0.id}/lines/${lineOf(rt0, 2).id}/choice`, { choice: 'destroy' });
const dl = (await must('driver01', 'GET', `${R}/deliveries`)).find((d) => d.rtId === rt0.id);
ok(dl && dl.kind === 'return_goods', 'งานส่งของคืนลูกค้าขึ้นในแอปคนขับ');
ok((await call('driver01', 'POST', `${R}/fulfillments/${dl.id}/deliver`, { receiverName: 'เภสัชร้าน' })).status === 400, 'ส่งคืนลูกค้าไม่มีลายเซ็น → บันทึกไม่ได้');
await must('driver01', 'POST', `${R}/fulfillments/${dl.id}/deliver`, { receiverName: 'เภสัชร้าน', signatureId: sig });
rt = await must('ked', 'GET', `${R}/rts/${rt0.id}`);
ok(rt.lines.every((l) => l.status === 'closed') && rt.closedAt, 'ทุกบรรทัดจบ → ปิดใบรับคืน', rt.lines.map((l) => [l.lineNo, l.status, l.compStatus]));
ok(rt.timeline.length >= 15, `timeline ต้นจนจบ ${rt.timeline.length} เหตุการณ์ (acceptance 10)`);

console.log('สต๊อก');
await sleep(4000);
const s1 = await must('ked', 'GET', `${I}/stock/DEV-001`);
ok(s1.lots.some((l) => l.lotNo === LOT('PA-01') && l.status === 'sellable' && l.qtyBase === 12), 'กลับสต๊อกขาย 12 ที่ A-01-01 ล็อต PA-01', s1.lots);
const m2 = await must('ked', 'GET', `${I}/stock/DEV-002/movements`);
ok(m2.some((m) => m.refNo === sr.no && Number(m.qtyBase) === -3), 'ส่งบริษัท: ของออกจากสถานะรอส่งคืน อ้าง SR');
const s2 = await must('ked', 'GET', `${I}/stock/DEV-002`);
ok(!s2.lots.some((l) => l.lotNo.endsWith(RUN) && ['hold', 'awaiting_return', 'awaiting_customer'].includes(l.status) && l.qtyBase !== 0), 'ไม่มีของคืนของรอบนี้ค้างในสถานะพัก/รอ หลังจบ', s2.lots);

const dash = await must('jack', 'GET', `${R}/dashboard`);
ok(typeof dash.toInspect === 'number' && dash.closed >= 1, 'dashboard คืนสินค้า', dash);
console.log('รายงานของคืนสำหรับผู้แทน');
const pendingRes = await fetch(`${R}/internal/supplier-pending?supplierId=${v02.id}`);
ok(pendingRes.status === 401, 'ช่องภายในต้องมี internal key', pendingRes.status);
const depts = v02.departments || [];
const repId = depts.flatMap((d) => d.reps || [])[0]?.id;
const lk = await must('jack', 'POST', `${P}/rep-links`, { repId, purpose: 'stock', hours: 1 });
const rep = await (await fetch(`${P}/public/rep-returns/${lk.token}`)).json();
ok(rep.available === true && Array.isArray(rep.rows), 'ลิงก์ผู้แทนเปิดรายงานของคืนได้', rep);
if (rep.rows.length) {
  const withPhoto = rep.rows.find((x) => x.photoIds.length);
  if (withPhoto) ok((await fetch(`${P}/public/rep-returns/${lk.token}/photos/${withPhoto.photoIds[0]}`)).status === 200, 'ผู้แทนเปิดรูปของคืนได้');
  ok((await fetch(`${P}/public/rep-returns/${lk.token}/photos/${sig}`)).status === 404, 'เปิดรูปอื่นที่ไม่อยู่ในรายงานไม่ได้');
  const ack = await fetch(`${P}/public/rep-returns/${lk.token}/ack`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ lineIds: rep.rows.map((x) => x.lineId) }) });
  ok(ack.status < 300 && (await (await fetch(`${P}/public/rep-returns/${lk.token}`)).json()).acked === true, 'ผู้แทนยืนยันว่าดูแล้ว');
}
console.log(fails ? `\n${fails} ข้อไม่ผ่าน` : '\nผ่านทั้งหมด');
process.exit(fails ? 1 : 0);
