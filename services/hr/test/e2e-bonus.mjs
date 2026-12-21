// e2e ของ hr ช่วงที่ 3 โบนัสประจำปี — ยิง API จริงของ service ที่เปิดอยู่ (DB ทดสอบเท่านั้น)
//   HR_URL=http://127.0.0.1:5100 CORE_JWT_SECRET=... node test/e2e-bonus.mjs
// ใช้รอบ 20 วันที่ผ่านมา (ต้องไม่มีรอบโบนัสอื่นทับช่วงนี้ใน DB) · ลบรอบทดสอบตอนจบ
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
  return { status: r.status, body: j, text: t };
}
let pass = 0, fail = 0;
const check = (name, ok, extra) => {
  if (ok) pass++;
  else fail++;
  console.log(`${ok ? '✓' : '✗'} ${name}${ok ? '' : ' → ' + JSON.stringify(extra)}`);
};
const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const addDays = (d, n) => new Date(new Date(`${d}T00:00:00Z`).getTime() + n * 86400e3).toISOString().slice(0, 10);
const FROM = addDays(today, -20), TO = addDays(today, -1);

const sfx = randomBytes(3).toString('hex');
const uE = `e2e_bn_${sfx}`, uN = `e2e_bnnew_${sfx}`;
const mk = async (u, name) => (await api(ADMIN, 'POST', '/employees', { coreUserId: randomUUID(), username: u, displayName: name })).body;
const E = await mk(uE, 'โบนัสทดสอบ'), N = await mk(uN, 'พนักงานใหม่ทดสอบ');
await api(ADMIN, 'PATCH', `/employees/${E.id}`, { startDate: addDays(today, -800) });
await api(ADMIN, 'PATCH', `/employees/${N.id}`, { startDate: addDays(today, -60) });
check('เตรียมพนักงาน', E.id && N.id, { E, N });

// วันทำงานจริงในช่วง (ทุกวันไม่มีลงเวลา = ขาด)
const att = (await api(ADMIN, 'GET', `/attendance?from=${FROM}&to=${TO}&employeeId=${E.id}`)).body;
const work = (Array.isArray(att) ? att : att.rows || []).filter((r) => !['off', 'holiday'].includes(r.status)).map((r) => r.date).sort();
check('มีวันทำงานในช่วง ≥ 3', work.length >= 3, att);
const A = work[0], B = work[1];

// ลาพักร้อน วัน A + ลาป่วยครึ่งวัน วัน B — อยู่ในสิทธิ์ลารวม 6 วัน (VAL-0023) จึงไม่หักจากการลา (B ไม่ลงเวลา = ขาด หักอยู่แล้ว) · ใบเตือน 1 ใบ
const T = Object.fromEntries((await api(ADMIN, 'GET', '/leave-types')).body.map((t) => [t.code, t]));
check('ลาทุกประเภทอยู่ในสิทธิ์ลารวม (ค่าเริ่ม VAL-0023)', Object.values(T).every((t) => t.inPool === true), Object.values(T).map((t) => [t.code, t.inPool]));
for (const [type, unit, d] of [[T.vacation, 'full', A], [T.sick, 'half', B]]) {
  const r = await api(ADMIN, 'POST', '/leaves', { employeeId: E.id, leaveTypeId: type.id, unit, halfPart: unit === 'half' ? 'am' : undefined, startDate: d, endDate: d, reason: 'e2e โบนัส' });
  const ok = r.status === 201 && (await api(ADMIN, 'POST', `/leaves/${r.body.id}/approve`, {})).status === 201;
  check(`ลา ${type.code} ${unit} ${d} อนุมัติแล้ว`, ok, r.body);
}
const W = await api(ADMIN, 'POST', '/warnings', { employeeId: E.id, date: B, level: 'verbal', subject: 'e2e โบนัส' });
check('ออกใบเตือน', W.status === 201, W.body);

// สิทธิ์
check('คนทั่วไปดูรอบโบนัสไม่ได้', (await api(uE, 'GET', '/bonus/rounds')).status === 403);
check('คนทั่วไปสร้างรอบไม่ได้', (await api(uE, 'POST', '/bonus/rounds', { name: 'x', periodFrom: FROM, periodTo: TO, payDate: today })).status === 403);

// สร้างรอบ
let r = await api(ADMIN, 'POST', '/bonus/rounds', { name: `e2e โบนัส ${sfx}`, periodFrom: TO, periodTo: FROM, payDate: today });
check('วันเริ่มหลังวันสิ้นสุด = ไม่รับ', r.status === 400, r.body);
r = await api(ADMIN, 'POST', '/bonus/rounds', { name: `e2e โบนัส ${sfx}`, periodFrom: FROM, periodTo: TO, payDate: today });
check('สร้างรอบ (ค่าเริ่ม 360 × 30, ใบเตือนหัก 1 วัน, สิทธิ์ลารวม 6 วัน ครบ 1 ปี)', r.status === 201 && r.body.dailyRate === 360 && r.body.fullDays === 30 && r.body.warningDays === 1 && r.body.poolDays === 6 && r.body.poolRequireYears === 1 && r.body.status === 'draft', r.body);
const RID = r.body.id;
r = await api(ADMIN, 'POST', '/bonus/rounds', { name: `e2e ทับ ${sfx}`, periodFrom: addDays(FROM, 5), periodTo: addDays(TO, 5), payDate: today });
check('ช่วงนับทับรอบอื่น = ไม่รับ', r.status === 400 && /ทับ/.test(r.body.message), r.body);
check('ล็อกก่อนคำนวณไม่ได้', (await api(ADMIN, 'POST', `/bonus/rounds/${RID}/lock`)).status === 400);

// คำนวณ
r = await api(ADMIN, 'POST', `/bonus/rounds/${RID}/calculate`);
check('คำนวณ', r.status === 201 && r.body.round.calculatedAt, r.body);
let le = r.body.lines.find((l) => l.employeeId === E.id), ln = r.body.lines.find((l) => l.employeeId === N.id);
const expDays = work.length - 1 + 1; // วันทำงานทั้งหมด − พักร้อน 1 วัน + ใบเตือน 1 ใบ
check('คนทำงานครบปี: มีสิทธิ์', le?.eligible === true, le);
check(`หัก ${expDays} วัน (ขาด + ลาป่วยครึ่งวันเต็มวัน + ใบเตือน, พักร้อนไม่หัก)`, le?.deductDays === expDays && le.warningCount === 1 && le.deduction === Math.min(10800, expDays * 360), le);
check('ยอด = 10,800 − หัก', le?.amount === Math.max(0, 10800 - expDays * 360) && le.gross === 10800, le);
check('วันพักร้อนไม่อยู่ในรายการหัก · วันลาป่วยอยู่', !le.detail.deductDates.some((d) => d.date === A) && le.detail.deductDates.some((d) => d.date === B), le.detail.deductDates);
check('แสดงพักร้อนคงเหลือ', le.detail.vacationRemaining === 5, le.detail);
check('สิทธิ์ลารวม: ใช้ 1.5 เหลือ 4.5 (จ่ายคืน) · วันลาป่วยหักเพราะขาด ไม่ใช่เพราะลา', le.detail.pool?.used === 1.5 && le.detail.pool.left === 4.5 && le.detail.pool.days === 6 && JSON.stringify(le.detail.deductDates.find((d) => d.date === B)?.reasons) === '["ขาด"]', { pool: le.detail.pool, b: le.detail.deductDates.find((d) => d.date === B) });
check('ไม่ครบปี: ไม่มีสิทธิ์ลารวม เหลือ 0', ln.detail.pool?.eligible === false && ln.detail.pool.left === 0, ln.detail.pool);
check('ทำงานไม่ครบปี: ไม่มีสิทธิ์ ยอด 0', ln?.eligible === false && /ไม่ครบ 1 ปี/.test(ln.reason) && ln.amount === 0, ln);

// ปรับยอด
check('ปรับยอดไม่มีเหตุผล = ไม่รับ', (await api(ADMIN, 'PATCH', `/bonus/lines/${le.id}`, { adjust: 500 })).status === 400);
r = await api(ADMIN, 'PATCH', `/bonus/lines/${le.id}`, { adjust: 500, reason: 'e2e ขยัน' });
check('ปรับ +500', r.status === 200 && r.body.amount === le.base + 500 && r.body.adjust === 500, r.body);
r = await api(ADMIN, 'POST', `/bonus/rounds/${RID}/calculate`);
le = r.body.lines.find((l) => l.employeeId === E.id);
check('คำนวณใหม่ ยอดปรับยังอยู่', le.adjust === 500 && le.amount === le.base + 500, le);

// พนักงานดูของตัวเอง (ประมาณการรอบที่ยังไม่ล็อก)
r = await api(uE, 'GET', '/me/bonus');
const est = r.body.estimates?.find((x) => x.round.id === RID);
check('โบนัสของฉัน: ประมาณการ', r.status === 200 && est?.estimate.deductDays === expDays, r.body);

// CSV
{
  const res = await fetch(`${BASE}/bonus/rounds/${RID}/export.csv`, { headers: { authorization: `Bearer ${tok(ADMIN)}` } });
  const buf = Buffer.from(await res.arrayBuffer());
  check('ส่งออก CSV (UTF-8 BOM)', res.status === 200 && buf[0] === 0xef && buf[1] === 0xbb && buf.toString('utf8').includes('โบนัสทดสอบ'), res.status);
}

// ล็อก
r = await api(ADMIN, 'POST', `/bonus/rounds/${RID}/lock`);
check('ล็อกรอบ', r.status === 201 && r.body.status === 'locked', r.body);
check('ล็อกแล้วปรับยอดไม่ได้', (await api(ADMIN, 'PATCH', `/bonus/lines/${le.id}`, { adjust: 0 })).status === 400);
check('ล็อกแล้วคำนวณใหม่ไม่ได้', (await api(ADMIN, 'POST', `/bonus/rounds/${RID}/calculate`)).status === 400);
check('ล็อกแล้วแก้รอบไม่ได้', (await api(ADMIN, 'PATCH', `/bonus/rounds/${RID}`, { dailyRate: 400 })).status === 400);
check('ล็อกแล้วลบไม่ได้', (await api(ADMIN, 'DELETE', `/bonus/rounds/${RID}`)).status === 400);
r = await api(uE, 'GET', '/me/bonus');
check('โบนัสของฉัน: ยอดจริงของรอบที่ล็อก', r.body.rounds?.some((x) => x.round.id === RID && x.line.amount === le.amount), r.body);
check('คนอื่นไม่เห็นยอดของ E', !(await api(uN, 'GET', '/me/bonus')).body.rounds?.some((x) => x.line.employeeId === E.id));
r = await api(ADMIN, 'GET', '/bonus/rounds');
const row = r.body.rows.find((x) => x.id === RID);
check('รายการรอบ: รวมยอด/จำนวนคน', row && row.people >= 2 && row.total >= le.amount, row);

// เปิดรอบ → แก้อัตรา = ล้างผล → ลบ
check('เปิดรอบไม่มีเหตุผล = ไม่รับ', (await api(ADMIN, 'POST', `/bonus/rounds/${RID}/reopen`, {})).status === 400);
r = await api(ADMIN, 'POST', `/bonus/rounds/${RID}/reopen`, { reason: 'e2e' });
check('เปิดรอบกลับมาแก้', r.status === 201 && r.body.status === 'draft', r.body);
r = await api(ADMIN, 'PATCH', `/bonus/rounds/${RID}`, { dailyRate: 400 });
check('แก้อัตรา = ล้างผลคำนวณ', r.status === 200 && r.body.calculatedAt === null && (await api(ADMIN, 'GET', `/bonus/rounds/${RID}`)).body.lines.length === 0, r.body);
r = await api(ADMIN, 'POST', `/bonus/rounds/${RID}/calculate`);
le = r.body.lines.find((l) => l.employeeId === E.id);
check('อัตรา 400 → เต็ม 12,000', le.gross === 12000 && le.adjust === 0, le);
check('ประวัติรอบมีบันทึก', (await api(ADMIN, 'GET', `/bonus/rounds/${RID}`)).body.history.length >= 6);
// วันเริ่มใช้ลงเวลา (attendanceStart): ก่อนวันนั้นไม่นับขาด → คิดใหม่ขาด 0 · คืนค่าเดิมตอนจบ
const S0 = (await api(ADMIN, 'GET', '/settings')).body.attendanceStart ?? null;
check('ตั้งวันเริ่มใช้ลงเวลาผิดรูป = ไม่รับ', (await api(ADMIN, 'PUT', '/settings', { attendanceStart: '1/1/2570' })).status === 400);
r = await api(ADMIN, 'PUT', '/settings', { attendanceStart: addDays(TO, 1) });
check('ตั้งวันเริ่มใช้ลงเวลาหลังช่วงนับ', r.status === 200 && r.body.attendanceStart === addDays(TO, 1), r.body);
r = await api(ADMIN, 'POST', `/bonus/rounds/${RID}/calculate`);
le = r.body.lines.find((l) => l.employeeId === E.id);
check('ก่อนวันเริ่มใช้ลงเวลา ไม่นับขาด (หักแค่ใบเตือน)', le?.absentDays === 0 && le.deductDays === 1, le);
await api(ADMIN, 'PUT', '/settings', { attendanceStart: S0 });
check('คืนค่าวันเริ่มใช้ลงเวลา', (await api(ADMIN, 'GET', '/settings')).body.attendanceStart === S0);
check('ลบรอบ draft', (await api(ADMIN, 'DELETE', `/bonus/rounds/${RID}`)).status === 200);

console.log(`\n${pass} ผ่าน · ${fail} ไม่ผ่าน`);
process.exit(fail ? 1 : 0);
