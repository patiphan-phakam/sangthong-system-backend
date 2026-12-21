// e2e ลูกหนี้ช่วงที่ 3 — ตรวจเครดิตก่อนขายเชื่อ + อนุมัติเมื่อร้านติดปัญหา (AR-DESIGN-v1 §5, VAL-0021 R20-P3)
//   set -a && . ./.env && set +a && node test/e2e-ar-credit.mjs
// ต้องเปิด finance + master-data · ผู้ใช้ REC (finance+approver), APPR (approver — ar.credit.approve), CONF (finance อย่างเดียว — ไม่มีสิทธิ์อนุมัติ)
import { createHmac, randomBytes } from 'node:crypto';

const FIN = (process.env.FINANCE_URL || 'http://127.0.0.1:4400') + '/api/finance';
const MASTER = (process.env.MASTER_URL || 'http://127.0.0.1:4600') + '/api/master';
const SECRET = process.env.CORE_JWT_SECRET, KEY = process.env.INTERNAL_EVENT_KEY;
const REC = process.env.AR_E2E_RECORDER || 'dev_tester', CONF = process.env.AR_E2E_CONFIRMER || 'jiab', APPR = process.env.AR_E2E_APPROVER || 'jack';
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
const internal = (p, b) => call(FIN, null, 'POST', p, b, true);
const event = (type, payload) => internal('/internal/events', { eventId: `e2e-arc-${randomBytes(6).toString('hex')}`, type, payload });
let pass = 0, fail = 0;
const check = (name, ok, extra) => { ok ? pass++ : fail++; console.log(`${ok ? '✓' : '✗'} ${name}${ok ? '' : ' → ' + JSON.stringify(extra)?.slice(0, 400)}`); };
const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const addDays = (d, n) => new Date(new Date(`${d}T00:00:00Z`).getTime() + n * 864e5).toISOString().slice(0, 10);
const codes = (st) => (st.problems || []).map((p) => p.code).sort().join(',');

const tag = randomBytes(3).toString('hex');
const phone = '09' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
const mem = await call(MASTER, null, 'POST', '/internal/customers/member', { name: `E2E-ARC-${tag}`, phone, by: 'e2e' }, true);
check('สร้างลูกค้าทดสอบ', mem.status < 300 && mem.body?.customer?.id, mem);
const cust = mem.body.customer;
const chk = (amount) => internal('/internal/credit-check', { customerId: cust.id, amount });

// 1) ไม่มีเครดิต = ห้ามขายเชื่อ อนุมัติไม่ได้
let c = await chk(100);
check('ร้านเงินสด: eligible=false, ok=false, no_credit', c.status < 300 && c.body.eligible === false && c.body.ok === false && codes(c.body) === 'no_credit', c.body);
let rq = await internal('/internal/credit-requests', { customerId: cust.id, amount: 100, by: REC });
check('ร้านเงินสด: ขออนุมัติไม่ได้ (400)', rq.status === 400, rq);

// 2) เปิดเครดิต วงเงิน 1,000 / 30 วัน
const cr = await call(MASTER, REC, 'PUT', `/customers/${cust.id}/credit`, { paymentTerm: 'credit', creditDays: 30, creditLimit: 1000, billingCycle: 'per_bill' });
check('ตั้งเครดิตที่ข้อมูลหลัก', cr.status < 300, cr);
c = await chk(500);
check('มีเครดิต ยังไม่ค้าง: ok, ไม่มีปัญหา, available 1000', c.body.ok === true && !c.body.problems.length && c.body.available === 1000, c.body);
const gc = await fin(REC, 'GET', `/ar/credit-check?customerId=${cust.id}&amount=1200`);
check('GET /ar/credit-check 1,200 → เกินวงเงิน', gc.status === 200 && gc.body.ok === false && codes(gc.body) === 'over_limit', gc.body);
rq = await internal('/internal/credit-requests', { customerId: cust.id, amount: 500, by: REC });
check('ขายเชื่อได้อยู่แล้ว: ขออนุมัติไม่ได้ (400)', rq.status === 400, rq);

// 3) ตั้งหนี้ 800 → บิล 500 เกินวงเงิน
let ev = await event('ar.invoice', { source: 'pos', sourceRef: `arc-${tag}-1`, docNo: `ARC${tag}1`, customerId: cust.id, billDate: today, amount: 800 });
check('ตั้งหนี้ 800', ev.status < 300 && ev.body.ok !== false, ev);
c = await chk(500);
check('ค้าง 800 + 500 > 1,000 → over_limit ต้องอนุมัติ', c.body.ok === false && c.body.eligible && codes(c.body) === 'over_limit' && c.body.balance === 800 && c.body.after === 1300 && c.body.approval === null, c.body);

// 4) ขออนุมัติ → รอ → อนุมัติ (ครั้งเดียว 500)
rq = await internal('/internal/credit-requests', { customerId: cust.id, amount: 500, by: REC, note: 'ลูกค้าประจำ' });
check('ขออนุมัติ → requested', rq.status < 300 && rq.body.status === 'requested' && rq.body.amount === 500, rq);
const rq2 = await internal('/internal/credit-requests', { customerId: cust.id, amount: 450, by: REC });
check('ขอซ้ำ (คนเดิม) = แก้คำขอเดิม', rq2.body.id === rq.body.id && rq2.body.amount === 450, rq2.body);
c = await chk(450);
check('check: มี pending, ยังไม่ ok', c.body.ok === false && c.body.pending?.id === rq.body.id, c.body);
let ap = await fin(CONF, 'POST', `/ar/credit-approvals/${rq.body.id}/approve`, {});
check(`${CONF} อนุมัติไม่ได้ (403)`, ap.status === 403, ap.status);
const rj0 = await fin(APPR, 'POST', `/ar/credit-approvals/${rq.body.id}/reject`, {});
check('ไม่อนุมัติต้องมีเหตุผล (400)', rj0.status === 400, rj0.status);
ap = await fin(APPR, 'POST', `/ar/credit-approvals/${rq.body.id}/approve`, { note: 'ok' });
check('อนุมัติ → approved', ap.status < 300 && ap.body.status === 'approved' && ap.body.decidedBy === APPR, ap);
c = await chk(450);
check('check 450: ok + approval ครั้งเดียว', c.body.ok === true && c.body.approval?.id === rq.body.id && c.body.approval.kind === 'once', c.body);
c = await chk(600);
check('check 600 (เกินยอดที่อนุมัติ): ไม่ ok', c.body.ok === false && c.body.approval === null, c.body);

// 5) ตั้งหนี้พร้อม approvalId → การอนุมัติถูกใช้
ev = await event('ar.invoice', { source: 'pos', sourceRef: `arc-${tag}-2`, docNo: `ARC${tag}2`, customerId: cust.id, billDate: today, amount: 450, approvalId: rq.body.id });
const used = await fin(REC, 'GET', `/ar/credit-approvals?customerId=${cust.id}`);
const u = used.body.find((x) => x.id === rq.body.id);
check('ตั้งหนี้ใช้การอนุมัติ → used + usedRef', ev.status < 300 && u?.status === 'used' && u.usedRef === `ARC${tag}2`, u);
c = await chk(100);
check('ใช้แล้ว: บิลถัดไปต้องอนุมัติใหม่', c.body.ok === false && c.body.balance === 1250, c.body);
const rv0 = await fin(APPR, 'POST', `/ar/credit-approvals/${rq.body.id}/revoke`, { reason: 'x' });
check('ยกเลิกการอนุมัติที่ใช้แล้วไม่ได้ (400)', rv0.status === 400, rv0.status);

// 6) อนุมัติถึงวันที่ (ไม่ต้องมีคำขอ) → revoke
const bad = await fin(APPR, 'POST', '/ar/credit-approvals', { customerId: cust.id, kind: 'until', untilDate: addDays(today, -1), reason: 'x' });
check('ถึงวันที่ย้อนหลังไม่ได้ (400)', bad.status === 400, bad.status);
const nr = await fin(APPR, 'POST', '/ar/credit-approvals', { customerId: cust.id, kind: 'until', untilDate: addDays(today, 3) });
check('อนุมัติเองต้องมีเหตุผล (400)', nr.status === 400, nr.status);
const un = await fin(APPR, 'POST', '/ar/credit-approvals', { customerId: cust.id, kind: 'until', untilDate: addDays(today, 3), reason: 'รอเช็ค' });
check('อนุมัติถึงวันที่ → approved', un.status < 300 && un.body.status === 'approved' && un.body.untilDate === addDays(today, 3), un);
c = await chk(5000);
check('มีอนุมัติถึงวันที่: ยอดเท่าไรก็ ok', c.body.ok === true && c.body.approval?.kind === 'until', c.body);
const rv = await fin(APPR, 'POST', `/ar/credit-approvals/${un.body.id}/revoke`, { reason: 'ยกเลิกทดสอบ' });
check('ยกเลิกการอนุมัติ → revoked', rv.status < 300 && rv.body.status === 'revoked', rv);
c = await chk(5000);
check('หลังยกเลิก: ไม่ ok', c.body.ok === false, c.body);

// 7) ค้างเกินกำหนด + วันผ่อนผัน
ev = await event('ar.invoice', { source: 'pos', sourceRef: `arc-${tag}-3`, docNo: `ARC${tag}3`, customerId: cust.id, billDate: addDays(today, -40), amount: 10 });
c = await chk(0);
check('บิล 40 วัน (เครดิต 30) → overdue 10 วัน', c.body.overdue.bills === 1 && c.body.overdue.maxDaysOver === 10 && codes(c.body).includes('overdue'), c.body);
const s0 = await fin(REC, 'GET', '/ar/settings');
const g = await fin(APPR, 'PUT', '/ar/settings', { creditGraceDays: 15 });
check('ตั้งวันผ่อนผัน 15', g.status < 300 && g.body.creditGraceDays === 15, g);
c = await chk(0);
check('ผ่อนผัน 15 วัน: ไม่นับ overdue', c.body.overdue.bills === 0 && !codes(c.body).includes('overdue'), c.body);
const gb = await fin(APPR, 'PUT', '/ar/settings', { creditGraceDays: 91 });
check('ผ่อนผันเกิน 90 ไม่ได้ (400)', gb.status === 400, gb.status);
await fin(APPR, 'PUT', '/ar/settings', { creditGraceDays: s0.body.creditGraceDays ?? 0 });

// 8) ถูกพัก
const hold = await call(MASTER, null, 'POST', `/internal/customers/${cust.id}/hold`, { onHold: true, reason: 'e2e', by: 'e2e' }, true);
c = await chk(0);
check('ร้านถูกพัก → on_hold', hold.status < 300 && codes(c.body).includes('on_hold'), c.body);
await call(MASTER, null, 'POST', `/internal/customers/${cust.id}/hold`, { onHold: false, reason: 'e2e', by: 'e2e' }, true);

// 9) ใบรับคืนหน้าร้าน (pos_return) → เครดิตของร้าน ลดยอดค้างสุทธิ
ev = await event('ar.credit', { source: 'pos_return', sourceRef: `arc-${tag}-r1`, docNo: `ARCR${tag}`, customerId: cust.id, customerName: 'x', date: today, amount: 200 });
check('ar.credit pos_return → เครดิต', ev.status < 300 && ev.body.invoiceId, ev);
c = await chk(0);
check('ยอดค้างสุทธิหักเครดิต 200', c.body.balance === 1060 && c.body.credits === 200, c.body);
const cu = await internal('/internal/ar-credit-used', { source: 'pos_return', sourceRef: `arc-${tag}-r1` });
check('internal/ar-credit-used: ยังไม่ใช้', cu.body.found === true && cu.body.used === 0, cu.body);
ev = await event('ar.credit.void', { source: 'pos_return', sourceRef: `arc-${tag}-r1`, reason: 'e2e' });
c = await chk(0);
check('ยกเลิกเครดิต → ยอดค้างกลับ', c.body.balance === 1260, c.body);
ev = await event('ar.invoice.void', { source: 'pos', sourceRef: `arc-${tag}-3`, reason: 'e2e' });
c = await chk(0);
check('ยกเลิกบิลค้าง → ไม่ overdue', c.body.overdue.bills === 0 && c.body.balance === 1250, c.body);

// กรองช่องทาง "หน้าร้าน" (R20-P3)
const sp = await fin(REC, 'GET', `/ar/summary?channel=pos&q=${encodeURIComponent(cust.code)}`);
const so = await fin(REC, 'GET', `/ar/summary?channel=other&q=${encodeURIComponent(cust.code)}`);
const ag = await fin(REC, 'GET', '/ar/reports/aging?channel=pos');
check('summary channel=pos เห็นร้านนี้ · other ไม่เห็น', sp.body.rows?.some((r) => r.customerCode === cust.code && r.balance === 1250) && !so.body.rows?.some((r) => r.customerCode === cust.code), [sp.body.rows, so.body.rows]);
check('aging channel=pos เห็นร้านนี้', ag.body.rows?.some((r) => r.customerCode === cust.code), ag.status);

// 10) แจ้งเตือนคำขอรออนุมัติ
const rq3 = await internal('/internal/credit-requests', { customerId: cust.id, amount: 100, by: REC });
const al = await call(FIN, null, 'GET', '/internal/alerts', undefined, true);
check('แจ้งเตือน ar:credit:pending', Array.isArray(al.body) && al.body.some((x) => x.key === 'ar:credit:pending' && x.permission === 'ar.credit.approve'), al.body);
const rj = await fin(APPR, 'POST', `/ar/credit-approvals/${rq3.body.id}/reject`, { note: 'จ่ายหนี้ก่อน' });
check('ไม่อนุมัติ → rejected', rj.body.status === 'rejected', rj.body);

console.log(`\n${pass} ผ่าน, ${fail} ไม่ผ่าน`);
process.exit(fail ? 1 : 0);
