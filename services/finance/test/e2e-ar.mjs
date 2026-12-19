// e2e ลูกหนี้ช่วงที่ 1 — ยิง API จริงของ finance + master-data ที่เปิดอยู่ (DB ทดสอบเท่านั้น)
//   set -a && . ./.env && set +a && node test/e2e-ar.mjs
// ต้องมี: finance `master=` ใน PEER_URLS · ผู้ใช้ REC (บันทึก — finance+approver) และ CONF (ยืนยัน — finance) ใน FINANCE_ROLES
// ลูกค้าทดสอบสร้างใหม่ทุกรอบ (ชื่อ E2E-AR-xxxx) ผ่าน master-data internal/customers/member
import { createHmac, randomBytes } from 'node:crypto';

const FIN = (process.env.FINANCE_URL || 'http://127.0.0.1:4400') + '/api/finance';
const MASTER = (process.env.MASTER_URL || 'http://127.0.0.1:4600') + '/api/master';
const SECRET = process.env.CORE_JWT_SECRET, KEY = process.env.INTERNAL_EVENT_KEY;
const REC = process.env.AR_E2E_RECORDER || 'dev_tester', CONF = process.env.AR_E2E_CONFIRMER || 'jiab';
if (!SECRET || !KEY) throw new Error('ต้องตั้ง CORE_JWT_SECRET และ INTERNAL_EVENT_KEY');

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const tok = (u) => {
  const h = b64({ alg: 'HS256', typ: 'JWT' }), p = b64({ userId: 'e2e-' + u, username: u, exp: Math.floor(Date.now() / 1000) + 600 });
  return `${h}.${p}.${createHmac('sha256', SECRET).update(`${h}.${p}`).digest('base64url')}`;
};
async function call(base, user, method, path, body, internal = false) {
  const headers = { 'content-type': 'application/json', ...(internal ? { 'x-internal-key': KEY } : { authorization: `Bearer ${tok(user)}` }) };
  const r = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text();
  let j;
  try { j = JSON.parse(t); } catch { j = t; }
  return { status: r.status, body: j };
}
const fin = (u, m, p, b) => call(FIN, u, m, p, b);
const event = (type, payload) => call(FIN, null, 'POST', '/internal/events', { eventId: `e2e-ar-${randomBytes(6).toString('hex')}`, type, payload }, true);
async function upload(user, entityId, kind) {
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), randomBytes(64)]);
  const fd = new FormData();
  fd.append('file', new Blob([png], { type: 'image/png' }), 'slip.png');
  fd.append('entityType', 'ar_receipt');
  fd.append('entityId', entityId);
  fd.append('kind', kind);
  const r = await fetch(FIN + '/attachments', { method: 'POST', headers: { authorization: `Bearer ${tok(user)}` }, body: fd });
  return { status: r.status, body: await r.json().catch(() => null) };
}
let pass = 0, fail = 0;
const check = (name, ok, extra) => { ok ? pass++ : fail++; console.log(`${ok ? '✓' : '✗'} ${name}${ok ? '' : ' → ' + JSON.stringify(extra)?.slice(0, 400)}`); };
const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const addDays = (d, n) => new Date(new Date(`${d}T00:00:00Z`).getTime() + n * 864e5).toISOString().slice(0, 10);

// ---------- ลูกค้าทดสอบ (เครดิต 30 วัน) ----------
const tag = randomBytes(3).toString('hex');
const phone = '09' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
const mem = await call(MASTER, null, 'POST', '/internal/customers/member', { name: `E2E-AR-${tag}`, phone, by: 'e2e' }, true);
check('สร้างลูกค้าทดสอบใน master-data', mem.status < 300 && mem.body?.customer?.id, mem);
const cust = mem.body.customer;
const cr = await call(MASTER, REC, 'PUT', `/customers/${cust.id}/credit`, { paymentTerm: 'credit', creditDays: 30, creditLimit: 50000, billingCycle: 'per_bill' });
check('ตั้งเครดิต 30 วัน (billingCycle)', cr.status < 300 && cr.body?.billingCycle === 'per_bill', cr);
const bad = await call(MASTER, REC, 'PUT', `/customers/${cust.id}/credit`, { paymentTerm: 'credit', creditDays: 30, billingCycle: 'weekly' });
check('billingCycle ผิด = 400', bad.status === 400, bad);
const res = await call(MASTER, null, 'POST', '/internal/customers/resolve', { codes: [cust.code] }, true);
check('resolve คืนเครดิต', res.body?.[0]?.credit?.creditDays === 30, res);

// ---------- ยอดยกมา ----------
const rows = [
  { type: 'O-SA', no: `OP${tag}1`, customer: cust.code, date: addDays(today, -90), due: addDays(today, -60), billAmt: 1500, balance: 1000 },
  { type: 'O-SA', no: `OP${tag}2`, customer: cust.code, date: addDays(today, -20), due: addDays(today, 10), billAmt: 800, balance: 800 },
  { type: 'I-CN', no: `CN${tag}1`, customer: cust.code, date: addDays(today, -30), balance: 150 }, // CN ค้างเป็นบวก ก็เป็นใบลดหนี้
  { type: 'O-SA', no: `OP${tag}3`, customer: 'NOPE-' + tag, date: addDays(today, -5), balance: 300 },
  { type: 'O-SA', no: `OP${tag}1`, customer: cust.code, date: addDays(today, -90), balance: 1000 },
  { type: 'O-SA', no: `OP${tag}4`, customer: cust.code, date: 'xx', balance: 10 },
];
const dry = await fin(REC, 'POST', '/ar/opening', { rows });
check('ยอดยกมา ดูก่อน: 4 แถวนำเข้า (บิล 3 + CN 1)', dry.status === 201 && dry.body.toImport === 4 && dry.body.bills === 3 && dry.body.credits === 1 && dry.body.apply === false, dry.body);
check('ยอดยกมา: ซ้ำในไฟล์/วันที่เพี้ยน/ไม่พบลูกค้า อยู่ใน issues', ['ซ้ำในไฟล์', 'วันที่เอกสารเพี้ยน', 'ไม่พบลูกค้า'].every((s) => dry.body.issues.some((i) => i.issue.includes(s))), dry.body.issues);
const noPerm = await fin('nobody_e2e', 'POST', '/ar/opening', { rows, apply: true });
check('ไม่มีสิทธิ์ ar.import = 403', noPerm.status === 403, noPerm);
const ap = await fin(REC, 'POST', '/ar/opening', { rows: rows.slice(0, 3), apply: true });
check('ยอดยกมา apply', ap.status === 201 && ap.body.toImport === 3 && ap.body.billAmount === 1800, ap.body);
const again = await fin(REC, 'POST', '/ar/opening', { rows: rows.slice(0, 3), apply: true });
check('apply ซ้ำ = ข้ามทั้งหมด', again.body.toImport === 0 && again.body.issues.every((i) => i.issue.includes('นำเข้าแล้ว')), again.body);

// ---------- บิลเครดิตจาก event ----------
const cash = await event('ar.invoice', { source: 'pos', sourceRef: `pos-${tag}-cash`, docNo: `POS${tag}C`, customerCode: cust.code, billDate: today, amount: 500, creditDays: 0 });
check('บิลเงินสด (เครดิต 0) ไม่ตั้งหนี้', cash.body?.ignored === 'cash', cash);
const ev = await event('ar.invoice', { source: 'pos', sourceRef: `pos-${tag}-1`, docNo: `POS${tag}1`, customerCode: cust.code, billDate: today, amount: 1200.5, seller: 'e2e' });
check('บิลเครดิตจาก event (เครดิตจากข้อมูลหลัก)', ev.status === 201 && ev.body?.invoiceId, ev);
const dup = await event('ar.invoice', { source: 'pos', sourceRef: `pos-${tag}-1`, docNo: `POS${tag}1`, customerCode: cust.code, billDate: today, amount: 1200.5 });
check('event ซ้ำ = duplicate', dup.body?.duplicate === true, dup);

let c = await fin(CONF, 'GET', `/ar/customers/${cust.code}`);
const posInv = c.body.invoices.find((i) => i.docNo === `POS${tag}1`);
check('ครบกำหนด = วันที่บิล + 30', posInv && posInv.dueDate.slice(0, 10) === addDays(today, 30), posInv);
check('ยอดค้าง 3,000.50 · เกินกำหนด 1,000 · CN 150', c.body.totals.balance === 3000.5 && c.body.totals.overdue === 1000 && c.body.totals.credit === 150, c.body.totals);
const sum = await fin(CONF, 'GET', `/ar/summary?q=${cust.code}`);
const srow = sum.body.rows.find((r) => r.customerCode === cust.code);
check('summary: 3 บิล, เกินกำหนด 1 บิล, สุทธิ 2,850.50', srow?.bills === 3 && srow.overdueBills === 1 && srow.net === 2850.5, srow);
const ov = await fin(CONF, 'GET', '/ar/summary?overdue=1');
check('summary overdue=1 มีร้านนี้', ov.body.rows.some((r) => r.customerCode === cust.code), ov.body.totals);

// ---------- รับเงินสดคนขับ (บางส่วน ตัดเก่าสุดก่อน) ----------
const r1 = await fin(REC, 'POST', '/ar/receipts', { customerCode: cust.code, method: 'cash_driver', amount: 1300, ref: 'รอบส่ง e2e' });
check('บันทึกรับเงิน → recorded + RR', r1.status === 201 && r1.body.status === 'recorded' && /^RR-/.test(r1.body.draftNo), r1.body);
const opInv1 = c.body.invoices.find((i) => i.docNo === `OP${tag}1`), opInv2 = c.body.invoices.find((i) => i.docNo === `OP${tag}2`);
check('แผนตัดเก่าสุดก่อน: OP1 1000 + OP2 300', r1.body.plan.map((p) => `${p.invoiceId}:${p.amount}`).join() === `${opInv1.id}:1000,${opInv2.id}:300`, r1.body.plan);
c = await fin(CONF, 'GET', `/ar/customers/${cust.code}`);
check('ยังไม่ยืนยัน = ยอดค้างไม่ลด, รอยืนยัน 1,300', c.body.totals.balance === 3000.5 && c.body.totals.pending === 1300, c.body.totals);
const self = await fin(REC, 'POST', `/ar/receipts/${r1.body.id}/confirm`);
check('คนบันทึกยืนยันเองไม่ได้ (403)', self.status === 403, self);
const ok1 = await fin(CONF, 'POST', `/ar/receipts/${r1.body.id}/confirm`);
check('ยืนยัน → confirmed + RC', ok1.status === 201 && ok1.body.status === 'confirmed' && /^RC-/.test(ok1.body.no), ok1.body);
const twice = await fin(CONF, 'POST', `/ar/receipts/${r1.body.id}/confirm`);
check('ยืนยันซ้ำไม่ได้', twice.status === 400, twice);
c = await fin(CONF, 'GET', `/ar/customers/${cust.code}`);
const st = (doc) => c.body.invoices.find((i) => i.docNo === doc);
check('หลังยืนยัน: ค้าง 1,700.50, OP1 ไม่อยู่ในบิลค้าง, OP2 partial', c.body.totals.balance === 1700.5 && !st(`OP${tag}1`) && st(`OP${tag}2`)?.status === 'partial' && st(`OP${tag}2`)?.remaining === 500, c.body.totals);

// ---------- โอน: ต้องมีสลิป ----------
const r2 = await fin(REC, 'POST', '/ar/receipts', { customerCode: cust.code, method: 'transfer', amount: 500, ref: 'TRX' + tag });
check('บันทึกโอน', r2.status === 201, r2.body);
const noSlip = await fin(CONF, 'POST', `/ar/receipts/${r2.body.id}/confirm`);
check('โอนไม่มีสลิป = ยืนยันไม่ได้', noSlip.status === 400 && String(noSlip.body.message).includes('สลิป'), noSlip.body);
const up = await upload(REC, r2.body.id, 'slip');
check('แนบสลิป (สิทธิ์ ar.receipt.create)', up.status === 201, up);
const att = await fin(CONF, 'GET', `/attachments?entityType=ar_receipt&entityId=${r2.body.id}`);
check('ดูไฟล์แนบด้วย ar.view', att.status === 200 && att.body.length === 1, att);
const att403 = await fin('nobody_e2e', 'GET', `/attachments?entityType=ar_receipt&entityId=${r2.body.id}`);
check('ไม่มีสิทธิ์ลูกหนี้ ดูไฟล์ไม่ได้', att403.status === 403, att403.status);
const ok2 = await fin(CONF, 'POST', `/ar/receipts/${r2.body.id}/confirm`);
check('โอน + สลิป ยืนยันได้', ok2.status === 201 && ok2.body.status === 'confirmed', ok2.body);

// ---------- ตรวจแผน / ซ้อน ----------
const over = await fin(REC, 'POST', '/ar/receipts', { customerCode: cust.code, method: 'cash_counter', amount: 99999 });
check('รับเกินยอดค้าง = 400 (ล่วงหน้ายังไม่เปิด)', over.status === 400, over.body);
const wrongInv = await fin(REC, 'POST', '/ar/receipts', { customerCode: cust.code, method: 'cash_counter', amount: 100, plan: [{ invoiceId: opInv1.id, amount: 100 }] });
check('เลือกบิลที่จ่ายครบแล้ว = 400', wrongInv.status === 400, wrongInv.body);
const chq0 = await fin(REC, 'POST', '/ar/receipts', { customerCode: cust.code, method: 'cheque', amount: 100 });
check('เช็คต้องมีธนาคาร/เลข/วันที่', chq0.status === 400, chq0.body);
const a1 = await fin(REC, 'POST', '/ar/receipts', { customerCode: cust.code, method: 'cash_driver', amount: 1000.5, plan: [{ invoiceId: posInv.id, amount: 1000.5 }] });
const a2 = await fin(REC, 'POST', '/ar/receipts', { customerCode: cust.code, method: 'cash_driver', amount: 1000, plan: [{ invoiceId: posInv.id, amount: 1000 }] });
check('รายการที่สองเตือนว่าซ้อนบิลเดียวกัน', a2.status === 201 && a2.body.overlap?.includes(a1.body.draftNo), a2.body.overlap);
const [x1, x2] = await Promise.all([fin(CONF, 'POST', `/ar/receipts/${a1.body.id}/confirm`), fin(CONF, 'POST', `/ar/receipts/${a2.body.id}/confirm`)]);
check('ยืนยันพร้อมกัน: ผ่าน 1 ไม่ผ่าน 1 (ไม่ตัดเกิน)', [x1.status, x2.status].sort().join() === '201,400', [x1.body, x2.body]);
const loser = x1.status === 400 ? a1 : a2;
const rj0 = await fin(CONF, 'POST', `/ar/receipts/${loser.body.id}/reject`, {});
check('ไม่ผ่านต้องมีเหตุผล', rj0.status === 400, rj0.body);
const rj = await fin(CONF, 'POST', `/ar/receipts/${loser.body.id}/reject`, { reason: 'ยอดซ้ำ e2e' });
check('ไม่ผ่าน → rejected', rj.body.status === 'rejected', rj.body);

// ---------- เงินสดหน้าร้าน = ใบเสร็จทันที (VAL-0017 R17-A3) ----------
await event('ar.invoice', { source: 'pos', sourceRef: `pos-${tag}-3`, docNo: `POS${tag}3`, customerCode: cust.code, billDate: today, amount: 200 });
const cc0 = await fin(CONF, 'GET', `/ar/customers/${cust.code}`);
const ctr = await fin(REC, 'POST', '/ar/receipts', { customerCode: cust.code, method: 'cash_counter', amount: 200, plan: [{ invoiceId: cc0.body.invoices.find((i) => i.docNo === `POS${tag}3`).id, amount: 200 }] });
check('เงินสดหน้าร้าน: ยืนยัน + ออก RC ทันที', ctr.status === 201 && ctr.body.status === 'confirmed' && /^RC-/.test(ctr.body.no || '') && ctr.body.confirmedBy === 'auto:cash_counter', ctr.body);
const cc1 = await fin(CONF, 'GET', `/ar/customers/${cust.code}`);
check('เงินสดหน้าร้าน: หนี้ลดทันที 200', Math.round((cc0.body.totals.balance - cc1.body.totals.balance) * 100) / 100 === 200, [cc0.body.totals, cc1.body.totals]);
const ctr2 = await fin(REC, 'POST', '/ar/receipts', { customerCode: cust.code, method: 'cash_counter', amount: 200, plan: [{ invoiceId: cc0.body.invoices.find((i) => i.docNo === `POS${tag}3`).id, amount: 200 }] });
check('เงินสดหน้าร้านซ้ำบิลที่จ่ายแล้ว = 400', ctr2.status === 400, ctr2.body);

// ---------- ยกเลิก ----------
const r3 = await fin(REC, 'POST', '/ar/receipts', { customerCode: cust.code, method: 'cheque', amount: 100, chequeBank: 'TTB', chequeNo: '123456', chequeDate: today });
const cc = await fin(REC, 'POST', `/ar/receipts/${r3.body.id}/cancel`, { reason: 'กรอกผิด' });
check('คนบันทึกยกเลิกก่อนยืนยัน', cc.body.status === 'cancelled', cc.body);
const upClosed = await upload(REC, r3.body.id, 'cheque');
check('แนบไฟล์รายการที่ปิดแล้วไม่ได้', upClosed.status === 400, upClosed);
c = await fin(CONF, 'GET', `/ar/customers/${cust.code}`);
const before = c.body.totals.balance;
const confMe = await fin(CONF, 'GET', '/me');
if (!confMe.body.permissions?.includes('ar.receipt.void')) {
  const vd0 = await fin(CONF, 'POST', `/ar/receipts/${r1.body.id}/void`, { reason: 'x' });
  check(`${CONF} ไม่มี ar.receipt.void → ยกเลิกใบเสร็จไม่ได้`, vd0.status === 403, vd0.status);
}
const vd = await fin(REC, 'POST', `/ar/receipts/${r1.body.id}/void`, { reason: 'ใบเสร็จผิด e2e' });
check('ยกเลิกใบเสร็จ → void', vd.body.status === 'void', vd.body);
c = await fin(CONF, 'GET', `/ar/customers/${cust.code}`);
check('หนี้กลับ +1,300', c.body.totals.balance === Math.round((before + 1300) * 100) / 100, [before, c.body.totals]);
const vd2 = await fin(REC, 'POST', `/ar/receipts/${r1.body.id}/void`, { reason: 'ซ้ำ' });
check('ยกเลิกซ้ำไม่ได้', vd2.status === 400, vd2.body);

// ---------- ยกเลิกบิลที่ต้นทาง ----------
const ev2 = await event('ar.invoice', { source: 'pos', sourceRef: `pos-${tag}-2`, docNo: `POS${tag}2`, customerCode: cust.code, billDate: today, amount: 50 });
const vEv = await event('ar.invoice.void', { source: 'pos', sourceRef: `pos-${tag}-2`, reason: 'ยกเลิกบิล e2e' });
check('ยกเลิกบิลที่ยังไม่มีรับชำระ', ev2.body?.invoiceId && vEv.body?.ok === true && !vEv.body.duplicate, vEv);
const vPaid = await event('ar.invoice.void', { source: 'pos', sourceRef: `pos-${tag}-1`, reason: 'x' });
check('บิลที่มีรับชำระแล้ว ยกเลิกไม่ได้', vPaid.status === 400, vPaid);

// ---------- รายงานรายวัน / รายการ ----------
const daily = await fin(CONF, 'GET', `/ar/daily?date=${today}`);
check('ตรวจเงินรายวัน มีโอน 500 ยืนยันแล้ว', daily.body.rows.some((g) => g.method === 'transfer' && g.confirmed >= 500), daily.body);
const list = await fin(CONF, 'GET', `/ar/receipts?customerCode=${cust.code}`);
check('รายการรับเงินของร้าน 6 รายการ + จำนวนไฟล์แนบ', list.body.length === 6 && list.body.find((r) => r.id === r2.body.id)?.attachments === 1, list.body.length);
const one = await fin(CONF, 'GET', `/ar/receipts/${r2.body.id}`);
check('ใบเดียวมี planDetail + ไฟล์', one.body.planDetail?.[0]?.docNo && one.body.attachments?.length === 1, one.body.planDetail);
const inv = await fin(CONF, 'GET', `/ar/invoices?docNo=OP${tag}`);
check('ค้นบิลจากเลขที่', inv.body.length === 2, inv.body.length);
const none = await fin('nobody_e2e', 'GET', '/ar/summary');
check('ไม่มีสิทธิ์ ar.view = 403', none.status === 403, none.status);

console.log(`\n${pass} ผ่าน, ${fail} ไม่ผ่าน`);
process.exit(fail ? 1 : 0);
