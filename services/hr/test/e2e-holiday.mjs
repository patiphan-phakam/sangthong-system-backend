// e2e ของ hr ช่วงที่ 4 (ปฏิทินวันหยุดบริษัท H-14) — ยิง API จริงของ service ที่เปิดอยู่ (DB ทดสอบเท่านั้น)
//   HR_URL=http://127.0.0.1:5100 CORE_JWT_SECRET=... node test/e2e-holiday.mjs
// ใช้สัปดาห์ราว 5 เดือนข้างหน้าที่ไม่มีวันหยุด + ปี 2098/2099 และ 2001 (ไม่ชนวันหยุดจริง) · ลบวันหยุดทดสอบทั้งหมดตอนจบ · พนักงาน/แผนกทดสอบบันทึกลาออก/ปิด
import { createHmac, randomBytes, randomUUID } from 'node:crypto';

const BASE = (process.env.HR_URL || 'http://127.0.0.1:5100') + '/api/hr';
const SECRET = process.env.CORE_JWT_SECRET;
const ADMIN = process.env.HR_E2E_ADMIN || 'dev_tester';
if (!SECRET) throw new Error('ต้องตั้ง CORE_JWT_SECRET');

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const tok = (username) => {
  const h = b64({ alg: 'HS256', typ: 'JWT' });
  const p = b64({ userId: 'e2e-' + username, username, exp: Math.floor(Date.now() / 1000) + 600 });
  return `${h}.${p}.${createHmac('sha256', SECRET).update(`${h}.${p}`).digest('base64url')}`;
};
async function api(user, method, path, body) {
  const r = await fetch(BASE + path, { method, headers: { authorization: `Bearer ${tok(user)}`, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text();
  let j;
  try { j = JSON.parse(t); } catch { j = t; }
  return { status: r.status, body: j };
}
let pass = 0, fail = 0;
const check = (name, ok, extra) => {
  if (ok) pass++;
  else fail++;
  console.log(`${ok ? '✓' : '✗'} ${name}${ok ? '' : ' → ' + JSON.stringify(extra)}`);
};

const bkkToday = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const addDays = (d, n) => new Date(new Date(`${d}T00:00:00Z`).getTime() + n * 86400e3).toISOString().slice(0, 10);
const nextWorkday = (d) => {
  let x = addDays(d, 1);
  while (new Date(`${x}T00:00:00Z`).getUTCDay() === 0) x = addDays(x, 1);
  return x;
};
const PAST = '2001-01-03';
const sfx = randomBytes(3).toString('hex');
const uE = `e2e_hol_${sfx}`;
const E = (await api(ADMIN, 'POST', '/employees', { coreUserId: randomUUID(), username: uE, displayName: 'พนักงานวันหยุด' })).body;
const dept = (await api(ADMIN, 'POST', '/departments', { name: `แผนกวันหยุด ${sfx}` })).body;
await api(ADMIN, 'PATCH', `/employees/${E.id}`, { departmentId: dept.id, startDate: '2020-01-01' });
check('เตรียมพนักงาน/แผนก', E.id && dept.id, { E, dept });
// สัปดาห์ทดสอบ: จันทร์–เสาร์ ราว 5 เดือนข้างหน้า ที่ยังไม่มีวันหยุดจริง (ลาล่วงหน้าได้ไม่เกิน 1 ปี)
const holSet = async (y) => new Set(((await api(ADMIN, 'GET', `/holidays?year=${y}`)).body.items || []).map((x) => x.date));
let W0 = addDays(bkkToday, 150);
while (new Date(`${W0}T00:00:00Z`).getUTCDay() !== 1) W0 = addDays(W0, 1);
for (;;) {
  const ds = [0, 1, 2, 3, 4, 5].map((i) => addDays(W0, i));
  const have = new Set([...(await holSet(ds[0].slice(0, 4))), ...(await holSet(ds[5].slice(0, 4)))]);
  if (!ds.some((d) => have.has(d))) break;
  W0 = addDays(W0, 7);
}
const W1 = addDays(W0, 1), W2 = addDays(W0, 2), W3 = addDays(W0, 3), W5 = addDays(W0, 5);
const WY = W1.slice(0, 4);
// เคลียร์ของค้างจากรอบก่อนที่ล้มกลางทาง
for (const y of [2001, 2098, 2099, Number(WY)])
  for (const h of (await api(ADMIN, 'GET', `/holidays?year=${y}`)).body.items || []) if (/^e2e/.test(h.name)) await api(ADMIN, 'DELETE', `/holidays/${h.id}`, { reason: 'เคลียร์ข้อมูลทดสอบ e2e' });

let r = await api(uE, 'GET', '/holidays?year=2099');
check('พนักงานทั่วไปดูวันหยุดได้', r.status === 200 && r.body.legalMin === 13, r.body);
r = await api(uE, 'POST', '/holidays', { from: W1, name: 'e2e แอบเพิ่ม' });
check('พนักงานทั่วไปเพิ่มวันหยุดไม่ได้', r.status === 403, r.body);

// ใบลารอไว้ก่อนเพิ่มวันหยุด (W3) — ตอนเพิ่มวันหยุดต้องแจ้งว่าทับ
const types = (await api(uE, 'GET', '/leave-types')).body;
const T = Object.fromEntries(types.map((t) => [t.code, t]));
r = await api(uE, 'POST', '/leaves', { leaveTypeId: T.personal.id, unit: 'half', halfPart: 'pm', startDate: W3, reason: 'ธุระก่อนมีวันหยุด' });
check('ยื่นลาครึ่งวันไว้ก่อน', r.status === 201, r.body);
const Lpre = r.body.id;

r = await api(ADMIN, 'POST', '/holidays', { from: W1, to: W2, name: `e2e หยุดยาว ${sfx}`, note: 'ทดสอบ' });
check('เพิ่มวันหยุดเป็นช่วง 2 วัน', r.status === 201 && r.body.created === 2 && r.body.leaves.length === 0, r.body);
r = await api(ADMIN, 'POST', '/holidays', { from: W2, to: W3, name: 'e2e ซ้ำ' });
check('วันที่มีอยู่แล้ว = ไม่รับทั้งชุด', r.status === 400 && /มีวันหยุดอยู่แล้ว/.test(r.body.message), r.body);
r = await api(ADMIN, 'POST', '/holidays', { from: W1, name: '  ' });
check('ไม่มีชื่อ = ไม่รับ', r.status === 400, r.body);
r = await api(ADMIN, 'POST', '/holidays', { from: W3, name: `e2e ทับใบลา ${sfx}` });
check('เพิ่มวันหยุดทับใบลา → แจ้งรายการใบลา', r.status === 201 && r.body.leaves.some((l) => l.id === Lpre), r.body);
let list = (await api(uE, 'GET', `/holidays?year=${WY}`)).body;
const H1 = list.items.find((x) => x.date === W1), H3 = list.items.find((x) => x.date === W3);
check('รายการวันหยุดของปี', H1 && H3 && list.items.filter((x) => x.name.includes(sfx)).length === 3, list);

// ลาเต็มวันข้ามวันหยุด ไม่หักวันหยุด · ลาครึ่งวันในวันหยุดไม่ได้
r = await api(uE, 'POST', '/leaves', { leaveTypeId: T.personal.id, unit: 'half', halfPart: 'am', startDate: W2, reason: 'x' });
check('ลาครึ่งวันในวันหยุดไม่ได้', r.status === 400 && /วันหยุดบริษัท/.test(r.body.message), r.body);
r = await api(uE, 'POST', '/leaves', { leaveTypeId: T.personal.id, unit: 'full', startDate: W1, endDate: W2, reason: 'x' });
check('ลาเฉพาะวันหยุด = ไม่มีวันทำงาน', r.status === 400, r.body);
await api(uE, 'POST', `/leaves/${Lpre}/cancel`, {});
r = await api(uE, 'POST', '/leaves', { leaveTypeId: T.personal.id, unit: 'full', startDate: W0, endDate: W5, reason: 'ลายาวข้ามวันหยุด' });
check('ลาเต็มวัน 6 วันปฏิทิน มีวันหยุด 3 วัน = หัก 3 วัน', r.status === 201 && r.body.days === 3, r.body);
const Llong = r.body.id;

// สรุปวัน / สรุปต่อคน
let day = (await api(ADMIN, 'GET', `/attendance/day?date=${W1}&departmentId=${dept.id}`)).body;
let row = (day.rows || day).find?.((x) => x.employee.id === E.id);
check('วันหยุดบริษัท = สถานะวันหยุด', row && row.status === 'holiday' && row.workday === false && row.holiday?.includes('e2e'), day);
const sum = (await api(ADMIN, 'GET', `/attendance/summary?from=${W0}&to=${W5}&departmentId=${dept.id}`)).body;
const s = sum.rows?.find((x) => x.employee.id === E.id);
check('สรุปต่อคน: วันทำงาน 3 วันหยุดบริษัท 3', s && s.workdays === 3 && s.holidays === 3 && s.absent === 0 && sum.holidays >= 3, sum);

// แก้ชื่อ / ลบ (วันในอนาคตไม่ต้องมีเหตุผล)
r = await api(ADMIN, 'PATCH', `/holidays/${H1.id}`, { name: `e2e หยุดยาว (แก้) ${sfx}`, note: null });
check('แก้ชื่อวันหยุด', r.status === 200 && r.body.name.includes('(แก้)'), r.body);
r = await api(ADMIN, 'DELETE', `/holidays/${H3.id}`);
check('ลบวันหยุดในอนาคต (ไม่ต้องมีเหตุผล) → แจ้งใบลาที่ทับ', r.status === 200 && r.body.leaves.some((l) => l.id === Llong), r.body);

// วันที่ผ่านไปแล้ว ต้องมีเหตุผล
r = await api(ADMIN, 'POST', '/holidays', { from: PAST, name: 'e2e ย้อนหลัง' });
check('เพิ่มวันหยุดย้อนหลังต้องมีเหตุผล', r.status === 400 && /เหตุผล/.test(r.body.message), r.body);
r = await api(ADMIN, 'POST', '/holidays', { from: PAST, name: 'e2e ย้อนหลัง', reason: 'ลืมตั้ง' });
check('เพิ่มวันหยุดย้อนหลังพร้อมเหตุผล', r.status === 201, r.body);
const HP = (await api(ADMIN, 'GET', '/holidays?year=2001')).body.items.find((x) => x.date === PAST);
check('ลบวันหยุดย้อนหลังต้องมีเหตุผล', (await api(ADMIN, 'DELETE', `/holidays/${HP.id}`)).status === 400);
check('ลบวันหยุดย้อนหลังพร้อมเหตุผล', (await api(ADMIN, 'DELETE', `/holidays/${HP.id}`, { reason: 'ทดสอบ e2e' })).status === 200);

// คัดลอกจากปี 2099 → 2098 (วัน/เดือนเดิม) — รอบสองไม่ซ้ำ
await api(ADMIN, 'POST', '/holidays', { from: '2099-04-13', to: '2099-04-16', name: `e2e สงกรานต์ ${sfx}` });
r = await api(ADMIN, 'POST', '/holidays/copy', { fromYear: 2099, toYear: 2098 });
const n2099 = (await api(ADMIN, 'GET', '/holidays?year=2099')).body.count;
check('คัดลอกวันหยุดไปอีกปี', r.status === 201 && r.body.created === n2099, { r: r.body, n2099 });
r = await api(ADMIN, 'POST', '/holidays/copy', { fromYear: 2099, toYear: 2098 });
check('คัดลอกซ้ำ = ข้ามวันที่มีแล้ว', r.status === 201 && r.body.created === 0 && r.body.skipped === n2099, r.body);
check('คัดลอกจากปีที่ไม่มีวันหยุด = ไม่รับ', (await api(ADMIN, 'POST', '/holidays/copy', { fromYear: 2097, toYear: 2096 })).status === 400);

// 2 แรง (VAL-0023): วันแรงงาน 1 พ.ค. ค่าเริ่ม 2 แรง · วันอื่น 1 · แก้ได้ 1–3 ทีละ 0.5 · คัดลอกไปพร้อมกัน
await api(ADMIN, 'POST', '/holidays', { from: '2099-05-01', name: `e2e วันแรงงาน ${sfx}` });
let hs = (await api(ADMIN, 'GET', '/holidays?year=2099')).body.items;
const LD = hs.find((h) => h.date === '2099-05-01'), SK = hs.find((h) => h.date === '2099-04-13');
check('วันแรงงาน = 2 แรง · สงกรานต์ = 1 แรง (ค่าเริ่ม)', LD?.payMultiplier === 2 && SK?.payMultiplier === 1, { LD, SK });
r = await api(ADMIN, 'PATCH', `/holidays/${SK.id}`, { name: SK.name, payMultiplier: 1.5 });
check('ตั้ง 1.5 แรง', r.status === 200 && r.body.payMultiplier === 1.5, r.body);
check('4 แรง / 1.3 แรง = ไม่รับ', (await api(ADMIN, 'PATCH', `/holidays/${SK.id}`, { name: SK.name, payMultiplier: 4 })).status === 400 && (await api(ADMIN, 'PATCH', `/holidays/${SK.id}`, { name: SK.name, payMultiplier: 1.3 })).status === 400);
r = await api(ADMIN, 'PATCH', `/holidays/${SK.id}`, { name: SK.name, note: 'แก้ชื่ออย่างเดียว' });
check('แก้โดยไม่ส่งจำนวนแรง = คงค่าเดิม', r.body.payMultiplier === 1.5, r.body);
r = await api(ADMIN, 'POST', '/holidays/copy', { fromYear: 2099, toYear: 2001 });
hs = (await api(ADMIN, 'GET', '/holidays?year=2001')).body.items;
check('คัดลอกไปพร้อมจำนวนแรง', hs.find((h) => h.date === '2001-05-01')?.payMultiplier === 2 && hs.find((h) => h.date === '2001-04-13')?.payMultiplier === 1.5, hs.map((h) => [h.date, h.payMultiplier]));

// เก็บกวาด
await api(ADMIN, 'POST', `/leaves/${Llong}/cancel`, { note: 'ข้อมูลทดสอบ e2e' });
for (const y of [2001, 2098, 2099, Number(WY)])
  for (const h of (await api(ADMIN, 'GET', `/holidays?year=${y}`)).body.items) if (/^e2e/.test(h.name)) await api(ADMIN, 'DELETE', `/holidays/${h.id}`, { reason: 'เก็บกวาดข้อมูลทดสอบ e2e' });
let left = 0;
for (const y of [2098, 2099, Number(WY)]) left += (await api(ADMIN, 'GET', `/holidays?year=${y}`)).body.items.filter((x) => /^e2e/.test(x.name)).length;
check('ลบวันหยุดทดสอบหมดแล้ว', left === 0, left);
await api(ADMIN, 'PATCH', `/employees/${E.id}`, { status: 'resigned', resignedOn: bkkToday, resignReason: 'ข้อมูลทดสอบ e2e' });
await api(ADMIN, 'PATCH', `/departments/${dept.id}`, { active: false });

console.log(`\nผ่าน ${pass} ไม่ผ่าน ${fail}`);
process.exit(fail ? 1 : 0);
