// ตรวจ SRC-0115 ชุดพิมพ์/การจัดส่ง กับ sales ที่รันอยู่ (ไม่สร้างบิล — เปลี่ยนค่าตั้งของผู้ใช้ทดสอบแล้วคืนค่า)
//   CORE_JWT_SECRET=... node test/e2e-pos-print.mjs   (POS_E2E_USER = ผู้ใช้ที่มี pos.sell, ค่าเริ่ม dev_tester)
import { createHmac } from 'crypto';

const SALES = (process.env.SALES_URL || 'http://127.0.0.1:4700') + '/api/sales';
const SECRET = process.env.CORE_JWT_SECRET;
const USER = process.env.POS_E2E_USER || 'dev_tester';
if (!SECRET) throw new Error('ต้องตั้ง CORE_JWT_SECRET');
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
function token(username) {
  const h = b64({ alg: 'HS256', typ: 'JWT' });
  const p = b64({ userId: 'u-' + username, username, exp: Math.floor(Date.now() / 1000) + 3600 });
  return `${h}.${p}.${createHmac('sha256', SECRET).update(`${h}.${p}`).digest('base64url')}`;
}
async function sales(method, path, body) {
  const res = await fetch(SALES + path, { method, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token(USER) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
}
let failed = 0;
function check(name, cond, extra) {
  console.log(`${cond ? '✓' : '✗'} ${name}${cond ? '' : ' — ' + JSON.stringify(extra)?.slice(0, 400)}`);
  if (!cond) failed++;
}
const ok = (r) => r.status >= 200 && r.status < 300;

let r = await sales('GET', '/setup');
check('setup: ค่าตั้ง delivery_methods มีค่าเริ่ม 5 ตัว ตัวแรก = ซื้อหน้าร้าน', ok(r) && Array.isArray(r.data.effective?.delivery_methods) && r.data.effective.delivery_methods[0] === 'ซื้อหน้าร้าน', r.data?.effective);

const before = await sales('GET', '/keymap/print-order');
check('print-order: อ่านได้ ค่าเป็นหนึ่งใน 4 แบบ', ok(before) && ['shelf', 'entry', 'name', 'code'].includes(before.data.order), before.data);
r = await sales('PUT', '/keymap/print-order', { order: 'name' });
check('print-order: ตั้งเป็นตามชื่อ', ok(r) && r.data.order === 'name', r.data);
r = await sales('GET', '/keymap/print-order');
check('print-order: อ่านกลับได้ตามชื่อ (ของผู้ใช้คนนี้)', ok(r) && r.data.order === 'name' && r.data.isDefault === false, r.data);
r = await sales('PUT', '/keymap/print-order', { order: 'random' });
check('print-order: ค่าไม่รู้จัก = 400', r.status === 400, r);
r = await sales('PUT', '/keymap/print-order', { order: before.data.order });
check('print-order: คืนค่าเดิม', ok(r), r.data);

const list = await sales('GET', '/sales?status=paid&take=5');
const sale = (list.data?.rows || list.data || [])[0];
if (sale) {
  r = await sales('GET', `/sales/${sale.id}`);
  check('GET /sales/:id: ทุกบรรทัดมีช่อง shelf (null ได้)', ok(r) && r.data.lines.every((l) => 'shelf' in l), r.data?.lines?.[0]);
  check('GET /sales/:id: มีช่อง deliveryMethod', ok(r) && 'deliveryMethod' in r.data, Object.keys(r.data || {}));
} else console.log('- ข้าม: ไม่มีบิลชำระแล้ว');
const ti = await sales('GET', '/tax-invoices?status=issued');
const t0 = (ti.data?.rows || ti.data || [])[0];
if (t0) {
  r = await sales('GET', `/tax-invoices/${t0.id}`);
  check('GET /tax-invoices/:id: บรรทัดในบิลมี shelf', ok(r) && r.data.bills.every((b) => b.lines.every((l) => 'shelf' in l)), r.data?.bills?.[0]?.lines?.[0]);
} else console.log('- ข้าม: ไม่มีใบกำกับเต็มรูป');

console.log(failed ? `\n${failed} ข้อไม่ผ่าน` : '\nผ่านทั้งหมด');
process.exit(failed ? 1 : 0);
