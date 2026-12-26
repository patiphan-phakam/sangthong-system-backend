// ทดสอบขายหน้าร้านทั้งเส้นทาง กับ sales + master-data + inventory ที่รันอยู่ (DB dev เท่านั้น — สร้างสินค้าชื่อขึ้นต้น "E2E POS")
//   set -a && . ./.env && set +a && node test/e2e-sales.mjs
import { createHmac } from 'crypto';

const SALES = (process.env.SALES_URL || 'http://127.0.0.1:4700') + '/api/sales';
const MASTER = (process.env.MASTER_URL || 'http://127.0.0.1:4600') + '/api/master';
const INV = (process.env.INVENTORY_URL || 'http://127.0.0.1:4300') + '/api/inventory';
const PUR = (process.env.PURCHASING_URL || 'http://127.0.0.1:4200') + '/api/purchasing';
const SECRET = process.env.CORE_JWT_SECRET;
const KEY = process.env.INTERNAL_EVENT_KEY;
if (!SECRET || !KEY) throw new Error('ต้องตั้ง CORE_JWT_SECRET และ INTERNAL_EVENT_KEY');

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
function token(username) {
  const h = b64({ alg: 'HS256', typ: 'JWT' });
  const p = b64({ userId: 'u-' + username, username, exp: Math.floor(Date.now() / 1000) + 3600 });
  return `${h}.${p}.${createHmac('sha256', SECRET).update(`${h}.${p}`).digest('base64url')}`;
}
async function call(base, user, method, path, body, internal = false) {
  const headers = { 'content-type': 'application/json' };
  if (internal) headers['x-internal-key'] = KEY;
  else if (user) headers.authorization = 'Bearer ' + token(user);
  const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
}
let failed = 0;
function check(name, cond, extra) {
  console.log(`${cond ? '✓' : '✗'} ${name}${cond ? '' : ' — ' + JSON.stringify(extra)?.slice(0, 500)}`);
  if (!cond) failed++;
}
const ok = (r) => r.status >= 200 && r.status < 300;
const sales = (u, ...a) => call(SALES, u, ...a);
const master = (u, ...a) => call(MASTER, u, ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitOutbox(pred, label) {
  for (let i = 0; i < 20; i++) {
    const v = await pred();
    if (v) return v;
    await sleep(500);
  }
  check(label + ' (รอ event)', false, 'timeout');
}

const stamp = Date.now().toString().slice(-6);
const proId = `E2EPOS${stamp}`;

check('health', ok(await sales(null, 'GET', '/health')));

// ---------- สินค้าใน master-data: กล่อง 10 แผง, แผง 10 เม็ด ราคา P1 ----------
let r = await master('jack', 'POST', '/products', {
  nameTh: `E2E POS ยาทดสอบ ${stamp}`, coreProId: proId, productType: 'GENERAL',
  units: [{ uom: 'BOX', contains: 'STRIP', containsQty: 10 }, { uom: 'STRIP', contains: 'TAB', containsQty: 10 }, { uom: 'TAB' }],
});
check('สร้างสินค้าใน master-data', ok(r), r.data);
const P = r.data;
const unit = (code) => P.units.find((u) => u.uom.code === code);
r = await master('su', 'POST', '/prices', { rows: [
  { productUnitId: unit('TAB').id, level: 'P1', price: 2 },
  { productUnitId: unit('STRIP').id, level: 'P1', price: 18 },
  { productUnitId: unit('STRIP').id, level: 'P2', price: 15 },
] });
check('ตั้งราคา P1/P2', ok(r), r.data);

// ---------- สต๊อกตั้งต้น 2 ล็อต (หมดอายุต่างกัน) ต้นทุน 1 บาท/เม็ด ----------
const recv = (lotNo, expDate, qtyBase, grn) => call(INV, null, 'POST', '/internal/events', { eventId: crypto.randomUUID(), type: 'goods.received', payload: { grnNo: grn, receivedAt: new Date().toISOString(), receivedBy: 'e2e', lines: [{ proId, lotNo, expDate, qtyBase, unitCost: 1, locationCode: 'UNASSIGNED' }] } }, true);
r = await recv('LATE', '2029-12-31', 100, `E2E-GRN-${stamp}-1`);
check('รับเข้าล็อต LATE (หมดอายุช้า) 100 เม็ด', ok(r), r.data);
r = await recv('SOON', '2027-06-30', 30, `E2E-GRN-${stamp}-2`);
check('รับเข้าล็อต SOON (หมดอายุก่อน) 30 เม็ด', ok(r), r.data);

// ---------- ตั้งค่า ----------
r = await sales('jack', 'GET', '/setup');
check('อ่านค่าตั้ง: สาขา/เครื่อง/ช่องทางชำระ/ชุดเลขที่', ok(r) && r.data.terminals.length >= 1 && r.data.paymentMethods.some((m) => m.code === 'CASH') && r.data.docSeries.some((s) => s.docType === 'TAX_INVOICE_ABB' && s.active), r.data);
const branch = r.data.branches[0];
const T = r.data.terminals.find((t) => t.code === 'P02') || r.data.terminals[0];
const terminalId = T.id;

r = await sales('jack', 'POST', '/doc-series/preview', { pattern: 'TV{BB}{MM}-{SEQ:5}', scope: 'branch', reset: 'month', terminalId });
check('ดูตัวอย่างเลขที่ก่อนบันทึก', ok(r) && /^TV\d{4}-00001$/.test(r.data.examples[0]) && r.data.afterReset, r.data);
r = await sales('jack', 'POST', '/doc-series/preview', { pattern: 'TV-{SEQ:5}', scope: 'branch', reset: 'month' });
check('รูปแบบที่ทำให้เลขชน (รีเซ็ตรายเดือนแต่ไม่มีเดือน) ถูกเตือน', ok(r) && r.data.errors.length > 0, r.data);
r = await sales('ked', 'POST', '/doc-series', { branchId: branch.id, docType: 'TAX_INVOICE_ABB', pattern: 'X{SEQ}', scope: 'branch', reset: 'never' });
check('พนักงานขายตั้งรูปแบบเลขที่ไม่ได้ (403)', r.status === 403, r);
// ตั้งรูปแบบใหม่ต่อเครื่อง (ทดสอบ token ครบ) แล้วกลับเป็นค่าเดิมท้ายการทดสอบ
const before = (await sales('jack', 'GET', '/setup')).data.docSeries.find((s) => s.docType === 'TAX_INVOICE_ABB' && s.active);
r = await sales('jack', 'POST', '/doc-series', { branchId: branch.id, docType: 'TAX_INVOICE_ABB', pattern: `E${stamp}{TERMINAL}{YY}{MM}{DD}-{SEQ:3}`, scope: 'terminal', reset: 'day' });
check('ตั้งรูปแบบเลขที่ใหม่ (แยกเครื่อง รีเซ็ตรายวัน)', ok(r), r.data);

// ---------- กะ ----------
const cur = await sales('ked', 'GET', `/shifts/current?terminalId=${terminalId}`);
if (cur.data && cur.data.shift) await sales('jack', 'POST', `/shifts/${cur.data.shift.id}/close`, { counted: { CASH: cur.data.cash.expected }, note: 'e2e ปิดกะค้าง' });
r = await sales('ked', 'POST', '/sales/checkout', { terminalId, lines: [{ productUnitId: unit('TAB').id, qty: 1 }], payments: [{ method: 'CASH', amount: 10 }] });
check('ยังไม่เปิดกะ → ขายไม่ได้', r.status === 400 && /เปิดกะ/.test(r.data.message), r.data);
r = await sales('ked', 'POST', '/shifts/open', { terminalId, openingCash: 500 });
check('เปิดกะ เงินทอน 500', ok(r), r.data);
const shiftId = r.data.id;
r = await sales('jae', 'POST', '/shifts/open', { terminalId, openingCash: 0 });
check('เปิดกะซ้อนบนเครื่องเดียวกันไม่ได้', r.status === 400, r.data);

// ---------- คำนวณบิล ----------
r = await sales('ked', 'POST', '/sales/quote', { terminalId, lines: [{ productUnitId: unit('STRIP').id, qty: 2 }, { productUnitId: unit('TAB').id, qty: 5 }] });
check('หาราคาจาก master-data: แผง 18, เม็ด 2 → 46', ok(r) && r.data.lines[0].unitPrice === 18 && r.data.lines[1].unitPrice === 2 && r.data.totals.total === 46, r.data);
check('VAT ใน (ค่าเริ่ม) ถอด VAT 7%', r.data.vatMode === 'inclusive' && r.data.totals.vatAmount === 3.01, r.data.totals);
r = await sales('ked', 'POST', '/sales/quote', { terminalId, priceLevel: 'P2', vatMode: 'exclusive', lines: [{ productUnitId: unit('STRIP').id, qty: 1 }] });
check('เลือกระดับราคา P2 + VAT นอก → 15 + 1.05', ok(r) && r.data.lines[0].unitPrice === 15 && r.data.totals.total === 16.05, r.data);
r = await sales('ked', 'POST', '/sales/quote', { terminalId, lines: [{ productUnitId: unit('STRIP').id, qty: 1, unitPrice: 5 }] });
check('แก้ราคาเองต่ำกว่าทุน → เตือน (ไม่บล็อก)', ok(r) && r.data.lines[0].belowCost === true && r.data.lines[0].warnings.includes('ขายต่ำกว่าทุน') && r.data.lines[0].errors.length === 0, r.data);

// ---------- พักบิล ----------
r = await sales('ked', 'POST', '/sales/hold', { terminalId, heldLabel: 'ป้าสมศรี', lines: [{ productUnitId: unit('TAB').id, qty: 3 }] });
check('พักบิล', ok(r) && r.data.status === 'held' && !r.data.docNo, r.data);
const heldId = r.data.id;
r = await sales('ked', 'GET', `/sales/held?terminalId=${terminalId}`);
check('เห็นบิลที่พักไว้', ok(r) && r.data.some((s) => s.id === heldId && s.lines.length === 1), r.data);

// ---------- ชำระ: แยกจ่าย โอน + เงินสด (ทอน) จากบิลที่พัก ----------
r = await sales('ked', 'POST', '/sales/checkout', {
  terminalId, saleId: heldId,
  lines: [{ productUnitId: unit('STRIP').id, qty: 2, discountPerUnit: 1 }, { productUnitId: unit('TAB').id, qty: 20 }],
  billDiscount: 4,
  payments: [{ method: 'TRANSFER', amount: 30, ref: 'SLIP-1' }, { method: 'CASH', amount: 100 }],
});
check('ชำระ: (17×2) + (2×20) − 4 = 70, โอน 30 + สด 100 ทอน 60', ok(r) && Number(r.data.total) === 70 && Number(r.data.change) === 60 && r.data.status === 'paid', r.data);
const S1 = r.data;
check(`เลขที่เอกสารตามรูปแบบที่ตั้ง (${S1.docNo})`, new RegExp(`^E${stamp}${T.code}\\d{6}-001$`).test(S1.docNo || ''), S1.docNo);
check('ยอดที่ตัดบิล: โอน 30 + สด 40', S1.payments.find((p) => p.methodCode === 'TRANSFER')?.amount == 30 && S1.payments.find((p) => p.methodCode === 'CASH')?.amount == 40, S1.payments);
r = await sales('ked', 'GET', `/sales/held?terminalId=${terminalId}`);
check('บิลที่พักหายไปเมื่อชำระแล้ว', !r.data.some((s) => s.id === heldId));
r = await sales('ked', 'POST', '/sales/checkout', { terminalId, lines: [{ productUnitId: unit('TAB').id, qty: 1 }], payments: [{ method: 'PROMPTPAY', amount: 5 }] });
check('QR จ่ายเกินยอดไม่ได้ (ทอนได้เฉพาะเงินสด)', r.status === 400, r.data);
r = await sales('ked', 'POST', '/sales/checkout', { terminalId, lines: [{ productUnitId: unit('TAB').id, qty: 1 }], payments: [{ method: 'CARD', amount: 2 }] });
check('บัตรต้องมีเลขอ้างอิง (โอนไม่บังคับแล้ว — SRC-0101 P8)', r.status === 400 && /อ้างอิง/.test(r.data.message), r.data);

// ---------- ตัดสต๊อก FEFO: 2 แผง (20) + 20 เม็ด = 40 เม็ด → SOON 30 หมด, LATE เหลือ 90 ----------
const stock = await waitOutbox(async () => {
  const s = await call(INV, 'jack', 'GET', `/stock/${proId}`);
  return s.data.sellable === 90 ? s.data : null;
}, 'ตัดสต๊อก');
if (stock) check('ตัดสต๊อก FEFO: ล็อตหมดอายุก่อนหมดก่อน (SOON 0, LATE 90)', !stock.lots.some((l) => l.lotNo === 'SOON' && l.qtyBase !== 0) && stock.lots.find((l) => l.lotNo === 'LATE')?.qtyBase === 90, stock);
let mv = await call(INV, 'jack', 'GET', `/stock/${proId}/movements`);
check('movement ประเภท sale อ้างเลขที่บิล + ต้นทุน (แผง: SOON 20 · เม็ด: SOON 10 + LATE 10)', mv.data.filter((m) => m.type === 'sale' && m.refNo === S1.docNo).length === 3 && mv.data.every((m) => m.type !== 'sale' || Number(m.unitCost) === 1), mv.data.slice(0, 3));

// ---------- บิลที่ 2: ระบุล็อต LATE เอง + ราคาต่ำกว่าทุน (เตือน + บันทึกแจ้งเตือนใน master) ----------
// คีย์ราคาเองต่ำกว่าทุน = ล็อก (SRC-0120): แคชเชียร์ทำไม่ได้ ต้องให้ผู้มีสิทธิ์ sale.below_cost (jack) ปลดล็อก → ticket
const below = { terminalId, lines: [{ productUnitId: unit('STRIP').id, qty: 1, unitPrice: 5, lotNo: 'LATE' }], payments: [{ method: 'CASH', amount: 5 }] };
r = await sales('ked', 'POST', '/sales/checkout', below);
check('คีย์ราคาต่ำกว่าทุน แคชเชียร์ชำระไม่ได้ (ล็อก)', r.status === 400 && /ต่ำกว่าทุน/.test(r.data?.message || ''), r.data);
const unlock = await sales('jack', 'POST', '/below-cost/unlock', {});
check('ผู้มีสิทธิ์ปลดล็อกได้ ticket', unlock.status === 201 && !!unlock.data?.ticket, unlock.data);
r = await sales('ked', 'POST', '/sales/checkout', { ...below, belowCostTicket: unlock.data?.ticket });
check('ขายต่ำกว่าทุนได้เมื่อปลดล็อก เลขที่รันต่อ -002', ok(r) && /-002$/.test(r.data.docNo) && r.data.lines[0].belowCost === true, r.data);
const S2 = r.data;
await sleep(800);
r = await master('jack', 'GET', '/price-alerts');
const alerts = Array.isArray(r.data) ? r.data : r.data.rows || [];
check('master-data บันทึกแจ้งเตือนขายต่ำกว่าทุนอ้างเลขที่บิล', alerts.some((x) => x.refType === 'POS' && x.refId === S2.docNo), alerts.slice(0, 2));

// ---------- บิลชำระแล้วแก้ไม่ได้ / ยกเลิก ----------
r = await sales('ked', 'DELETE', `/sales/${S1.id}`);
check('ลบบิลที่ชำระแล้วไม่ได้', r.status === 400, r.data);
r = await sales('ked', 'POST', `/sales/${S1.id}/void`, { reason: 'ลูกค้าเปลี่ยนใจ' });
check('พนักงานขายยกเลิกบิลเองไม่ได้ (403)', r.status === 403, r);
r = await sales('jack', 'POST', `/sales/${S1.id}/void`, { reason: 'ลูกค้าเปลี่ยนใจ' });
check('ผู้จัดการยกเลิกบิล → ได้เลขใบยกเลิก', ok(r) && r.data.status === 'voided' && /^CN\d{4}-\d{4}$/.test(r.data.voidDocNo), r.data);
r = await sales('jack', 'POST', `/sales/${S1.id}/void`, { reason: 'ซ้ำ' });
check('ยกเลิกซ้ำไม่ได้', r.status === 400, r.data);
const back = await waitOutbox(async () => {
  const s = await call(INV, 'jack', 'GET', `/stock/${proId}`);
  return s.data.sellable === 120 ? s.data : null;
}, 'คืนสต๊อก');
if (back) check('ยกเลิก → คืนสต๊อกเข้าล็อตเดิม (SOON 30 กลับมา)', back.lots.find((l) => l.lotNo === 'SOON')?.qtyBase === 30, back);

// ---------- ปิดกะ ----------
r = await sales('ked', 'POST', `/shifts/${shiftId}/cash`, { kind: 'out', amount: 100, reason: 'นำเงินเข้าตู้เซฟ' });
check('นำเงินออกระหว่างกะ', ok(r), r.data);
r = await sales('ked', 'GET', `/shifts/${shiftId}`);
// เงินสด: 500 + 5 (บิล 2) − 100 = 405 (บิล 1 ถูกยกเลิก ไม่นับ)
check('ยอดกะที่ระบบคิด: เงินสด 405, 1 บิล, ยกเลิก 1', ok(r) && r.data.cash.expected === 405 && r.data.bills === 1 && r.data.voided === 1, r.data);
r = await sales('ked', 'POST', `/shifts/${shiftId}/close`, { counted: {} });
check('ปิดกะต้องนับเงินสด', r.status === 400, r.data);
r = await sales('ked', 'POST', `/shifts/${shiftId}/close`, { counted: { CASH: 400 }, note: 'ขาด 5 บาท' });
check('ปิดกะ ขาด 5', ok(r) && Number(r.data.diffTotal) === -5 && r.data.status === 'closed', r.data);

// ---------- ประวัติ ----------
r = await sales('jack', 'GET', `/audit?scope=TERMINAL&scopeRef=${terminalId}&take=50`);
const acts = r.data.rows.map((x) => x.action);
check('log ครบ: เปิดกะ พักบิล ขาย ยกเลิก นำเงินออก ปิดกะ', ['เปิดกะ', 'พักบิล', 'ขาย (ชำระแล้ว)', 'ยกเลิกบิล', 'นำเงินออกจากลิ้นชัก', 'ปิดกะ'].every((a) => acts.includes(a)), acts);
const sold = r.data.rows.find((x) => x.action === 'ขาย (ชำระแล้ว)' && x.entityRef === S2.docNo);
check('log การขายบันทึกการแก้ราคา/ต่ำกว่าทุน', sold && sold.detail.notable.some((n) => n.kind === 'แก้ราคา') && sold.detail.notable.some((n) => n.kind === 'ต่ำกว่าทุน'), sold);

// ---------- สมาชิก / แต้ม / แพ้ยา (กะใหม่ ชำระ PromptPay ไม่กระทบยอดกะก่อนหน้า) ----------
r = await sales('ked', 'POST', '/shifts/open', { terminalId, openingCash: 0 });
check('members: เปิดกะใหม่', ok(r), r.data);
const shift2 = r.data.id;
const phone = '09' + String(Date.now()).slice(-8);
r = await sales('ked', 'POST', '/members', { name: `E2E สมาชิก ${stamp}`, phone: phone.replace(/(\d{3})(\d{3})(\d{4})/, '$1-$2-$3') });
check('members: สมัครสมาชิก (ชื่อ + เบอร์)', ok(r) && r.data.created === true && /^C\d+/.test(r.data.customer.code) && r.data.customer.customerType === 'POS_MEMBER' && r.data.customer.phone === phone, r.data);
const M = r.data.customer;
r = await sales('jae', 'POST', '/members', { name: 'ชื่ออื่น', phone: '+66' + phone.slice(1) });
check('members: เบอร์ซ้ำ → คืนลูกค้าเดิม ไม่สร้างใหม่', ok(r) && r.data.created === false && r.data.customer.id === M.id, r.data);
r = await sales('ked', 'POST', '/members', { name: 'x', phone: '12345' });
check('members: เบอร์ผิดรูปแบบ 400', r.status === 400, r.data);
const phone2 = '08' + String(Date.now() + 7).slice(-8);
const tax2 = String(Date.now()).slice(-12).padStart(12, '1') + '7';
r = await sales('ked', 'POST', '/members', { name: `E2E ร้าน ${stamp}`, phone: phone2, kind: 'org', taxId: tax2, branchNo: '00000', email: 'shop@example.com', lineId: 'e2eshop', contactName: 'คุณเอ', note: 'ส่งหลังร้าน',
  address: { line1: '12/3 ถ.สุขุมวิท', subdistrict: 'คลองเตย', district: 'คลองเตย', province: 'กรุงเทพมหานคร', postcode: '10110' } });
check('members: เพิ่มลูกค้าพร้อมที่อยู่/เลขภาษี/อีเมล/LINE', ok(r) && r.data.created === true, r.data);
r = await sales('jae', 'POST', '/members', { name: 'ชื่ออื่น', phone: '0' + String(Date.now() + 11).slice(-9), taxId: tax2, branchNo: '00000' });
check('members: เลขภาษี+สาขาซ้ำ → คืนลูกค้าเดิม', ok(r) && r.data.created === false && r.data.customer.displayName === `E2E ร้าน ${stamp}`, r.data);
r = await sales('ked', 'POST', '/members', { name: 'x', phone: '0' + String(Date.now() + 13).slice(-9), address: { province: 'กทม' } });
check('members: มีจังหวัดแต่ไม่มีบ้านเลขที่ 400', r.status === 400, r.data);

const tab100 = [{ productUnitId: unit('TAB').id, qty: 100 }]; // 200 บาท
r = await sales('ked', 'POST', '/sales/quote', { terminalId, customerId: M.id, lines: tab100 });
check('members: quote แสดงแต้มที่จะได้ (200/25 = 8)', ok(r) && r.data.loyalty?.eligible && r.data.loyalty.earn === 8 && r.data.loyalty.balance === 0, r.data.loyalty);
r = await sales('ked', 'POST', '/sales/checkout', { terminalId, customerId: M.id, customerCode: M.code, customerName: M.displayName, lines: tab100, payments: [{ method: 'PROMPTPAY', amount: 200 }] });
check('members: ขาย → ได้ 8 แต้ม', ok(r) && Number(r.data.pointsEarned) === 8, r.data);
r = await sales('ked', 'GET', `/members/${M.id}/points`);
check('members: ยอดแต้ม 8', ok(r) && r.data.balance === 8 && r.data.ledger[0].kind === 'earn', r.data);

r = await sales('ked', 'POST', `/members/${M.id}/points/adjust`, { points: 200, reason: 'ทดสอบ' });
check('members: พนักงานปรับแต้มเองไม่ได้ (403)', r.status === 403, r.data);
r = await sales('jack', 'POST', `/members/${M.id}/points/adjust`, { points: 200, reason: 'E2E เติมแต้ม' });
check('members: ผู้จัดการเติมแต้ม → 208', ok(r) && r.data.balance === 208, r.data);
r = await sales('jack', 'POST', `/members/${M.id}/points/adjust`, { points: -999, reason: 'เกิน' });
check('members: ตัดแต้มเกินยอดไม่ได้', r.status === 400, r.data);

// กฎ × 2 เฉพาะสินค้านี้
r = await sales('ked', 'POST', '/loyalty/rules', { name: 'x', target: 'line', op: 'mul', value: 2 });
check('loyalty: พนักงานตั้งกฎไม่ได้ (403)', r.status === 403, r.data);
r = await sales('jack', 'POST', '/loyalty/rules', { name: `E2E ×2 ${stamp}`, target: 'line', op: 'mul', value: 2, cond: { productCodes: [P.code] } });
const rule = ok(r) && r.data.rules.find((x) => x.name === `E2E ×2 ${stamp}`);
check('loyalty: เพิ่มกฎแต้ม ×2', !!rule, r.data);
r = await sales('ked', 'POST', '/sales/quote', { terminalId, customerId: M.id, lines: tab100 });
check('loyalty: กฎ ×2 → 16 แต้ม', ok(r) && r.data.loyalty.earn === 16 && r.data.loyalty.applied.length === 1, r.data.loyalty);
r = await sales('jack', 'DELETE', `/loyalty/rules/${rule?.id}`);
check('loyalty: ลบกฎ', ok(r) && !r.data.rules.some((x) => x.id === rule?.id), r.data);

// ใช้แต้ม
r = await sales('ked', 'POST', '/sales/quote', { terminalId, customerId: M.id, lines: tab100, redeemPoints: 50 });
check('redeem: ต่ำกว่าขั้นต่ำ 100 → error ใน quote', ok(r) && /ขั้นต่ำ/.test(r.data.loyalty.redeem.error || ''), r.data.loyalty);
r = await sales('ked', 'POST', '/sales/checkout', { terminalId, customerId: M.id, lines: tab100, redeemPoints: 50, payments: [{ method: 'PROMPTPAY', amount: 200 }] });
check('redeem: checkout ต่ำกว่าขั้นต่ำไม่ได้', r.status === 400, r.data);
r = await sales('ked', 'POST', '/sales/checkout', { terminalId, customerId: M.id, lines: tab100, redeemPoints: 100, payments: [{ method: 'PROMPTPAY', amount: 175 }] });
check('redeem: ใช้ 100 แต้ม ลด 25 → จ่าย 175, ได้ 7 แต้ม', ok(r) && Number(r.data.total) === 175 && Number(r.data.pointsDiscount) === 25 && Number(r.data.pointsRedeemed) === 100 && Number(r.data.pointsEarned) === 7 && Number(r.data.billDiscount) === 0, r.data);
const S3 = r.data;
r = await sales('ked', 'GET', `/members/${M.id}/points`);
check('redeem: ยอด 208 − 100 + 7 = 115', r.data.balance === 115, r.data);
r = await sales('jack', 'POST', `/sales/${S3.id}/void`, { reason: 'E2E คืนแต้ม' });
check('void: ยกเลิกบิลที่ใช้แต้ม', ok(r), r.data);
r = await sales('ked', 'GET', `/members/${M.id}/points`);
check('void: คืนแต้มที่ใช้ + ถอนแต้มที่ได้ → 208', r.data.balance === 208 && r.data.ledger.some((x) => x.kind === 'restore_redeem') && r.data.ledger.some((x) => x.kind === 'reverse_earn'), r.data);

// แพ้ยา
r = await sales('ked', 'GET', `/members/${M.id}/health`);
check('health: พนักงานขายดูไม่ได้ (403)', r.status === 403, r.data);
const HA = { allergies: [{ name: 'ยาทดสอบ', reaction: 'ผื่น' }], conditions: [{ name: 'ความดัน' }] };
r = await sales('jack', 'PUT', `/members/${M.id}/health`, HA);
check('consent: ยังไม่ยินยอม → บันทึกข้อมูลสุขภาพไม่ได้', r.status === 400 && /ยินยอม/.test(r.data.message), r.data);
const CV = (await sales('ked', 'GET', '/health-consent')).data;
check('consent: อ่านข้อความขอความยินยอม (ทุกคน)', CV.version >= 1 && CV.text.length > 20, CV);
r = await sales('jack', 'PUT', `/members/${M.id}/health`, { ...HA, consent: { method: 'verbal', version: CV.version - 1 } });
check('consent: อ้างฉบับเก่า → 400', r.status === 400, r.data);
r = await sales('jack', 'PUT', `/members/${M.id}/health`, { ...HA, consent: { method: 'verbal', version: CV.version } });
check('health: ยินยอม (วาจา) + บันทึกแพ้ยา/โรคประจำตัว ในครั้งเดียว', ok(r) && r.data.allergies.length === 1 && r.data.consentMethod === 'verbal' && r.data.consentVersion === CV.version && r.data.consentBy === 'jack', r.data);
r = await sales('jack', 'PUT', `/members/${M.id}/health`, { allergies: [{ name: '' }] });
check('health: ชื่อว่างไม่ได้', r.status === 400, r.data);
r = await sales('ked', 'POST', '/sales/quote', { terminalId, customerId: M.id, lines: tab100 });
check('health: ขายยาที่แพ้ → เตือน (ไม่มีสิทธิ์เห็นชื่อ)', ok(r) && r.data.health.hasAllergy && r.data.lines[0].allergy?.[0] === '(ซ่อน)' && r.data.lines[0].warnings.some((w) => /แพ้ยา/.test(w)), r.data.lines?.[0]);
r = await sales('jack', 'POST', '/sales/quote', { terminalId, customerId: M.id, lines: tab100 });
check('health: เภสัช/ผู้จัดการเห็นชื่อยาที่แพ้', ok(r) && r.data.lines[0].allergy?.[0] === 'ยาทดสอบ', r.data.lines?.[0]);
r = await sales('jack', 'GET', `/audit?entity=HEALTH&take=20`);
check('health: เปิดดู/แก้/ยินยอม ลง log', ok(r) && r.data.rows.some((x) => x.entityRef === M.id && x.action === 'แก้ข้อมูลสุขภาพ') && r.data.rows.some((x) => x.entityRef === M.id && /ให้ความยินยอม/.test(x.action)), r.data.rows?.slice(0, 3));
// แก้ข้อความ = ฉบับใหม่; ความยินยอมเดิมยังอยู่ แต่บอกว่าเป็นฉบับเก่า
r = await sales('ked', 'PUT', '/health-consent', { text: CV.text + ' (E2E)' });
check('consent: พนักงานขายแก้ข้อความไม่ได้ (403)', r.status === 403, r.data);
r = await sales('jack', 'PUT', '/health-consent', { text: CV.text + ' (E2E)' });
check('consent: แก้ข้อความ → ฉบับใหม่', ok(r) && r.data.version === CV.version + 1, r.data);
r = await sales('jack', 'GET', `/members/${M.id}/health`);
check('consent: ข้อมูลบอกฉบับที่ยินยอม < ฉบับปัจจุบัน', ok(r) && r.data.consentVersion === CV.version && r.data.consentCurrentVersion === CV.version + 1, r.data);
await sales('jack', 'PUT', '/health-consent', { text: CV.text }); // ข้อความเดิม (เป็นฉบับ +2)
r = await sales('jack', 'POST', `/members/${M.id}/health/withdraw`, { reason: 'E2E ลูกค้าขอลบ' });
check('consent: ถอนความยินยอม → ลบข้อมูลสุขภาพทันที', ok(r) && r.data.allergies.length === 0 && r.data.conditions.length === 0 && !r.data.consentAt && r.data.withdrawnBy === 'jack', r.data);
r = await sales('jack', 'POST', '/sales/quote', { terminalId, customerId: M.id, lines: tab100 });
check('consent: ถอนแล้วไม่เตือนแพ้ยาอีก', ok(r) && !r.data.health?.hasAllergy, r.data.health);
r = await sales('jack', 'POST', `/members/${M.id}/health/consent`, { method: 'signed', version: CV.version + 2 });
check('consent: ให้ความยินยอมใหม่ (ลงนาม) แยกจากการบันทึกข้อมูล', ok(r) && r.data.consentMethod === 'signed' && !r.data.withdrawnAt, r.data);

r = await sales('ked', 'POST', `/shifts/${shift2}/close`, { counted: { CASH: 0 } });
check('members: ปิดกะ', ok(r), r.data);

// ---------- ร้านยา: ยาควบคุม / ฉลาก / ชุดยา / แบบฉลาก ----------
r = await master('jack', 'PUT', `/products/${P.id}/drug`, { legalClass: 'SPECIAL_CONTROLLED', usage: 'ครั้งละ 1 เม็ด หลังอาหาร', caution: 'อาจทำให้ง่วงซึม', ingredients: [{ genericName: `E2E-Testamine-${stamp}`, strength: 10, strengthUnit: 'mg' }] });
check('pharm: ตั้งข้อมูลยา (ควบคุมพิเศษ + วิธีใช้)', ok(r), r.data);
r = await sales('ked', 'POST', '/shifts/open', { terminalId, openingCash: 0 });
const shift3 = r.data.id;
const ctlLines = [{ productUnitId: unit('TAB').id, qty: 10, labelUsage: 'ครั้งละ 2 เม็ด ก่อนนอน' }];
r = await sales('ked', 'POST', '/sales/quote', { terminalId, lines: ctlLines });
check('pharm: quote บอกยาควบคุม + บังคับเภสัชกร + วิธีใช้ที่แก้', ok(r) && r.data.lines[0].legalClass === 'SPECIAL_CONTROLLED' && r.data.control?.fields.pharmacist === 'required' && r.data.lines[0].labelUsage === 'ครั้งละ 2 เม็ด ก่อนนอน' && r.data.lines[0].drug?.caution === 'อาจทำให้ง่วงซึม', r.data.lines?.[0]);
r = await sales('ked', 'POST', '/sales/quote', { terminalId, lines: [{ productUnitId: unit('TAB').id, qty: 1 }] });
check('pharm: วิธีใช้ค่าเริ่มจากข้อมูลยา', r.data.lines[0].labelUsage === 'ครั้งละ 1 เม็ด หลังอาหาร', r.data.lines?.[0]);
r = await sales('ked', 'POST', '/sales/checkout', { terminalId, lines: ctlLines, payments: [{ method: 'PROMPTPAY', amount: 20 }] });
check('pharm: ไม่กรอกเภสัชกรผู้จ่าย → ขายไม่ได้', r.status === 400 && /เภสัชกร/.test(r.data.message), r.data);
r = await sales('ked', 'POST', '/sales/checkout', { terminalId, lines: ctlLines, control: { pharmacist: 'ภก.ทดสอบ', buyerIdNo: '1234567890123' }, payments: [{ method: 'PROMPTPAY', amount: 20 }] });
check('pharm: เลขบัตรผิด → ขายไม่ได้', r.status === 400, r.data);
r = await sales('ked', 'POST', '/sales/checkout', { terminalId, lines: ctlLines, control: { pharmacist: 'ภก.ทดสอบ', buyerName: `E2E ผู้ซื้อ ${stamp}`, buyerIdNo: '1-1111-11111-11-9', reason: 'ไอ' }, payments: [{ method: 'PROMPTPAY', amount: 20 }] });
check('pharm: กรอกครบ → ขายได้', ok(r), r.data);
const S4 = r.data;
r = await sales('ked', 'GET', '/controlled-sales');
check('pharm: พนักงานขายดูรายการ ขย. ไม่ได้ (403)', r.status === 403, r.data);
r = await sales('jack', 'GET', `/controlled-sales?q=${encodeURIComponent(S4.docNo)}`);
const cr = ok(r) && r.data.find((x) => x.docNo === S4.docNo);
check('pharm: รายการ ขย. มีบิลนี้ + ผู้ซื้อ/เภสัชกร/เลขบัตร', cr && cr.pharmacist === 'ภก.ทดสอบ' && cr.buyerIdNo === '1111111111119' && cr.qty === 10 && cr.sale.status === 'paid', r.data);
r = await sales('ked', 'GET', `/sales/${S4.id}/labels`);
check('pharm: ข้อมูลฉลากของบิล (วิธีใช้ที่แก้ตอนขาย + ความแรง)', ok(r) && r.data.items.length === 1 && r.data.items[0].usage === 'ครั้งละ 2 เม็ด ก่อนนอน' && /10 mg/.test(r.data.items[0].strength) && r.data.docNo === S4.docNo, r.data);

// กฎยาควบคุมตั้งได้
const rules0 = (await sales('jack', 'GET', '/control-rules')).data.rules;
r = await sales('ked', 'PUT', '/control-rules', { rules: rules0 });
check('pharm: พนักงานขายตั้งกฎยาควบคุมไม่ได้ (403)', r.status === 403, r.data);
r = await sales('jack', 'PUT', '/control-rules', { rules: { ...rules0, SPECIAL_CONTROLLED: { pharmacist: 'ask' } } });
check('pharm: ตั้งกฎ → ควบคุมพิเศษไม่บังคับ', ok(r) && r.data.rules.SPECIAL_CONTROLLED.pharmacist === 'ask', r.data);
r = await sales('ked', 'POST', '/sales/quote', { terminalId, lines: ctlLines });
check('pharm: quote ตามกฎใหม่', r.data.control?.fields.pharmacist === 'ask', r.data.control);
r = await sales('jack', 'PUT', '/control-rules', { rules: rules0 });
check('pharm: คืนกฎเดิม', ok(r) && r.data.rules.SPECIAL_CONTROLLED.pharmacist === 'required', r.data);

// ชุดยา
r = await sales('ked', 'POST', '/drug-sets', { name: 'x', items: [{ productUnitId: unit('TAB').id, qty: 1 }] });
check('drugset: พนักงานขายสร้างชุดยาไม่ได้ (403)', r.status === 403, r.data);
r = await sales('jack', 'POST', '/drug-sets', { name: `E2E ชุดไข้ ${stamp}`, groupName: `E2E-กลุ่ม-${stamp}`, items: [{ productUnitId: unit('TAB').id, qty: 10, labelUsage: 'ทุก 6 ชม.' }, { productUnitId: unit('STRIP').id, qty: 1 }] });
check('drugset: สร้างชุดยา 2 รายการ (ชื่อ/หน่วยจาก master-data)', ok(r) && r.data.items.length === 2 && r.data.items[1].unitName && r.data.items[0].productCode === P.code, r.data);
const DS = r.data;
r = await sales('ked', 'GET', `/drug-sets?q=${encodeURIComponent(`E2E-กลุ่ม-${stamp}`)}`);
check('drugset: ค้นด้วยกลุ่มอาการ', ok(r) && r.data.some((x) => x.id === DS.id), r.data);
r = await sales('ked', 'GET', `/drug-sets?productId=${P.id}`);
check('drugset: ค้นด้วยยาในชุด', ok(r) && r.data.some((x) => x.id === DS.id), r.data);
r = await sales('jack', 'PUT', `/drug-sets/${DS.id}`, { active: false });
r = await sales('ked', 'GET', `/drug-sets?productId=${P.id}`);
check('drugset: ปิดชุด → ไม่แสดงที่หน้าขาย', ok(r) && !r.data.some((x) => x.id === DS.id), r.data);

// แบบฉลาก
const tpl0 = (await sales('jack', 'GET', '/label-templates')).data;
const def0 = tpl0.find((t) => t.isDefault);
check('label: มีแบบฉลากเริ่มต้น', !!def0, tpl0);
r = await sales('jack', 'POST', '/label-templates', { name: 'x', widthMm: 5, heightMm: 5, fields: [{ key: 'name' }] });
check('label: ขนาดผิด → 400', r.status === 400, r.data);
r = await sales('jack', 'POST', '/label-templates', { name: `E2E ฉลาก ${stamp}`, widthMm: 50, heightMm: 30, fields: [{ key: 'name', size: 10, bold: true }, { key: 'usage', size: 10 }], isDefault: true });
check('label: เพิ่มแบบฉลากเป็นค่าเริ่ม', ok(r) && r.data.isDefault, r.data);
const T2 = r.data;
r = await sales('jack', 'GET', '/label-templates');
check('label: ค่าเริ่มมีแบบเดียว', r.data.filter((t) => t.isDefault).length === 1 && r.data[0].id === T2.id, r.data.map((t) => [t.name, t.isDefault]));
await sales('jack', 'PATCH', `/label-templates/${def0.id}`, { isDefault: true });
r = await sales('jack', 'PATCH', `/label-templates/${T2.id}`, { active: false });
check('label: คืนค่าเริ่มเดิม + ปิดแบบทดสอบ', ok(r) && (await sales('jack', 'GET', '/label-templates')).data[0].id === def0.id, r.data);

r = await master('jack', 'PUT', `/products/${P.id}/drug`, { legalClass: null, ingredients: [] });
r = await sales('ked', 'POST', `/shifts/${shift3}/close`, { counted: { CASH: 0 } });
check('pharm: ปิดกะ', ok(r), r.data);

// ---------- รายงาน ----------
r = await sales('ked', 'GET', '/reports/sales');
check('report: พนักงานขายดูรายงานไม่ได้ (403)', r.status === 403, r.data);
r = await sales('jack', 'GET', '/reports/sales?groupBy=xx');
check('report: groupBy ผิด → 400', r.status === 400, r.data);
r = await sales('jack', 'GET', `/reports/sales?groupBy=shift&shiftId=${shift3}`);
check('report: ตามกะ = 1 บิล 20 บาท', ok(r) && r.data.rows.length === 1 && r.data.rows[0].bills === 1 && r.data.rows[0].total === 20 && r.data.totals.total === 20, r.data);
r = await sales('jack', 'GET', `/reports/sales?groupBy=method&shiftId=${shift3}`);
check('report: ตามช่องทาง = PROMPTPAY 20', ok(r) && r.data.rows.length === 1 && r.data.rows[0].key === 'PROMPTPAY' && r.data.rows[0].total === 20 && r.data.totals.bills === 1, r.data);
r = await sales('jack', 'GET', `/reports/sales?groupBy=product&shiftId=${shift3}`);
check('report: ตามสินค้า = ยา 10 หน่วยฐาน + ทุน/กำไร', ok(r) && r.data.rows[0]?.key === P.id && r.data.rows[0].qtyBase === 10 && r.data.rows[0].total === 20 && typeof r.data.rows[0].profit === 'number', r.data);
r = await sales('jack', 'GET', `/reports/sales?groupBy=seller&terminalId=${terminalId}`);
const rk = ok(r) && r.data.rows.find((x) => x.key === 'ked');
check('report: ตามพนักงาน (วันนี้ เครื่องทดสอบ) มี ked + บิลที่ยกเลิกแยก', rk && rk.bills >= 2 && rk.voided >= 1 && rk.net === Math.round((rk.total - rk.vat) * 100) / 100, r.data);
r = await sales('jack', 'GET', `/reports/sales?groupBy=hour&terminalId=${terminalId}`);
check('report: ตามชั่วโมง ยอดรวมตรงกับตามพนักงาน', ok(r) && r.data.totals.total === (await sales('jack', 'GET', `/reports/sales?groupBy=seller&terminalId=${terminalId}`)).data.totals.total, r.data.totals);
r = await sales('jack', 'GET', `/reports/sales?groupBy=brand&shiftId=${shift3}`);
check('report: ตามยี่ห้อ ยอด/บิลตรงกับตามสินค้า', ok(r) && r.data.rows.length === 1 && r.data.rows[0].total === 20 && r.data.rows[0].bills === 1 && r.data.rows[0].products === 1, r.data);
r = await sales('jack', 'GET', `/reports/sales?groupBy=category&categoryType=THERAPEUTIC&shiftId=${shift3}`);
check('report: ตามหมวด รวมทุกสินค้าไม่นับซ้ำ', ok(r) && r.data.rows.reduce((t, x) => t + x.total, 0) === 20 && r.data.totals.bills === 1, r.data);
r = await sales('jack', 'GET', `/reports/sales?groupBy=day&terminalId=${terminalId}&compare=prev`);
check('report: เทียบช่วงก่อนหน้า (เมื่อวาน)', ok(r) && r.data.previous && r.data.previous.to < r.data.from && typeof r.data.previous.totals === 'object', r.data.previous);

// ---------- ปัดเศษเงินสด / ใบกำกับภาษีเต็มรูป ----------
r = await sales('ked', 'POST', '/shifts/open', { terminalId, openingCash: 0 });
const shift4 = r.data.id;
check('ti: เปิดกะ', ok(r), r.data);
r = await sales('jack', 'PUT', '/settings', { scopeType: 'terminal', scopeId: terminalId, key: 'cash_rounding', value: 'down_0.25' });
check('round: ตั้งปัดลง 25 สตางค์ (เครื่องนี้)', ok(r), r.data);
const rLines = [{ productUnitId: unit('TAB').id, qty: 1, unitPrice: 10.37 }];
r = await sales('ked', 'POST', '/sales/quote', { terminalId, lines: rLines });
check('round: quote ยอด 10.37 → เงินสดรับ 10.25', ok(r) && r.data.totals.total === 10.37 && r.data.cashPayable === 10.25, { total: r.data.totals?.total, cashPayable: r.data.cashPayable });
r = await sales('ked', 'POST', '/sales/checkout', { terminalId, lines: rLines, payments: [{ method: 'CASH', amount: 20 }] });
check('round: จ่ายเงินสดล้วน → ทอน 9.75, ปัด −0.12, ยอดบิลเท่าเดิม', ok(r) && Number(r.data.total) === 10.37 && Number(r.data.rounding) === -0.12 && Number(r.data.change) === 9.75 && Number(r.data.payments[0].amount) === 10.25, r.data);
const S5 = r.data;
r = await sales('ked', 'POST', '/sales/checkout', { terminalId, lines: rLines, payments: [{ method: 'PROMPTPAY', amount: 10.37 }] });
check('round: จ่ายช่องทางอื่น → ไม่ปัด', ok(r) && Number(r.data.rounding) === 0 && Number(r.data.payments[0].amount) === 10.37, r.data);
const S6 = r.data;
r = await sales('jack', 'PUT', '/settings', { scopeType: 'terminal', scopeId: terminalId, key: 'cash_rounding', value: null });
check('round: คืนค่าตั้ง', ok(r), r.data);
r = await sales('jack', 'PUT', '/settings', { scopeType: 'terminal', scopeId: terminalId, key: 'promptpay_id', value: '0212345678' });
check('promptpay: เบอร์บ้าน → 400', r.status === 400 && /พร้อมเพย์/.test(r.data.message), r.data);
r = await sales('jack', 'PUT', '/settings', { scopeType: 'terminal', scopeId: terminalId, key: 'promptpay_id', value: '081-234-5678' });
r = await sales('ked', 'GET', `/setup?terminalId=${terminalId}`);
check('promptpay: เก็บเป็นตัวเลขล้วน', r.data.effective?.promptpay_id === '0812345678', r.data.effective);
await sales('jack', 'PUT', '/settings', { scopeType: 'terminal', scopeId: terminalId, key: 'promptpay_id', value: null });
r = await sales('jack', 'GET', `/reports/sales?groupBy=shift&shiftId=${shift4}`);
check('round: รายงานรวมยอดปัดเศษ −0.12', ok(r) && r.data.totals.rounding === -0.12, r.data.totals);

const br0 = (await sales('jack', 'GET', '/setup')).data.branches.find((b) => b.id === branch.id);
const buyer = { buyerName: `E2E บริษัท ผู้ซื้อ ${stamp} จำกัด`, buyerTaxId: '1111111111119', buyerBranchNo: '0', buyerAddress: '99 ถนนทดสอบ เขตทดสอบ กรุงเทพฯ 10100' };
if (!br0.taxId || !br0.legalName) {
  r = await sales('jack', 'POST', `/sales/${S5.id}/tax-invoice`, buyer);
  check('ti: สาขายังไม่ตั้งเลขผู้เสียภาษี → ออกไม่ได้', r.status === 400 && /ผู้เสียภาษี/.test(r.data.message), r.data);
  r = await sales('jack', 'PATCH', `/branches/${branch.id}`, { legalName: br0.legalName || 'E2E ร้านยาทดสอบ จำกัด', taxId: br0.taxId || '0105556000005' });
  check('ti: ตั้งหัวใบกำกับของสาขา', ok(r), r.data);
}
r = await sales('ked', 'POST', `/sales/${S5.id}/tax-invoice`, { ...buyer, buyerAddress: '' });
check('ti: ไม่มีที่อยู่ผู้ซื้อ → 400', r.status === 400 && /ที่อยู่/.test(r.data.message), r.data);
r = await sales('ked', 'POST', `/sales/${S5.id}/tax-invoice`, { ...buyer, buyerTaxId: '1111111111110' });
check('ti: เลขผู้เสียภาษีผิด → 400', r.status === 400, r.data);
r = await sales('ked', 'POST', `/sales/${S5.id}/tax-invoice`, buyer);
check('ti: ออกใบกำกับเต็มรูป (เลข INV, สาขา 00000, ยอดจากบิล)', ok(r) && /^INV\d{4}-\d{5}$/.test(r.data.docNo) && r.data.buyerBranchNo === '00000' && Number(r.data.sale.total) === 10.37 && r.data.branch.taxId, r.data);
const TI1 = r.data;
r = await sales('ked', 'POST', `/sales/${S5.id}/tax-invoice`, buyer);
check('ti: ออกซ้ำบิลเดิมไม่ได้', r.status === 400 && /ไปแล้ว/.test(r.data.message), r.data);
r = await sales('ked', 'GET', `/sales/${S5.id}`);
check('ti: บิลแสดงใบกำกับเต็มรูป', ok(r) && r.data.taxInvoices?.[0]?.docNo === TI1.docNo, r.data.taxInvoices);
r = await sales('ked', 'POST', `/tax-invoices/${TI1.id}/void`, { reason: 'ชื่อผิด' });
check('ti: พนักงานขายยกเลิกใบกำกับไม่ได้ (403)', r.status === 403, r.data);
r = await sales('jack', 'POST', `/tax-invoices/${TI1.id}/void`, { reason: 'ชื่อผิด' });
check('ti: ผู้จัดการยกเลิกใบกำกับ', ok(r) && r.data.status === 'voided', r.data);
r = await sales('ked', 'POST', `/sales/${S5.id}/tax-invoice`, { ...buyer, buyerName: buyer.buyerName + ' (แก้)' });
check('ti: ออกใหม่ได้เลขใหม่', ok(r) && r.data.docNo !== TI1.docNo, r.data);
const TI2 = r.data;
r = await sales('ked', 'GET', `/tax-invoices?q=${encodeURIComponent(TI2.docNo)}`);
check('ti: ค้นรายการใบกำกับ', ok(r) && r.data.length === 1 && r.data[0].sale.docNo === S5.docNo, r.data);
// รวมหลายบิลในใบเดียว
r = await sales('ked', 'POST', '/tax-invoices', { ...buyer, saleIds: [S6.id, S5.id] });
check('tim: บิลที่มีใบเต็มรูปอยู่แล้วรวมไม่ได้', r.status === 400 && r.data.message.includes(S5.docNo), r.data);
r = await sales('ked', 'GET', `/sales?noTaxInvoice=1&q=${encodeURIComponent(S6.docNo)}`);
check('tim: ค้นบิลที่ยังไม่มีใบเต็มรูป (S6 มี, S5 ไม่มี)', ok(r) && r.data.rows.length === 1 && (await sales('ked', 'GET', `/sales?noTaxInvoice=1&q=${encodeURIComponent(S5.docNo)}`)).data.rows.length === 0, r.data);
await sales('jack', 'POST', `/tax-invoices/${TI2.id}/void`, { reason: 'E2E รวมใบ' });
r = await sales('ked', 'POST', '/tax-invoices', { ...buyer, saleIds: [S6.id, S5.id] });
check('tim: ออกใบเดียวรวม 2 บิล (เรียงตามเวลาชำระ, ยอดรวม 20.74)', ok(r) && r.data.bills.length === 2 && r.data.bills[0].docNo === S5.docNo && r.data.totals.total === 20.74 && r.data.totals.vatAmount === Math.round((Number(S5.vatAmount) + Number(S6.vatAmount)) * 100) / 100 && r.data.sale.docNo === S5.docNo, r.data);
const TIM = r.data;
r = await sales('ked', 'GET', `/sales/${S6.id}`);
check('tim: บิลที่ 2 แสดงใบรวม (2 บิล)', ok(r) && r.data.taxInvoices.some((t) => t.docNo === TIM.docNo && t.billCount === 2), r.data.taxInvoices);
r = await sales('ked', 'GET', `/tax-invoices?q=${encodeURIComponent(S6.docNo)}`);
check('tim: ค้นใบด้วยเลขบิลที่ 2', ok(r) && r.data.some((t) => t.docNo === TIM.docNo && t.bills.length === 2 && t.total === 20.74), r.data);
r = await sales('ked', 'POST', `/sales/${S6.id}/tax-invoice`, buyer);
check('tim: บิลในใบรวมออกใบแยกซ้ำไม่ได้', r.status === 400 && /ไปแล้ว/.test(r.data.message), r.data);
r = await sales('jack', 'POST', `/sales/${S5.id}/void`, { reason: 'E2E ยกเลิกบิลที่มีใบเต็มรูป' });
r = await sales('jack', 'GET', `/tax-invoices/${TIM.id}`);
check('ti: ยกเลิกบิล → ใบกำกับเต็มรูป (ใบรวม) ยกเลิกตาม', ok(r) && r.data.status === 'voided' && /ยกเลิกบิล/.test(r.data.voidReason), r.data);
r = await sales('ked', 'POST', `/sales/${S6.id}/tax-invoice`, buyer);
check('tim: ออกใหม่ให้บิลที่เหลือได้', ok(r) && r.data.bills.length === 1 && r.data.bills[0].docNo === S6.docNo, r.data);
r = await sales('jack', 'POST', `/sales/${S6.id}/void`, { reason: 'E2E' });
r = await sales('ked', 'POST', `/shifts/${shift4}/close`, { counted: { CASH: 0 } });
check('ti: ปิดกะ (เงินสดที่ควรมี = 0 หลังยกเลิก)', ok(r) && Number(r.data.expected.CASH) === 0, r.data);
if (!br0.taxId || !br0.legalName) await sales('jack', 'PATCH', `/branches/${branch.id}`, { legalName: br0.legalName, taxId: br0.taxId });

// ---------- รับคืนสินค้าบางรายการ (ใบลดหนี้ CN + คืนเงิน + คืนสต๊อก + ถอนแต้ม) ----------
r = await sales('ked', 'POST', '/shifts/open', { terminalId, openingCash: 0 });
check('return: เปิดกะ', ok(r), r.data);
const shift5 = r.data.id;
const pts0 = (await sales('ked', 'GET', `/members/${M.id}/points`)).data.balance;
// 2 บรรทัด บรรทัดละ 50 เม็ด (100 บาท) ลดท้ายบิล 20 → 180 ได้ 7 แต้ม
r = await sales('ked', 'POST', '/sales/checkout', { terminalId, customerId: M.id, customerCode: M.code, customerName: M.displayName, billDiscount: 20, lines: [{ productUnitId: unit('TAB').id, qty: 50 }, { productUnitId: unit('TAB').id, qty: 50 }], payments: [{ method: 'CASH', amount: 180 }] });
check('return: ขาย 180 บาท ได้ 7 แต้ม', ok(r) && Number(r.data.total) === 180 && Number(r.data.pointsEarned) === 7, r.data);
const S7 = r.data;
// บิลนี้ออกใบกำกับเต็มรูปก่อนรับคืน → ใบคืนพิมพ์เป็นใบลดหนี้เต็มรูปได้
const br7 = (await sales('jack', 'GET', '/setup')).data.branches.find((b) => b.id === branch.id);
if (!br7.taxId || !br7.legalName) await sales('jack', 'PATCH', `/branches/${branch.id}`, { legalName: 'E2E ร้านยาทดสอบ จำกัด', taxId: '0105556000005' });
r = await sales('ked', 'POST', `/sales/${S7.id}/tax-invoice`, buyer);
check('cnf: ออกใบกำกับเต็มรูปให้บิลก่อนรับคืน', ok(r), r.data);
const TI7 = r.data;
const L1 = S7.lines?.[0]?.id, L2 = S7.lines?.[1]?.id;
r = await sales('ked', 'POST', `/sales/${S7.id}/returns/preview`, { lines: [{ saleLineId: L1, qty: 10 }] });
check('return: พนักงานขายรับคืนเองไม่ได้ (403)', r.status === 403, r.data);
r = await sales('jack', 'POST', `/sales/${S7.id}/returns/preview`, { lines: [{ saleLineId: L1, qty: 10 }] });
check('return: preview 10 เม็ด = 20 − ส่วนลด 2 = 18, ถอน 0.7 แต้ม', ok(r) && r.data.itemsTotal === 20 && r.data.discount === 2 && r.data.total === 18 && r.data.pointsReversed === 0.7 && r.data.full === false, r.data);
r = await sales('jack', 'POST', `/sales/${S7.id}/returns`, { terminalId, reason: 'E2E', lines: [{ saleLineId: L1, qty: 10 }], refunds: [{ method: 'CASH', amount: 20 }] });
check('return: ยอดคืนเงินไม่ตรง → 400', r.status === 400 && /ต้องเท่ากับ/.test(r.data.message), r.data);
r = await sales('jack', 'POST', `/sales/${S7.id}/returns`, { terminalId, reason: 'E2E', lines: [{ saleLineId: L1, qty: 51 }], refunds: [{ method: 'CASH', amount: 1 }] });
check('return: คืนเกินจำนวนที่ขาย → 400', r.status === 400 && /ไม่เกิน 50/.test(r.data.message), r.data);
r = await sales('jack', 'POST', `/sales/${S7.id}/returns`, { terminalId, reason: 'E2E ลูกค้าซื้อเกิน', lines: [{ saleLineId: L1, qty: 10 }], refunds: [{ method: 'CASH', amount: 18 }] });
check('return: ออกใบคืน CN + คืนเงินสด 18', ok(r) && /^CN\d{4}-\d{4}$/.test(r.data.docNo) && Number(r.data.total) === 18 && r.data.refunds[0].methodCode === 'CASH' && r.data.lines[0].restock === true, r.data);
const R1 = r.data;
r = await sales('ked', 'GET', `/sale-returns/${R1.id}`);
const ex = (x) => Math.round((Number(x.total) - Number(x.vatAmount)) * 100) / 100;
check('cnf: ใบคืนอ้างใบกำกับเต็มรูป (มูลค่าเดิม/ผลต่าง/มูลค่าที่ถูกต้อง)', ok(r) && r.data.fullInvoice?.docNo === TI7.docNo && r.data.fullInvoice.buyerName === buyer.buyerName && r.data.fullInvoice.originalValue === ex(S7) && r.data.fullInvoice.diffValue === ex(R1) && r.data.fullInvoice.correctValue === Math.round((ex(S7) - ex(R1)) * 100) / 100 && r.data.fullInvoice.priorNotes.length === 0, r.data.fullInvoice);
r = await sales('jack', 'POST', `/sales/${S7.id}/void`, { reason: 'E2E' });
check('return: บิลที่มีใบคืนแล้วยกเลิกทั้งบิลไม่ได้', r.status === 400 && /รับคืน/.test(r.data.message), r.data);
r = await sales('jack', 'POST', `/sales/${S7.id}/returns`, { terminalId, reason: 'E2E ของเสีย', lines: [{ saleLineId: L1, qty: 40, restock: false }, { saleLineId: L2, qty: 50 }], refunds: [{ method: 'CASH', amount: 100 }, { method: 'PROMPTPAY', amount: 62 }] });
check('return: คืนที่เหลือทั้งหมด → ยอดรวมทุกใบ = ยอดบิล (18 + 162)', ok(r) && Number(r.data.total) === 162 && Number(r.data.pointsReversed) === 6.3, r.data);
{
  const rows = (await sales('jack', 'GET', `/sale-returns?saleId=${S7.id}`)).data.rows;
  const R2b = rows.find((x) => x.docNo !== R1.docNo);
  const f = (await sales('ked', 'GET', `/sale-returns/${R2b.id}`)).data.fullInvoice;
  check('cnf: ใบคืนที่ 2 นับลดหนี้ก่อนหน้า → มูลค่าที่ถูกต้อง = 0', f?.priorNotes?.[0] === R1.docNo && f.priorValue === ex(R1) && Math.abs(f.correctValue) < 0.02, f);
}
r = await sales('jack', 'POST', `/sales/${S7.id}/returns/preview`, { lines: [{ saleLineId: L2, qty: 1 }] });
check('return: คืนครบแล้ว คืนซ้ำไม่ได้', r.status === 400 && /คืนครบแล้ว/.test(r.data.message), r.data);
r = await sales('ked', 'GET', `/sales/${S7.id}`);
check('return: บิลแสดงใบคืน 2 ใบ (สถานะบิลยังชำระแล้ว)', ok(r) && r.data.status === 'paid' && r.data.returns.length === 2, r.data);
r = await sales('ked', 'GET', `/members/${M.id}/points`);
check('return: ถอนแต้มที่ได้ครบ 7 → ยอดแต้มเท่าเดิม', ok(r) && Math.abs(r.data.balance - pts0) < 0.001 && r.data.ledger.filter((x) => x.kind === 'reverse_earn' && x.docNo === R1.docNo).length === 1, { pts0, bal: r.data.balance });
r = await sales('ked', 'GET', `/shifts/current?terminalId=${terminalId}`);
check('return: กะหักเงินคืน (เงินสดที่ควรมี 180 − 18 − 100 = 62, PromptPay −62)', ok(r) && r.data.cash.expected === 62 && r.data.cash.refund === 118 && r.data.byMethod.PROMPTPAY?.amount === -62 && r.data.returns.count === 2 && r.data.returns.total === 180, r.data);
r = await sales('jack', 'GET', `/reports/sales?groupBy=day&shiftId=${shift5}`);
check('return: รายงานแยกยอดคืน + ยอดหลังหักคืน = 0', ok(r) && r.data.totals.returns.count === 2 && r.data.totals.returns.total === 180 && r.data.totals.totalAfterReturns === 0, r.data.totals);
const rmv = await waitOutbox(async () => {
  const m = await call(INV, 'jack', 'GET', `/stock/${proId}/movements`);
  const xs = (m.data || []).filter((x) => x.refType === 'POS_RETURN');
  return xs.length >= 2 && xs.some((x) => x.refNo !== R1.docNo) ? xs : null;
}, 'คืนสต๊อกใบคืน');
if (rmv) {
  const q = (st) => rmv.filter((x) => x.status === st).reduce((s, x) => s + Number(x.qtyBase), 0);
  check('return: inventory คืนสต๊อกขายได้ 60 เม็ด + พักตรวจ 40 เม็ด (ของเสีย)', q('sellable') === 60 && q('hold') === 40 && rmv.every((x) => x.type === 'customer_return'), rmv);
}
// ---------- ยกเลิกใบรับคืน ----------
const R2id = (await sales('jack', 'GET', `/sale-returns?saleId=${S7.id}`)).data.rows.find((x) => x.docNo !== R1.docNo).id;
r = await sales('jack', 'POST', `/sale-returns/${R1.id}/void`, { reason: 'E2E' });
check('rvoid: ยกเลิกใบที่ไม่ใช่ใบล่าสุดไม่ได้', r.status === 400 && /ล่าสุด/.test(r.data.message), r.data);
r = await sales('ked', 'POST', `/sale-returns/${R2id}/void`, { reason: 'E2E' });
check('rvoid: พนักงานขายยกเลิกใบคืนไม่ได้ (403)', r.status === 403, r.data);
r = await sales('jack', 'POST', `/sale-returns/${R2id}/void`, { reason: 'E2E คืนผิด' });
check('rvoid: ยกเลิกใบคืนล่าสุด', ok(r) && r.data.voided?.voidedBy === 'jack', r.data);
r = await sales('jack', 'POST', `/sale-returns/${R2id}/void`, { reason: 'E2E' });
check('rvoid: ยกเลิกซ้ำไม่ได้', r.status === 400, r.data);
r = await sales('ked', 'GET', `/shifts/current?terminalId=${terminalId}`);
check('rvoid: กะไม่หักเงินคืนใบที่ยกเลิก (เงินสด 180 − 18 = 162, PromptPay ไม่มีคืน)', ok(r) && r.data.cash.expected === 162 && r.data.cash.refund === 18 && !(r.data.byMethod.PROMPTPAY?.refund > 0) && r.data.returns.count === 1, r.data);
r = await sales('ked', 'GET', `/members/${M.id}/points`);
check('rvoid: แต้มที่ถอนไป 6.3 ได้กลับ', ok(r) && Math.abs(r.data.balance - (pts0 + 6.3)) < 0.001 && r.data.ledger.some((x) => x.kind === 'void_reverse' && Number(x.points) === 6.3), { pts0, bal: r.data.balance });
r = await sales('jack', 'POST', `/sales/${S7.id}/returns/preview`, { lines: [{ saleLineId: L2, qty: 1 }] });
check('rvoid: รายการกลับมาคืนได้อีก', ok(r) && r.data.total > 0, r.data);
r = await sales('jack', 'GET', `/reports/sales?groupBy=day&shiftId=${shift5}`);
check('rvoid: รายงานไม่นับใบที่ยกเลิก', ok(r) && r.data.totals.returns.count === 1 && r.data.totals.returns.total === 18, r.data.totals);
const vmv = await waitOutbox(async () => {
  const m = await call(INV, 'jack', 'GET', `/stock/${proId}/movements`);
  const xs = (m.data || []).filter((x) => x.refType === 'POS_RETURN_VOID');
  return xs.length ? xs : null;
}, 'ตัดสต๊อกใบคืนที่ยกเลิก');
if (vmv) {
  const q = (st) => vmv.filter((x) => x.status === st).reduce((s, x) => s + Number(x.qtyBase), 0);
  check('rvoid: inventory ตัดของที่รับคืนกลับ (ขายได้ −50, พักตรวจ −40)', q('sellable') === -50 && q('hold') === -40, vmv);
}
r = await sales('jack', 'POST', `/sale-returns/${R1.id}/void`, { reason: 'E2E' });
check('rvoid: ยกเลิกใบแรกต่อได้', ok(r), r.data);
r = await sales('jack', 'POST', `/sales/${S7.id}/void`, { reason: 'E2E ยกเลิกทั้งบิลหลังยกเลิกใบคืนหมด' });
check('rvoid: ใบคืนถูกยกเลิกหมด → ยกเลิกทั้งบิลได้', ok(r) && r.data.status === 'voided', r.data);
r = await sales('ked', 'GET', `/members/${M.id}/points`);
check('rvoid: ยกเลิกบิล → แต้มกลับเท่าก่อนซื้อ', ok(r) && Math.abs(r.data.balance - pts0) < 0.001, { pts0, bal: r.data.balance });
r = await sales('ked', 'POST', `/shifts/${shift5}/close`, { counted: { CASH: 0 } });
check('return: ปิดกะ (ทุกอย่างยกเลิก เงินสดที่ควรมี 0)', ok(r) && Number(r.data.expected.CASH) === 0, r.data);
if (!br7.taxId || !br7.legalName) await sales('jack', 'PATCH', `/branches/${branch.id}`, { legalName: br7.legalName, taxId: br7.taxId });

// ---------- ปุ่มลัด ----------
const km0 = (await sales('jae', 'GET', '/keymap')).data;
r = await sales('jae', 'PUT', '/keymap/me', { keys: { pay: ['F10'], 'line.delete': [] } });
check('keymap: user saves own', ok(r), r.data);
r = await sales('jae', 'GET', '/keymap');
check('keymap: read back own (others unaffected)', ok(r) && r.data.user.pay[0] === 'F10' && (await sales('ked', 'GET', '/keymap')).data.user === null, r.data);
r = await sales('jae', 'PUT', '/keymap/me', { keys: { pay: ['Ctrl+'] } });
check('keymap: bad chord rejected', r.status === 400, r.data);
r = await sales('jae', 'PUT', '/keymap/default', { keys: { pay: ['F11'] } });
check('keymap: cashier cannot set store default', r.status === 403, r.data);
r = await sales('jack', 'PUT', '/keymap/default', { keys: { 'bill.hold': ['F9'] } });
check('keymap: manager sets store default', ok(r) && (await sales('ked', 'GET', '/keymap')).data.store['bill.hold'][0] === 'F9', r.data);
await sales('jack', 'PUT', '/keymap/default', { keys: km0.store });
r = await sales('jae', 'PUT', '/keymap/me', { keys: km0.user });
check('keymap: reset to store default', ok(r), r.data);

// ---------- ของแถม (spec sales-promo 4B): ของแถมเท่านั้น / ไม่ขาย / แถมนอกโปร ----------
r = await master('jack', 'POST', '/products', { nameTh: `E2E POS ของแถม ${stamp}`, coreProId: `${proId}F`, productType: 'GENERAL', saleMode: 'freebie_only', units: [{ uom: 'TAB' }] });
check('free: สร้างสินค้าของแถมเท่านั้น', ok(r) && r.data.saleMode === 'freebie_only', r.data);
const FREE = r.data.units[0].id;
r = await master('jack', 'POST', '/products', { nameTh: `E2E POS ของรางวัล ${stamp}`, coreProId: `${proId}R`, productType: 'GENERAL', saleMode: 'not_for_sale', units: [{ uom: 'TAB' }] });
const REWARD = r.data.units[0].id;
await call(INV, null, 'POST', '/internal/events', { eventId: crypto.randomUUID(), type: 'goods.received', payload: { grnNo: `E2E-F-${stamp}`, receivedAt: new Date().toISOString(), receivedBy: 'e2e', lines: [{ proId: `${proId}F`, lotNo: 'F1', expDate: '2030-01-01', qtyBase: 10, unitCost: 3, locationCode: 'UNASSIGNED' }] } }, true);
r = await sales('ked', 'POST', '/shifts/open', { terminalId, openingCash: 0 });
check('free: เปิดกะ', ok(r), r.data);
const shiftF = r.data.id;
r = await sales('ked', 'POST', '/sales/quote', { terminalId, lines: [{ productUnitId: FREE, qty: 1 }, { productUnitId: REWARD, qty: 1, free: true }] });
check('free: ของแถมเท่านั้นขายปกติไม่ได้ / ของรางวัลไม่ขาย', ok(r) && r.data.lines[0].errors.some((e) => e.includes('ของแถม')) && r.data.lines[1].errors.some((e) => e.includes('ไม่ขาย')), r.data);
const freeBill = (reason) => ({ terminalId, lines: [{ productUnitId: unit('TAB').id, qty: 1 }, { productUnitId: FREE, qty: 2, free: true, freeReason: reason }], payments: [{ method: 'CASH', amount: 2 }] });
r = await sales('ked', 'POST', '/sales/quote', freeBill(null));
check('free: บรรทัดของแถมราคา 0 ไม่เตือนต่ำกว่าทุน ยอดบิล = ของขาย', ok(r) && r.data.lines[1].unitPrice === 0 && r.data.lines[1].lineType === 'free_gift' && !r.data.lines[1].belowCost && r.data.totals.total === 2, r.data);
r = await sales('ked', 'POST', '/sales/checkout', freeBill('ร้านประจำ'));
check('free: แคชเชียร์แถมนอกโปรไม่ได้ (ไม่มีสิทธิ์)', r.status === 400 && String(r.data.message).includes('สิทธิ์'), r.data);
r = await sales('jack', 'POST', '/sales/checkout', freeBill(''));
check('free: แถมนอกโปรต้องมีเหตุผล', r.status === 400 && String(r.data.message).includes('เหตุผล'), r.data);
r = await sales('jack', 'POST', '/sales/checkout', freeBill('ร้านประจำ'));
check('free: ผู้มีสิทธิ์แถมนอกโปรได้', ok(r) && Number(r.data.total) === 2, r.data);
const SF = r.data;
r = await sales('jack', 'GET', `/sales/${SF.id}`);
const fl = r.data.lines?.find((l) => l.lineType === 'free_gift');
check('free: บันทึกบรรทัดของแถม + เหตุผล', fl && Number(fl.lineTotal) === 0 && fl.freeReason === 'ร้านประจำ' && fl.promotionId === null, r.data);
const fstock = await waitOutbox(async () => {
  const s = await call(INV, 'jack', 'GET', `/stock/${proId}F`);
  return s.data.sellable === 8 ? 8 : null;
}, 'ตัดสต๊อกของแถม');
check('free: ของแถมตัดสต๊อก (10 → 8)', fstock === 8, fstock);
r = await sales('jack', 'GET', `/reports/sales?groupBy=day&shiftId=${shiftF}`);
check('free: รายงานแยกต้นทุนของแถม (2 × 3 = 6)', ok(r) && r.data.totals.freeCost === 6, r.data?.totals);
r = await sales('jack', 'GET', `/audit?entity=SALE&q=${SF.docNo}`);
check('free: log บันทึกของแถมนอกโปร', ok(r) && JSON.stringify(r.data).includes('ของแถมนอกโปร'), r.data);
r = await sales('ked', 'POST', `/shifts/${shiftF}/close`, { counted: { CASH: 2 } });
check('free: ปิดกะ', ok(r), r.data);

// ---------- โปรของแถมอัตโนมัติ (spec sales-promo 4B): โปรตั้ง/อนุมัติที่ purchasing ----------
const pur = (u, ...a) => call(PUR, u, ...a);
const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
// โปร A: ซื้อครบ 2 แผง (นับรวมทุกหน่วย = 20 เม็ด) แถมของแถม 1 เม็ด ซ้ำได้ เพดาน 2 ชุด/บิล — บริษัทให้ของแถม 100 ชุด เคลมคืนได้
const supRes = await pur('jack', 'GET', '/suppliers');
const SUP = (supRes.data || [])[0];
check('promo: มีผู้ขายใน purchasing (ใช้เป็นผู้ออกงบ)', !!SUP, supRes.data);
r = await pur('jack', 'POST', '/promotions', { name: `E2E POS โปรแถม ${stamp}`, scopeType: 'products', scopeIds: [proId], countBy: 'qty', minValue: 2, unitName: 'แผง', unitNum: 10, repeat: true,
  rewardType: 'free', freeItems: [{ proId: `${proId}F`, qty: 1, unitName: 'TAB', unitNum: 1 }], capType: 'bill', capValue: 2, startDate: today, endDate: today,
  funders: [{ supplierId: SUP?.id, kind: 'goods', qty: 100 }], claimable: true });
check('promo: สร้างโปรแถม', ok(r), r.data);
const PA = r.data;
// โปร B: ซื้อครบ 1 แผง ลด 5 บาท ครั้งเดียว (ใช้สินค้าซ้อนกับโปร A → ให้คนเลือก)
r = await pur('jack', 'POST', '/promotions', { name: `E2E POS โปรลด ${stamp}`, scopeType: 'products', scopeIds: [proId], countBy: 'qty', minValue: 1, unitName: 'แผง', unitNum: 10, repeat: false,
  rewardType: 'discount', discountAmt: 5, capType: 'none', startDate: today, endDate: today });
const PB = r.data;
r = await pur('jack', 'POST', `/promotions/${PA.id}/approve`);
check('promo: อนุมัติโปร A', ok(r), r.data);
await pur('jack', 'POST', `/promotions/${PB.id}/approve`);
r = await sales('ked', 'POST', '/shifts/open', { terminalId, openingCash: 0 });
check('promo: เปิดกะ', ok(r), r.data);
const shiftP = r.data.id;
const PS = unit('STRIP').id, PT = unit('TAB').id;
const pq = (lines, extra = {}) => sales('ked', 'POST', '/sales/quote', { terminalId, lines, ...extra });
// cache โปรใน sales (PROMO_CACHE_SEC) — รอจนเห็นโปรใหม่
let seen = null;
for (let i = 0; i < 80 && !seen; i++) {
  const x = await pq([{ productUnitId: PS, qty: 2 }, { productUnitId: PT, qty: 5 }]);
  if (x.data.promo?.applied?.some((a) => a.id === PA.id || a.id === PB.id)) seen = x;
  else await sleep(500);
}
check('promo: sales เห็นโปรที่อนุมัติ', !!seen, 'timeout');
r = seen || { data: {} };
const auto = r.data.lines?.find((l) => l.autoApplied);
check('promo: นับรวมทุกหน่วย (2 แผง + 5 เม็ด) → ระบบเลือกโปร A ใส่ของแถม 1 เม็ดให้เอง', r.data.promo?.applied?.[0]?.id === PA.id && auto?.promotionId === PA.id && auto.qty === 1 && auto.lineType === 'free_gift' && auto.unitPrice === 0, r.data.promo);
check('promo: โปรซ้อนกัน → แจ้งให้เลือก', [PA.id, PB.id].every((id) => r.data.promo.conflictIds.includes(id)), r.data.promo);
r = await pq([{ productUnitId: PT, qty: 5 }]);
check('promo: ยังไม่ครบ → ไม่มีของแถม', ok(r) && !r.data.lines.some((l) => l.autoApplied) && !r.data.promo?.applied?.length, r.data.promo);
r = await pq([{ productUnitId: PS, qty: 2 }], { promoChoice: [PB.id] });
check('promo: คนเลือกโปร B → ลด 5 บาท ไม่มีของแถม', ok(r) && r.data.promoDiscount === 5 && r.data.totals.total === 31 && !r.data.lines.some((l) => l.autoApplied), { promo: r.data.promo, t: r.data.totals });
r = await pq([{ productUnitId: PS, qty: 7 }]);
check('promo: ครบ 3 รอบ เพดาน 2 ชุด/บิล → แถม 2', ok(r) && r.data.lines.find((l) => l.autoApplied)?.qty === 2, r.data.promo);
const promoBill = (extra = {}) => ({ terminalId, lines: [{ productUnitId: PS, qty: 4 }], payments: [{ method: 'CASH', amount: 72 }], ...extra });
r = await sales('ked', 'POST', '/sales/checkout', promoBill({ promoRemoved: [{ promotionId: PA.id, proId: `${proId}F`, reason: '' }] }));
check('promo: เอาของแถมตามโปรออกต้องมีเหตุผล', r.status === 400 && String(r.data.message).includes('เหตุผล'), r.data);
r = await sales('ked', 'POST', '/sales/checkout', promoBill());
check('promo: แคชเชียร์ชำระบิลที่มีของแถมตามโปรได้ (ไม่ต้องมีสิทธิ์แถมนอกโปร)', ok(r) && Number(r.data.total) === 72, r.data);
const SP = r.data;
r = await sales('jack', 'GET', `/sales/${SP.id}`);
const pl = r.data.lines?.find((l) => l.lineType === 'free_gift');
check('promo: บันทึกบรรทัดของแถม + โปรที่บิลได้', pl?.promotionId === PA.id && pl.autoApplied === true && Number(pl.qty) === 2 && r.data.promotions?.[0]?.promotionId === PA.id && r.data.promotions[0].sets === 2, { lines: r.data.lines, promotions: r.data.promotions });
r = await sales('ked', 'POST', '/sales/checkout', promoBill({ lines: [{ productUnitId: PS, qty: 2 }], payments: [{ method: 'CASH', amount: 36 }], promoRemoved: [{ promotionId: PA.id, proId: `${proId}F`, reason: 'ลูกค้าไม่รับ' }] }));
check('promo: เอาของแถมออก (มีเหตุผล) → ไม่มีบรรทัดของแถม แต่ลง log', ok(r) && !r.data.lines.some((l) => l.lineType === 'free_gift'), r.data);
r = await sales('jack', 'GET', `/audit?entity=SALE&q=${r.data.docNo}`);
check('promo: log เอาของแถมตามโปรออก', ok(r) && JSON.stringify(r.data).includes('ลูกค้าไม่รับ'), r.data);
// ---- ขั้นที่ 3: งบบริษัท / หักของแถมตอนคืน / รายงานของแถม / ใบเบิกคืน CL ----
r = await call(PUR, null, 'POST', '/internal/promotions/active', { channel: 'หน้าร้าน', date: today }, true);
check('promo3: โปรที่บริษัทให้ของแถม 100 ชุด → ส่ง budgetSets ให้ POS', r.data?.promotions?.find((x) => x.id === PA.id)?.budgetSets === 100, r.data);
const freeLine = (await sales('jack', 'GET', `/sales/${SP.id}`)).data.lines.find((l) => l.lineType === 'free_gift');
const buyLine = (await sales('jack', 'GET', `/sales/${SP.id}`)).data.lines.find((l) => l.lineType === 'normal');
r = await sales('jack', 'POST', `/sales/${SP.id}/returns/preview`, { lines: [{ saleLineId: buyLine.id, qty: 1 }] });
check('promo3: คืน 1 แผง (เหลือ 30 เม็ด = 1 ชุด) ไม่คืนของแถม → หักทุนของแถม 1 เม็ด (3 บาท)', ok(r) && r.data.freeDeduct === 3 && r.data.total === 15, r.data);
r = await sales('jack', 'POST', `/sales/${SP.id}/returns/preview`, { lines: [{ saleLineId: buyLine.id, qty: 1 }, { saleLineId: freeLine.id, qty: 1 }] });
check('promo3: คืนของแถมมาด้วย → ไม่หัก', ok(r) && r.data.freeDeduct === 0 && r.data.total === 18, r.data);
r = await sales('jack', 'POST', `/sales/${SP.id}/returns`, { terminalId, reason: 'e2e คืนบางส่วน', lines: [{ saleLineId: buyLine.id, qty: 1 }], refunds: [{ method: 'CASH', amount: 15 }] });
check('promo3: ออกใบรับคืน + เก็บยอดหักของแถม', ok(r) && Number(r.data.freeDeduct) === 3 && r.data.freeDeductDetail?.[0]?.promotionId === PA.id, r.data);
r = await pur('jack', 'GET', `/promotions/${PA.id}`);
check('promo3: หน้าโปร — งบ ได้มา/แจกแล้ว/เหลือ + ผลจากบิล', ok(r) && r.data.budget?.sets === 100 && r.data.budget.used >= 2 && r.data.budget.left === 100 - r.data.budget.used && r.data.usage?.deducted === 3, { budget: r.data.budget, usage: r.data.usage });
r = await pur('jack', 'GET', `/promotions/${PA.id}/analysis`);
check('promo3: วิเคราะห์โปร — ต้นทุนของแถม/ส่วนที่บริษัทออก/กำไรสุทธิจากบิล', ok(r) && r.data.bills?.freeCost === 6 && r.data.bills.fundedCost === 6 && r.data.bills.shopFreeCost === 0, r.data.bills);
r = await pur('jack', 'GET', `/promo-gifts?promotionId=${PA.id}&claim=unclaimed&from=${today}&to=${today}`);
const giftRow = r.data?.rows?.find((x) => x.saleLineId === freeLine.id);
check('promo3: รายงานของแถม — บริษัท ชนิดเบิก มูลค่า (2 เม็ด × 3)', ok(r) && giftRow?.supplierId === SUP?.id && giftRow.kind === 'goods' && giftRow.value === 6 && !giftRow.claim, r.data);
r = await pur('jack', 'POST', '/promo-claims', { supplierId: SUP?.id, saleLineIds: [freeLine.id] });
check('promo3: ออกใบเบิกของแถมคืน CL', ok(r) && /^CL-/.test(r.data.no) && Number(r.data.goodsValue) === 6, r.data);
const CL = r.data;
r = await pur('jack', 'POST', '/promo-claims', { supplierId: SUP?.id, saleLineIds: [freeLine.id] });
check('promo3: รายการเดียวเบิกซ้ำไม่ได้', r.status === 400 && String(r.data.message).includes('เบิกไปแล้ว'), r.data);
r = await pur('jack', 'POST', `/promo-claims/${CL.id}/receive-goods`, { lines: [{ proId: `${proId}F`, qtyBase: 3, lotNo: 'CL1', expDate: '2030-06-01', locationCode: 'UNASSIGNED' }] });
check('promo3: รับของคืนเกินที่ค้างไม่ได้', r.status === 400, r.data);
const stockBefore = (await call(INV, 'jack', 'GET', `/stock/${proId}F`)).data;
r = await pur('jack', 'POST', `/promo-claims/${CL.id}/receive-goods`, { lines: [{ proId: `${proId}F`, qtyBase: 2, lotNo: 'CL1', expDate: '2030-06-01', locationCode: 'UNASSIGNED' }] });
check('promo3: รับของเคลมคืน (ไม่มี PO) → ใบได้คืนครบ', ok(r) && r.data.status === 'done', r.data);
let stockOk = false;
for (let i = 0; i < 20 && !stockOk; i++) {
  const st = (await call(INV, 'jack', 'GET', `/stock/${proId}F`)).data;
  stockOk = JSON.stringify(st).includes('CL1');
  if (!stockOk) await sleep(500);
}
check('promo3: ของเคลมคืนเข้าสต๊อก (ล็อต CL1)', stockOk, stockBefore);
r = await pur('jack', 'POST', `/promo-claims/${CL.id}/void`, { reason: 'e2e' });
check('promo3: รับของแล้วยกเลิกใบไม่ได้', r.status === 400, r.data);
r = await sales('ked', 'POST', `/shifts/${shiftP}/close`, { counted: { CASH: 93 } });
check('promo: ปิดกะ', ok(r), r.data);
await pur('jack', 'POST', `/promotions/${PA.id}/end`, { reason: 'e2e' });
await pur('jack', 'POST', `/promotions/${PB.id}/end`, { reason: 'e2e' });

// ---------- ขายเชื่อหน้าร้าน (credit: — VAL-0021 R20-P3) ต้องมี finance= ใน PEER_URLS ของ sales ----------
{
  const FIN = (process.env.FINANCE_URL || 'http://127.0.0.1:4400') + '/api/finance';
  const CREDIT_ADMIN = process.env.AR_E2E_RECORDER || 'dev_tester', CREDIT_APPR = process.env.AR_E2E_APPROVER || 'jack';
  const cm = await call(MASTER, null, 'POST', '/internal/customers/member', { name: `E2E-POSCR-${stamp}`, phone: '07' + String(Date.now() + 11).slice(-8), by: 'e2e' }, true);
  const CC = cm.data.customer;
  const probe = await sales('ked', 'POST', '/sales/credit-check', { customerId: CC.id, amount: 20 });
  if (probe.status === 400 && /ยังไม่ได้เชื่อม/.test(probe.data?.message)) console.log('- credit: ข้าม (sales ไม่มี finance ใน PEER_URLS)');
  else {
    const finBal = async () => (await call(FIN, null, 'POST', '/internal/credit-check', { customerId: CC.id, amount: 0 }, true)).data;
    const tab10 = [{ productUnitId: unit('TAB').id, qty: 10 }];
    const T = (await sales('ked', 'POST', '/sales/quote', { terminalId, priceLevel: 'P1', customerId: CC.id, lines: tab10 })).data.totals.total; // ยอดบิล 10 เม็ด
    const R2 = (x) => Math.round(x * 100) / 100, cashB = R2(T / 4), credB = R2(T - cashB);
    check('credit: ร้านเงินสด → eligible false', ok(probe) && probe.data.eligible === false, probe.data);
    r = await sales('ked', 'POST', '/shifts/open', { terminalId, openingCash: 0 });
    const shiftC = r.data.id;
    r = await sales('ked', 'POST', '/sales/checkout', { terminalId, priceLevel: 'P1', lines: tab10, payments: [{ method: 'CREDIT', amount: T }] });
    check('credit: ไม่เลือกลูกค้า → 400', r.status === 400, r.data);
    r = await sales('ked', 'POST', '/sales/checkout', { terminalId, priceLevel: 'P1', customerId: CC.id, lines: tab10, payments: [{ method: 'CREDIT', amount: T }] });
    check('credit: ลูกค้าไม่มีเครดิต → 409 CREDIT_BLOCKED', r.status === 409 && r.data.code === 'CREDIT_BLOCKED', r.data);
    r = await master(CREDIT_ADMIN, 'PUT', `/customers/${CC.id}/credit`, { paymentTerm: 'credit', creditDays: 30, creditLimit: R2(T * 1.5), billingCycle: 'per_bill' });
    check('credit: ตั้งเครดิต วงเงิน 1.5 บิล', ok(r), r.data);
    r = await sales('ked', 'POST', '/sales/checkout', { terminalId, priceLevel: 'P1', customerId: CC.id, lines: tab10, payments: [{ method: 'CREDIT', amount: R2(T + 5) }] });
    check('credit: ลงบัญชีเกินยอดบิล → 400', r.status === 400, r.data);
    r = await sales('ked', 'POST', '/sales/checkout', { terminalId, priceLevel: 'P1', customerId: CC.id, lines: tab10, payments: [{ method: 'CREDIT', amount: T }] });
    check('credit: ขายเชื่อทั้งบิล', ok(r) && r.data.status === 'paid' && r.data.payments?.[0]?.kind === 'credit' && Number(r.data.change) === 0, r.data);
    const SA = r.data;
    let b = await waitOutbox(async () => { const x = await finBal(); return x.balance === T ? x : null; }, 'credit: ลูกหนี้ตั้งหนี้');
    check('credit: ลูกหนี้ยอดค้าง = ยอดบิล', b?.balance === T, b);
    r = await sales('ked', 'POST', '/sales/checkout', { terminalId, priceLevel: 'P1', customerId: CC.id, lines: tab10, payments: [{ method: 'CREDIT', amount: T }] });
    check('credit: เกินวงเงิน → 409 over_limit', r.status === 409 && r.data.credit?.problems?.some((p) => p.code === 'over_limit'), r.data);
    r = await sales('ked', 'POST', '/sales/credit-request', { customerId: CC.id, amount: credB, note: 'e2e' });
    check('credit: ขออนุมัติจากหน้าขาย', ok(r) && r.data.status === 'requested' && r.data.requestedBy === 'ked', r.data);
    const apId = r.data.id;
    r = await call(FIN, CREDIT_APPR, 'POST', `/ar/credit-approvals/${apId}/approve`, {});
    check('credit: ผู้อนุมัติอนุมัติ', ok(r) && r.data.status === 'approved', r.data);
    r = await sales('ked', 'POST', '/sales/checkout', { terminalId, priceLevel: 'P1', customerId: CC.id, lines: tab10, payments: [{ method: 'CASH', amount: cashB }, { method: 'CREDIT', amount: credB }] });
    check('credit: อนุมัติแล้วขายได้ (เงินสด + เชื่อ)', ok(r) && r.data.status === 'paid', r.data);
    const SB = r.data;
    b = await waitOutbox(async () => { const x = await finBal(); return x.balance === R2(T + credB) ? x : null; }, 'credit: ลูกหนี้ยอดค้าง 2 บิล');
    const aps = (await call(FIN, CREDIT_APPR, 'GET', `/ar/credit-approvals?customerId=${CC.id}`)).data;
    check('credit: การอนุมัติถูกใช้กับบิล', aps.find((x) => x.id === apId)?.status === 'used' && aps.find((x) => x.id === apId)?.usedRef === SB.docNo, aps);
    // รับคืนบิลขายเชื่อ: คืนเงินสดไม่ได้ (ลูกค้ายังไม่จ่าย) → ลดหนี้
    const LA = SA.lines[0].id;
    const half = (await sales('jack', 'POST', `/sales/${SA.id}/returns/preview`, { lines: [{ saleLineId: LA, qty: 5 }] })).data.total;
    r = await sales('jack', 'POST', `/sales/${SA.id}/returns`, { terminalId, reason: 'E2E', lines: [{ saleLineId: LA, qty: 5 }], refunds: [{ method: 'CASH', amount: half }] });
    check('credit: คืนบิลขายเชื่อเป็นเงินสด → 400', r.status === 400, r.data);
    r = await sales('jack', 'POST', `/sales/${SB.id}/returns`, { terminalId, reason: 'E2E', lines: [{ saleLineId: SB.lines[0].id, qty: 10 }], refunds: [{ method: 'CASH', amount: R2(cashB + 0.5) }, { method: 'CREDIT', amount: R2(credB - 0.5) }] });
    check('credit: คืนเงินจริงเกินที่จ่าย → 400', r.status === 400, r.data);
    r = await sales('jack', 'POST', `/sales/${SA.id}/returns`, { terminalId, reason: 'E2E', lines: [{ saleLineId: LA, qty: 5 }], refunds: [{ method: 'CREDIT', amount: half }] });
    check('credit: คืนแบบลดหนี้', ok(r), r.data);
    const RA = r.data;
    const two = R2(T + credB);
    b = await waitOutbox(async () => { const x = await finBal(); return x.credits === half ? x : null; }, 'credit: ลดหนี้ → เครดิตของร้าน');
    check('credit: ลูกหนี้ค้างสุทธิลดลงเท่ายอดคืน', b?.balance === R2(two - half) && b?.credits === half, b);
    r = await sales('jack', 'POST', `/sale-returns/${RA.id}/void`, { reason: 'E2E' });
    check('credit: ยกเลิกใบคืน', ok(r), r.data);
    b = await waitOutbox(async () => { const x = await finBal(); return x.balance === two ? x : null; }, 'credit: ยกเลิกใบคืน → ค้างเท่าเดิม');
    r = await sales('jack', 'POST', `/sales/${SA.id}/void`, { reason: 'E2E' });
    check('credit: ยกเลิกบิลขายเชื่อ', ok(r) && r.data.status === 'voided', r.data);
    b = await waitOutbox(async () => { const x = await finBal(); return x.balance === credB ? x : null; }, 'credit: ยกเลิกบิล → เหลือหนี้บิลที่ 2');
    check('credit: ลูกหนี้เหลือหนี้บิลที่ 2', b?.balance === credB, b);
    const cur2 = await sales('ked', 'GET', `/shifts/current?terminalId=${terminalId}`);
    check('credit: กะแยกยอดลงบัญชี ไม่นับเป็นเงินสด', cur2.data?.cash?.expected === cashB, cur2.data?.cash);
    r = await sales('ked', 'POST', `/shifts/${shiftC}/close`, { counted: { CASH: cur2.data?.cash?.expected ?? 0 } });
    check('credit: ปิดกะ', ok(r), r.data);
  }
}

// ---------- ใบส่งสินค้าขายส่ง (dn: — VAL-0025 R23-S1/S2) ต้องมี finance= ใน PEER_URLS ของ sales ----------
{
  const FIN = (process.env.FINANCE_URL || 'http://127.0.0.1:4400') + '/api/finance';
  const CREDIT_ADMIN = process.env.AR_E2E_RECORDER || 'dev_tester';
  const cm = await call(MASTER, null, 'POST', '/internal/customers/member', { name: `E2E-DN-${stamp}`, phone: '06' + String(Date.now() + 13).slice(-8), by: 'e2e' }, true);
  const DC = cm.data.customer;
  const probe = await sales('ked', 'POST', '/sales/credit-check', { customerId: DC.id, amount: 1 });
  if (probe.status === 400 && /ยังไม่ได้เชื่อม/.test(probe.data?.message)) console.log('- dn: ข้าม (sales ไม่มี finance ใน PEER_URLS)');
  else {
    const finBal = async () => (await call(FIN, null, 'POST', '/internal/credit-check', { customerId: DC.id, amount: 0 }, true)).data;
    const tab4 = [{ productUnitId: unit('TAB').id, qty: 4 }];
    const BUY = { buyerName: `ร้านทดสอบ E2E ${stamp}`, buyerAddress: '1 ถ.ทดสอบ สระบุรี 18000' };
    r = await sales('ked', 'POST', '/shifts/open', { terminalId, openingCash: 0 });
    const shiftD = r.data.id;
    const brD = (await sales('jack', 'GET', '/setup')).data.branches.find((x) => x.id === branch.id);
    if (!brD.taxId || !brD.legalName) await sales('jack', 'PATCH', `/branches/${branch.id}`, { legalName: 'E2E ร้านยาทดสอบ จำกัด', taxId: '0105556000005' });
    r = await sales('ked', 'POST', '/sales/checkout', { terminalId, docKind: 'delivery', priceLevel: 'P1', lines: tab4 });
    check('dn: ไม่เลือกลูกค้า → 400', r.status === 400, r.data);
    r = await sales('ked', 'POST', '/sales/checkout', { terminalId, docKind: 'delivery', priceLevel: 'P1', vatMode: 'inclusive', customerId: DC.id, customerCode: DC.code, customerName: DC.displayName, buyer: BUY, lines: tab4 });
    check('dn: ลูกค้าไม่มีเครดิต → 409 CREDIT_BLOCKED', r.status === 409 && r.data.code === 'CREDIT_BLOCKED', r.data);
    r = await master(CREDIT_ADMIN, 'PUT', `/customers/${DC.id}/credit`, { paymentTerm: 'credit', creditDays: 30, creditLimit: 100000, billingCycle: 'per_bill' });
    check('dn: ตั้งเครดิต → ใบส่งสินค้ามี VAT เป็นค่าเริ่ม', ok(r) && r.data.deliveryVat === true, r.data);
    r = await master(CREDIT_ADMIN, 'PUT', `/customers/${DC.id}/credit`, { paymentTerm: 'credit', creditDays: 30, creditLimit: 100000, billingCycle: 'per_bill', deliveryVat: false });
    check('dn: ตั้งใบส่งสินค้าไม่มี VAT ต่อลูกค้า', ok(r) && r.data.deliveryVat === false, r.data);
    r = await master(CREDIT_ADMIN, 'PUT', `/customers/${DC.id}/credit`, { paymentTerm: 'credit', creditDays: 30, creditLimit: 100000, billingCycle: 'per_bill' });
    check('dn: แก้เครดิตโดยไม่ส่ง deliveryVat = ค่าเดิมไม่เปลี่ยน', ok(r) && r.data.deliveryVat === false, r.data);
    r = await sales('ked', 'POST', '/sales/checkout', { terminalId, docKind: 'delivery', priceLevel: 'P1', vatMode: 'inclusive', customerId: DC.id, customerCode: DC.code, lines: tab4 });
    check('dn: มี VAT แต่ไม่มีข้อมูลผู้ซื้อ → 400', r.status === 400 && /ใบกำกับภาษี/.test(r.data?.message), r.data);
    r = await sales('ked', 'POST', '/sales/checkout', { terminalId, docKind: 'delivery', priceLevel: 'P1', vatMode: 'inclusive', customerId: DC.id, customerCode: DC.code, customerName: DC.displayName, buyer: BUY, lines: tab4, payments: [{ method: 'CASH', amount: 1 }] });
    const due = new Date(Date.now() + 7 * 3600e3 + 30 * 86400e3).toISOString().slice(0, 10);
    check('dn: ออกใบส่งสินค้า/ใบกำกับภาษี (เลข DO, ลงบัญชีทั้งใบ ไม่สนช่องทางที่ส่งมา, ครบกำหนด +30 วัน)',
      ok(r) && r.data.status === 'paid' && /^DO/.test(r.data.docNo) && r.data.docKind === 'delivery' && r.data.payments.length === 1 && r.data.payments[0].kind === 'credit'
      && Number(r.data.payments[0].amount) === Number(r.data.total) && Number(r.data.change) === 0 && String(r.data.dueDate).slice(0, 10) === due
      && r.data.buyer?.name === BUY.buyerName && r.data.buyer?.code === DC.code && r.data.customerCode === DC.code, r.data);
    const D1 = r.data;
    let b = await waitOutbox(async () => { const x = await finBal(); return x.balance === Number(D1.total) ? x : null; }, 'dn: ลูกหนี้ตั้งหนี้');
    check('dn: ลูกหนี้ยอดค้าง = ยอดใบส่งสินค้า', b?.balance === Number(D1.total), b);
    r = await sales('ked', 'POST', '/sales/checkout', { terminalId, docKind: 'delivery', priceLevel: 'P1', vatMode: 'none', customerId: DC.id, customerCode: DC.code, customerName: DC.displayName, lines: tab4 });
    check('dn: ใบส่งสินค้าไม่มี VAT ไม่ต้องมีข้อมูลผู้ซื้อ', ok(r) && r.data.vatMode === 'none' && Number(r.data.vatAmount) === 0 && r.data.buyer?.name === DC.displayName, r.data);
    const D2 = r.data;
    r = await sales('ked', 'POST', `/sales/${D1.id}/tax-invoice`, { buyerName: BUY.buyerName, buyerAddress: BUY.buyerAddress });
    check('dn: ใบส่งสินค้ามี VAT ออกใบกำกับเต็มรูปซ้ำไม่ได้', r.status === 400, r.data);
    r = await sales('ked', 'GET', `/sales?docKind=delivery&customerId=${DC.id}`);
    check('dn: ค้นใบส่งสินค้า docKind=delivery', ok(r) && r.data.rows.length === 2 && r.data.rows.every((x) => x.docKind === 'delivery'), r.data?.rows?.map((x) => x.docNo));
    r = await sales('ked', 'GET', `/sales?status=paid&noTaxInvoice=1&customerId=${DC.id}`);
    check('dn: ใบส่งสินค้าไม่อยู่ในรายการรอออกใบกำกับ', ok(r) && r.data.rows.length === 0, r.data?.rows?.map((x) => x.docNo));
    r = await sales('jack', 'POST', `/sales/${D2.id}/void`, { reason: 'E2E' });
    check('dn: ยกเลิกใบส่งสินค้า', ok(r) && r.data.status === 'voided', r.data);
    b = await waitOutbox(async () => { const x = await finBal(); return x.balance === Number(D1.total) ? x : null; }, 'dn: ยกเลิก → ลดหนี้');
    check('dn: ยกเลิกแล้วหนี้เหลือใบแรก', b?.balance === Number(D1.total), b);
    // แก้ไขใบส่งสินค้า (edit-ar:) → ส่วนต่างไปลูกหนี้ ไม่เข้ากะ
    r = await sales('jack', 'POST', `/sales/${D1.id}/edit`, { terminalId, lines: [{ productUnitId: unit('TAB').id, qty: 6 }] });
    check('edit-ar: เพิ่มจำนวนใบส่งสินค้า → ไม่ต้องรับเงิน ตั้งหนี้เพิ่ม', ok(r) && r.data.revision === 1, r.data);
    let E1 = (await sales('jack', 'GET', `/sales/${D1.id}`)).data;
    b = await waitOutbox(async () => { const x = await finBal(); return x.balance === Number(E1.total) ? x : null; }, 'edit-ar: หนี้เพิ่ม');
    check('edit-ar: ลูกหนี้ยอดค้าง = ยอดใหม่ของใบส่งสินค้า', b?.balance === Number(E1.total) && Number(E1.total) > Number(D1.total), { b, total: E1.total });
    r = await sales('jack', 'POST', `/sales/${D1.id}/edit`, { terminalId, reason: 'ลูกค้าคืนก่อนรับ', lines: [{ productUnitId: unit('TAB').id, qty: 2 }] });
    check('edit-ar: ลดจำนวน → ลดหนี้ (เครดิตของร้าน)', ok(r) && r.data.revision === 2, r.data);
    E1 = (await sales('jack', 'GET', `/sales/${D1.id}`)).data;
    b = await waitOutbox(async () => { const x = await finBal(); return x.balance === Number(E1.total) ? x : null; }, 'edit-ar: ลดหนี้');
    check('edit-ar: ลูกหนี้ยอดสุทธิ = ยอดใหม่', b?.balance === Number(E1.total), { b, total: E1.total });
    r = await sales('jack', 'GET', `/sales/${D1.id}/revisions`);
    check('edit-ar: ประวัติ 2 ครั้ง ใบ VAT ได้ใบเพิ่มหนี้ DN + ใบลดหนี้ CN', ok(r) && r.data.rows.length === 2 && /^CN/.test(r.data.rows[0].adjDocNo) && /^DN/.test(r.data.rows[1].adjDocNo) && Number(r.data.rows[1].arDelta) > 0 && Number(r.data.rows[0].arDelta) < 0, r.data?.rows);
    const cur = await sales('ked', 'GET', `/shifts/current?terminalId=${terminalId}`);
    check('dn: ใบส่งสินค้าไม่เข้าเงินสดในกะ', cur.data?.cash?.expected === 0, cur.data?.cash);
    r = await sales('ked', 'POST', `/shifts/${shiftD}/close`, { counted: { CASH: 0 } });
    check('dn: ปิดกะ', ok(r), r.data);
    if (!brD.taxId || !brD.legalName) await sales('jack', 'PATCH', `/branches/${branch.id}`, { legalName: brD.legalName, taxId: brD.taxId });
  }
}

// ---------- แก้ไขบิล (edit: — VAL-0025 R23-E1 / Q-0387) ----------
{
  const sellable = async () => (await call(INV, 'jack', 'GET', `/stock/${proId}`)).data.sellable;
  const waitStock = (want, label) => waitOutbox(async () => ((await sellable()) === want ? want : null), label);
  r = await sales('ked', 'POST', '/shifts/open', { terminalId, openingCash: 100 });
  const shiftE = r.data.id;
  const S0 = await sellable();
  r = await sales('ked', 'POST', '/sales/checkout', { terminalId, priceLevel: 'P1', vatMode: 'inclusive', lines: [{ productUnitId: unit('TAB').id, qty: 5 }], payments: [{ method: 'CASH', amount: 10 }] });
  check('edit: ขายเงินสด 5 เม็ด', ok(r) && Number(r.data.total) === 10 && r.data.revision === 0, r.data);
  const E = r.data;
  await waitStock(S0 - 5, 'edit: ตัดสต๊อกขาย');
  const L8 = [{ productUnitId: unit('TAB').id, qty: 8 }];
  r = await sales('ked', 'POST', `/sales/${E.id}/edit/preview`, { lines: L8 });
  check('edit: แคชเชียร์ไม่มีสิทธิ์ sale.edit → 403', r.status === 403, r.data);
  r = await sales('jack', 'POST', `/sales/${E.id}/edit/preview`, { lines: L8 });
  check('edit: ดูก่อน 5 → 8 เม็ด: ส่วนต่าง +6, ใบเพิ่มหนี้, รับเงินเพิ่ม 6', ok(r) && r.data.deltaTotal === 6 && r.data.adjKind === 'debit_note' && r.data.settle?.direction === 'collect' && r.data.settle?.amount === 6 && r.data.changes.some((c) => c.kind === 'change' && c.qty?.to === 8), r.data);
  r = await sales('jack', 'POST', `/sales/${E.id}/edit`, { terminalId, lines: L8 });
  check('edit: ไม่ระบุช่องทางรับเงินเพิ่ม → 400', r.status === 400, r.data);
  r = await sales('jack', 'POST', `/sales/${E.id}/edit`, { terminalId, lines: L8, settle: [{ method: 'CASH', amount: 5 }] });
  check('edit: รับเงินไม่ครบส่วนต่าง → 400', r.status === 400, r.data);
  r = await sales('jack', 'POST', `/sales/${E.id}/edit`, { terminalId, lines: L8, settle: [{ method: 'CASH', amount: 6 }], expectRevision: 0 });
  check('edit: บันทึก (ไม่ใส่เหตุผลได้) → ครั้งที่ 1', ok(r) && r.data.revision === 1, r.data);
  let G = (await sales('jack', 'GET', `/sales/${E.id}`)).data;
  check('edit: บิลเลขเดิม ยอดใหม่ 16 รายการ 8 เม็ด ผู้แก้', G.docNo === E.docNo && Number(G.total) === 16 && Number(G.lines[0].qty) === 8 && G.lines[0].id === E.lines[0].id && G.editedBy === 'jack', G);
  await waitStock(S0 - 8, 'edit: ตัดสต๊อกเพิ่ม');
  check('edit: inventory ตัดเพิ่ม 3 เม็ด', (await sellable()) === S0 - 8);
  r = await sales('jack', 'POST', `/sales/${E.id}/edit`, { terminalId, lines: L8, settle: [{ method: 'CASH', amount: 6 }], expectRevision: 0 });
  check('edit: แก้ซ้อน (revision เก่า) → 400', r.status === 400, r.data);
  r = await sales('jack', 'POST', `/sales/${E.id}/edit`, { terminalId, lines: L8 });
  check('edit: ไม่มีอะไรเปลี่ยน → 400', r.status === 400, r.data);
  r = await sales('jack', 'POST', `/sales/${E.id}/edit`, { terminalId, reason: 'คีย์จำนวนผิด', lines: [{ productUnitId: unit('TAB').id, qty: 3 }], settle: [{ method: 'CASH', amount: 10 }] });
  check('edit: ลดเหลือ 3 เม็ด คืนเงินสด 10 → ครั้งที่ 2', ok(r) && r.data.revision === 2, r.data);
  r = await sales('jack', 'GET', `/sales/${E.id}/revisions`);
  check('edit: ประวัติ ครั้งที่ 2 มีเหตุผล + ใบลดหนี้ CN / ครั้งที่ 1 ไม่มีเหตุผล + ใบเพิ่มหนี้ DN', ok(r) && r.data.rows.length === 2 && r.data.rows[0].reason === 'คีย์จำนวนผิด' && /^CN/.test(r.data.rows[0].adjDocNo) && Number(r.data.rows[0].deltaTotal) === -10
    && r.data.rows[1].reason === null && /^DN/.test(r.data.rows[1].adjDocNo) && r.data.rows[1].before.header.total === 10 && r.data.rows[1].after.header.total === 16, r.data?.rows);
  await waitStock(S0 - 3, 'edit: คืนสต๊อก');
  check('edit: inventory คืน 5 เม็ด', (await sellable()) === S0 - 3);
  let cur = await sales('ked', 'GET', `/shifts/current?terminalId=${terminalId}`);
  check('edit: กะนับเงินรับเพิ่ม 6 / คืน 10 → เงินสด 100 + 10 + 6 − 10 = 106', cur.data?.cash?.expected === 106 && cur.data?.edits?.collect === 6 && cur.data?.edits?.refund === 10, cur.data);
  r = await sales('jack', 'POST', `/sales/${E.id}/void`, { reason: 'E2E' });
  check('edit: ยกเลิกบิลที่แก้แล้ว', ok(r) && r.data.status === 'voided', r.data);
  await waitStock(S0, 'edit: ยกเลิก → คืนสต๊อกครบ');
  check('edit: ยกเลิกแล้วสต๊อกกลับเท่าก่อนขาย (รวมที่แก้)', (await sellable()) === S0);
  r = await sales('jack', 'POST', `/sales/${E.id}/edit/preview`, { lines: L8 });
  check('edit: บิลยกเลิกแก้ไม่ได้ → 400', r.status === 400, r.data);
  cur = await sales('ked', 'GET', `/shifts/current?terminalId=${terminalId}`);
  check('edit: บิลยกเลิก → กะไม่นับเงินของบิลและส่วนต่าง', cur.data?.cash?.expected === 100, cur.data?.cash);
  r = await sales('ked', 'POST', `/shifts/${shiftE}/close`, { counted: { CASH: 100 } });
  check('edit: ปิดกะ', ok(r), r.data);
}

// คืนรูปแบบเลขที่เดิม
r = await sales('jack', 'POST', '/doc-series', { branchId: branch.id, docType: 'TAX_INVOICE_ABB', pattern: before.pattern, scope: before.scope, reset: before.reset, startAt: 1 });
check('ตั้งรูปแบบเลขที่กลับเป็นค่าเดิม', ok(r), r.data);

console.log(failed ? `\n✗ ไม่ผ่าน ${failed} ข้อ` : '\nผ่านทั้งหมด');
process.exit(failed ? 1 : 0);
