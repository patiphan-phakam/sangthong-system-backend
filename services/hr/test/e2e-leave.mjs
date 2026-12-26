// e2e ของ hr ช่วงที่ 2 (ลา / ใบเตือน / สรุปสาย-ขาด-ลา) — ยิง API จริงของ service ที่เปิดอยู่ (DB ทดสอบเท่านั้น)
//   HR_URL=http://127.0.0.1:5100 CORE_JWT_SECRET=... node test/e2e-leave.mjs
// ADMIN = มี hr_admin (HR_ROLES) · พนักงาน/แผนกสร้างใหม่ทุกรอบ (ชื่อสุ่ม) · ค่าตั้งขั้นอนุมัติถูกเปลี่ยนชั่วคราวแล้วคืนค่าเดิม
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

// วันทำงาน (จ.–ส.) ถัดไปตามเวลาไทย
const bkkToday = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const addDays = (d, n) => new Date(new Date(`${d}T00:00:00Z`).getTime() + n * 86400e3).toISOString().slice(0, 10);
const nextWorkday = (d) => {
  let x = addDays(d, 1);
  while (new Date(`${x}T00:00:00Z`).getUTCDay() === 0) x = addDays(x, 1);
  return x;
};
const D1 = nextWorkday(addDays(bkkToday, 2)), D2 = nextWorkday(D1), D3 = nextWorkday(D2), D4 = nextWorkday(D3);
const YEAR = Number(D1.slice(0, 4));

const sfx = randomBytes(3).toString('hex');
const uE = `e2e_lv_${sfx}`, uH = `e2e_head_${sfx}`, uX = `e2e_other_${sfx}`, uS = `e2e_step2_${sfx}`;
const mk = async (u, name) => (await api(ADMIN, 'POST', '/employees', { coreUserId: randomUUID(), username: u, displayName: name })).body;
const E = await mk(uE, 'พนักงานลา'), H = await mk(uH, 'หัวหน้าทดสอบ'), X = await mk(uX, 'คนอื่น'), S = await mk(uS, 'ผู้อนุมัติขั้น 2');
const dept = (await api(ADMIN, 'POST', '/departments', { name: `แผนกทดสอบ ${sfx}` })).body;
await api(ADMIN, 'PATCH', `/departments/${dept.id}`, { headEmployeeId: H.id });
for (const e of [E, H]) await api(ADMIN, 'PATCH', `/employees/${e.id}`, { departmentId: dept.id });
check('เตรียมพนักงาน/แผนก', E.id && H.id && X.id && S.id && dept.id, { E, H, dept });

const types = (await api(uE, 'GET', '/leave-types')).body;
const T = Object.fromEntries(types.map((t) => [t.code, t]));
check('ประเภทการลาค่าเริ่ม', T.sick && T.personal && T.vacation && T.unpaid && T.vacation.daysPerYear === '6' && T.vacation.requireYears === 1, types.map((t) => t.code));
const settings0 = (await api(ADMIN, 'GET', '/settings')).body;

// พักร้อนต้องครบ 1 ปี — ยังไม่ตั้งวันเริ่มงาน = ไม่รับ · ตั้งวันเริ่มงานเมื่อ 2 ปีก่อน = ได้ 6 วัน
let r = await api(uE, 'POST', '/leaves', { leaveTypeId: T.vacation.id, unit: 'full', startDate: D1, endDate: D1, reason: 'เที่ยว' });
check('พักร้อน: ไม่มีวันเริ่มงาน = ไม่รับ', r.status === 400 && /วันเริ่มงาน/.test(r.body.message), r.body);
await api(ADMIN, 'PATCH', `/employees/${E.id}`, { startDate: addDays(bkkToday, -800) });
let bal = (await api(uE, 'GET', `/leave-balance?year=${YEAR}`)).body.rows.find((x) => x.leaveType.code === 'vacation');
check('พักร้อนครบปีแล้ว เหลือ 6 วัน', bal.allowance === 6 && bal.remaining === 6, bal);
{
  // ปีพักร้อนนับรอบวันเริ่มงาน (VAL-0017 R15-H11): เริ่มงาน 800 วันก่อน → รอบปัจจุบันเริ่มวันครบรอบล่าสุด
  const st = addDays(bkkToday, -800);
  let k = Number(bkkToday.slice(0, 4)) - Number(st.slice(0, 4));
  if (bkkToday < `${Number(st.slice(0, 4)) + k}${st.slice(4)}`) k -= 1;
  const from = `${Number(st.slice(0, 4)) + k}${st.slice(4)}`;
  check('พักร้อน: ปีนับรอบวันเริ่มงาน', bal.period?.basis === 'anniversary' && bal.period.from === from && bal.year === Number(from.slice(0, 4)), bal.period);
  check('ค่าเริ่มตามกฎหมาย: ลาป่วยได้ค่าจ้าง 30 · ลากิจ 3 วัน', T.sick.paidDaysPerYear === '30' && T.personal.daysPerYear === '3' && T.sick.daysPerYear === null, { sick: T.sick, personal: T.personal });
}

// ยื่นลาป่วยเต็มวัน → ผู้อนุมัติ = หัวหน้าแผนก
r = await api(uE, 'POST', '/leaves', { leaveTypeId: T.sick.id, unit: 'full', startDate: D1, endDate: D1, reason: 'ไม่สบาย' });
check('ยื่นลาป่วย → รอหัวหน้า', r.status === 201 && r.body.approver === uH && r.body.days === 1, r.body);
const L1 = r.body.id;
r = await api(uE, 'POST', '/leaves', { leaveTypeId: T.personal.id, unit: 'half', halfPart: 'am', startDate: D1, reason: 'ซ้อน' });
check('ใบลาซ้อนช่วงเดิม = ไม่รับ', r.status === 400 && /ซ้อน/.test(r.body.message), r.body);
r = await api(uE, 'POST', '/leaves', { leaveTypeId: T.maternity.id, unit: 'half', halfPart: 'am', startDate: D2, reason: 'x' });
check('หน่วยที่ประเภทไม่รองรับ = ไม่รับ', r.status === 400, r.body);
r = await api(uE, 'POST', '/leaves', { leaveTypeId: T.sick.id, unit: 'full', startDate: addDays(bkkToday, -40), endDate: addDays(bkkToday, -40), reason: 'ย้อน' });
check('ขอเองย้อนหลังเกินกำหนด = ไม่รับ', r.status === 400, r.body);

const q = (await api(uH, 'GET', '/leaves?scope=approve')).body;
check('หัวหน้าเห็นใบที่รอตัวเอง', q.some((x) => x.id === L1 && x.canDecide), q.map((x) => x.id));
check('คนอื่นไม่เห็นใบรออนุมัติของคนอื่น', !(await api(uX, 'GET', '/leaves?scope=approve')).body.some((x) => x.id === L1));
check('อนุมัติใบของตัวเองไม่ได้', (await api(uE, 'POST', `/leaves/${L1}/approve`, {})).status === 400);
check('คนที่ไม่ใช่ผู้อนุมัติ อนุมัติไม่ได้', (await api(uX, 'POST', `/leaves/${L1}/approve`, {})).status === 403);
check('ไม่อนุมัติต้องมีเหตุผล', (await api(uH, 'POST', `/leaves/${L1}/reject`, {})).status === 400);
r = await api(uH, 'POST', `/leaves/${L1}/approve`, { note: 'หายไวๆ' });
check('หัวหน้าอนุมัติ', r.status === 201 && r.body.status === 'approved', r.body);
check('อนุมัติซ้ำไม่ได้', (await api(uH, 'POST', `/leaves/${L1}/approve`, {})).status === 400);

// วันที่ลาอนุมัติแล้ว = "ลา" ในภาพรวม
let day = (await api(ADMIN, 'GET', `/attendance/day?date=${D1}&departmentId=${dept.id}`)).body;
let rowE = day.rows.find((x) => x.employee.username === uE);
check('ภาพรวมวันลา: สถานะ ลา', rowE?.status === 'leave' && rowE.leaves[0] === 'ลาป่วย', rowE);

// ลารายชั่วโมง → ยกเลิกเองตอนยังรอ
r = await api(uE, 'POST', '/leaves', { leaveTypeId: T.personal.id, unit: 'hour', startDate: D2, startTime: '07:40', endTime: '09:40', reason: 'ไปธนาคาร' });
check('ลารายชั่วโมง 2 ชม. = 0.25 วัน', r.status === 201 && r.body.days === 0.25, r.body);
day = (await api(ADMIN, 'GET', `/attendance/day?date=${D2}&departmentId=${dept.id}`)).body;
check('ใบรออนุมัติรายชั่วโมงแสดงในวันนั้น', day.rows.find((x) => x.employee.username === uE)?.leaves[0]?.includes('รออนุมัติ'), day.rows);
check('คนอื่นยกเลิกใบของเราไม่ได้', (await api(uX, 'POST', `/leaves/${r.body.id}/cancel`, {})).status === 403);
check('ยกเลิกใบที่ยังรอได้เอง', (await api(uE, 'POST', `/leaves/${r.body.id}/cancel`, {})).body.status === 'cancelled');

// สิทธิ์รายคน: ลาป่วยปีนี้ 1 วัน (ใช้ไปแล้ว 1) → ขอเพิ่มไม่ได้ → ล้างค่า
check('ตั้งสิทธิ์รายคนต้องมีเหตุผล', (await api(ADMIN, 'PUT', '/leave-entitlements', { employeeId: E.id, leaveTypeId: T.sick.id, year: YEAR, days: 1 })).status === 400);
check('พนักงานตั้งสิทธิ์เองไม่ได้', (await api(uE, 'PUT', '/leave-entitlements', { employeeId: E.id, leaveTypeId: T.sick.id, year: YEAR, days: 9, reason: 'x' })).status === 403);
await api(ADMIN, 'PUT', '/leave-entitlements', { employeeId: E.id, leaveTypeId: T.sick.id, year: YEAR, days: 1, reason: 'ทดสอบ' });
r = await api(uE, 'POST', '/leaves', { leaveTypeId: T.sick.id, unit: 'full', startDate: D3, endDate: D3, reason: 'ป่วยอีก' });
check('สิทธิ์หมด = ไม่รับ', r.status === 400 && /เหลือ/.test(r.body.message), r.body);
await api(ADMIN, 'PUT', '/leave-entitlements', { employeeId: E.id, leaveTypeId: T.sick.id, year: YEAR, days: null, reason: 'ล้าง' });
bal = (await api(ADMIN, 'GET', `/leave-balance?employeeId=${E.id}&year=${YEAR}`)).body.rows.find((x) => x.leaveType.code === 'sick');
check('ล้างสิทธิ์รายคน → ไม่จำกัด ใช้ไป 1', bal.allowance === null && bal.used === 1, bal);
check('คนอื่นดูยอดวันลาของเราไม่ได้', (await api(uX, 'GET', `/leave-balance?employeeId=${E.id}`)).status === 403);

// หัวหน้าลาเอง → fallback (R15-H12)
r = await api(uH, 'POST', '/leaves', { leaveTypeId: T.personal.id, unit: 'full', startDate: D1, endDate: D1, reason: 'ธุระ' });
check('หัวหน้าลาเอง → รอ fallback', r.status === 201 && r.body.approver === (settings0.leaveApproval.fallback === uH ? null : settings0.leaveApproval.fallback), r.body);
await api(ADMIN, 'POST', `/leaves/${r.body.id}/cancel`, { note: 'e2e' });

// 2 ขั้น: หัวหน้า → คนที่ระบุ
check('ตั้งขั้นอนุมัติเป็นคนที่ไม่มีอยู่ = ไม่รับ', (await api(ADMIN, 'PUT', '/settings', { leaveApproval: { steps: [{ kind: 'head' }, { kind: 'user', username: 'nobody_' + sfx }], fallback: null } })).status === 400);
// fallback ไม่เกี่ยวกับข้อนี้ — ตั้งว่าง (ค่าเริ่ม jack อาจยังไม่เป็นพนักงานใน DB ใหม่ เช่น CI → ระบบไม่รับ)
r = await api(ADMIN, 'PUT', '/settings', { leaveApproval: { steps: [{ kind: 'head' }, { kind: 'user', username: uS }], fallback: null } });
check('ตั้ง 2 ขั้น', r.status === 200, r.body);
try {
  r = await api(uE, 'POST', '/leaves', { leaveTypeId: T.sick.id, unit: 'half', halfPart: 'pm', startDate: D4, reason: 'หาหมอ' });
  const L3 = r.body.id;
  r = await api(uH, 'POST', `/leaves/${L3}/approve`, {});
  check('ขั้น 1 อนุมัติ → รอขั้น 2', r.body.status === 'pending' && r.body.currentApprover === uS, r.body);
  check('หัวหน้าอนุมัติขั้น 2 แทนไม่ได้', (await api(uH, 'POST', `/leaves/${L3}/approve`, {})).status === 403);
  r = await api(uS, 'POST', `/leaves/${L3}/approve`, {});
  check('ขั้น 2 อนุมัติ → อนุมัติแล้ว', r.body.status === 'approved', r.body);
  const mine = (await api(uE, 'GET', '/leaves')).body.find((x) => x.id === L3);
  check('ประวัติอนุมัติครบ 3 รายการ', mine.actions.map((x) => x.action).join(',') === 'submit,approve,approve', mine.actions);
} finally {
  // คืนค่าเดิม — ถ้า fallback เดิมยังไม่เป็นพนักงาน (DB ใหม่ เช่น CI) ระบบไม่รับ → คืนขั้นเดิมโดยไม่มี fallback
  const back = await api(ADMIN, 'PUT', '/settings', { leaveApproval: settings0.leaveApproval });
  if (back.status !== 200) await api(ADMIN, 'PUT', '/settings', { leaveApproval: { ...settings0.leaveApproval, fallback: null } });
}

// ยกเลิกใบที่อนุมัติแล้ว: พนักงานทำเองไม่ได้ · HR ยกเลิกได้พร้อมเหตุผล → วันนั้นไม่เป็น "ลา" แล้ว
check('ยกเลิกใบอนุมัติแล้วเองไม่ได้', (await api(uE, 'POST', `/leaves/${L1}/cancel`, {})).status === 403);
check('HR ยกเลิกต้องมีเหตุผล', (await api(ADMIN, 'POST', `/leaves/${L1}/cancel`, {})).status === 400);
check('HR ยกเลิกใบอนุมัติแล้ว', (await api(ADMIN, 'POST', `/leaves/${L1}/cancel`, { note: 'มาทำงานได้' })).body.status === 'cancelled');
day = (await api(ADMIN, 'GET', `/attendance/day?date=${D1}&departmentId=${dept.id}`)).body;
check('หลังยกเลิก วันนั้นไม่ใช่วันลา', day.rows.find((x) => x.employee.username === uE)?.status === 'not_yet', day.rows);

// HR ลาแทน (ป่วยกะทันหัน)
r = await api(ADMIN, 'POST', '/leaves', { employeeId: E.id, leaveTypeId: T.sick.id, unit: 'full', startDate: D3, endDate: D3, reason: 'โทรแจ้งป่วย' });
check('HR ยื่นลาแทน', r.status === 201 && r.body.requestedBy === ADMIN, r.body);
check('พนักงานยื่นแทนคนอื่นไม่ได้', (await api(uX, 'POST', '/leaves', { employeeId: E.id, leaveTypeId: T.sick.id, unit: 'full', startDate: D4, reason: 'x' })).status === 403);
await api(uH, 'POST', `/leaves/${r.body.id}/approve`, {});

// สรุปรายงาน
const sum = (await api(ADMIN, 'GET', `/attendance/summary?from=${D1}&to=${D4}&departmentId=${dept.id}`)).body;
const sE = sum.rows.find((x) => x.employee.username === uE);
check('สรุปช่วง: วันลาป่วย 1.5 (เต็มวัน + ครึ่งบ่าย)', sE && sE.leaveDays === 1.5 && sE.leaveByType['ลาป่วย'] === 1.5 && sum.lateBucketMinutes >= 0, sE);
check('พนักงานดูสรุปไม่ได้', (await api(uX, 'GET', `/attendance/summary?from=${D1}&to=${D4}`)).status === 403);

// ปฏิทินการลาบริษัท — ทุกคนเห็นใครลาวันไหน แต่เหตุผล/ประวัติเห็นเฉพาะผู้จัดการ/เจ้าของ/ผู้อนุมัติ
const cA = (await api(ADMIN, 'GET', `/leave-calendar?from=${D1}&to=${D4}&departmentId=${dept.id}&pending=0`)).body;
const LC = cA.leaves?.find((l) => l.employee.username === uE && l.reason === 'โทรแจ้งป่วย');
check('ปฏิทิน: HR เห็นเหตุผล / pending=0 ไม่มีใบรอ', cA.detail === true && LC && LC.actions.length >= 2 && cA.leaves.every((l) => l.status === 'approved'), cA);
const cx = (await api(uX, 'GET', `/leave-calendar?from=${D1}&to=${D4}&departmentId=${dept.id}`)).body.leaves?.find((l) => l.id === LC?.id);
check('ปฏิทิน: คนอื่นเห็นว่าใครลา วันไหน', cx && cx.employee.username === uE && cx.dates.length > 0 && cx.status === 'approved', cx);
check('ปฏิทิน: คนอื่นไม่เห็นเหตุผล/ประวัติ', cx && cx.reason === null && cx.actions.length === 0, cx);
const cE = (await api(uE, 'GET', `/leave-calendar?from=${D1}&to=${D4}`)).body.leaves.find((l) => l.id === LC?.id);
check('ปฏิทิน: เจ้าของเห็นเหตุผล', cE && cE.reason === 'โทรแจ้งป่วย', cE);
check('ปฏิทิน: ช่วงเกิน 62 วัน = ไม่รับ', (await api(uX, 'GET', `/leave-calendar?from=${D1}&to=${addDays(D1, 70)}`)).status === 400);

// ใบเตือน
r = await api(ADMIN, 'POST', '/warnings', { employeeId: E.id, level: 'written', subject: 'มาสายบ่อย', detail: 'ทดสอบ e2e' });
check('ออกใบเตือน', r.status === 201, r.body);
const W = r.body.id;
check('พนักงานออกใบเตือนไม่ได้', (await api(uX, 'POST', '/warnings', { employeeId: E.id, level: 'verbal', subject: 'x' })).status === 403);
check('ระดับผิด = ไม่รับ', (await api(ADMIN, 'POST', '/warnings', { employeeId: E.id, level: 'xx', subject: 'x' })).status === 400);
check('พนักงานเห็นใบเตือนของตัวเอง', (await api(uE, 'GET', '/me/warnings')).body.some((w) => w.id === W));
check('ยกเลิกใบเตือนต้องมีเหตุผล', (await api(ADMIN, 'POST', `/warnings/${W}/void`, {})).status === 400);
check('ยกเลิกใบเตือน', (await api(ADMIN, 'POST', `/warnings/${W}/void`, { reason: 'ออกผิดคน' })).body.voidedBy === ADMIN);
check('ยกเลิกซ้ำไม่ได้', (await api(ADMIN, 'POST', `/warnings/${W}/void`, { reason: 'x' })).status === 400);

// เก็บกวาด: พนักงานทดสอบ = ลาออก
for (const e of [E, H, X, S]) await api(ADMIN, 'PATCH', `/employees/${e.id}`, { status: 'resigned', resignedOn: bkkToday, resignReason: 'ข้อมูลทดสอบ e2e' });
await api(ADMIN, 'PATCH', `/departments/${dept.id}`, { active: false });

console.log(`\nผ่าน ${pass} ไม่ผ่าน ${fail}`);
process.exit(fail ? 1 : 0);
