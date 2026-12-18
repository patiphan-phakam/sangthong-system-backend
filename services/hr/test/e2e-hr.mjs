// e2e ของ hr (ลงเวลา) — ยิง API จริงของ service ที่เปิดอยู่ (DB ทดสอบเท่านั้น)
//   HR_URL=http://127.0.0.1:5100 CORE_JWT_SECRET=... node test/e2e-hr.mjs
// ผู้ใช้ทดสอบ: admin = มี hr_admin (HR_ROLES), พนักงาน 2 คนสร้างใหม่ทุกรอบ (ชื่อสุ่ม)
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

const sfx = randomBytes(3).toString('hex');
const u1 = `e2e_emp_${sfx}`, u2 = `e2e_emp2_${sfx}`;
const SITE = { lat: 14.5289, lng: 100.9101 };
const NEAR = { lat: 14.5290, lng: 100.9102, accuracy: 8 }; // ~15 ม.
const FAR = { lat: 14.5320, lng: 100.9101, accuracy: 8 }; // ~345 ม.
const PHOTO = 'data:image/jpeg;base64,' + Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(200)]).toString('base64');
const dev1 = 'dev1' + randomBytes(12).toString('hex');
const devA = 'devA' + randomBytes(12).toString('hex');

// จุดลงเวลา (สร้างใหม่ทุกรอบ แล้วตั้งให้พนักงานทดสอบ — ไม่เปลี่ยนค่าเริ่มของระบบ)
const site = await api(ADMIN, 'POST', '/sites', { name: `จุดทดสอบ ${sfx}`, ...SITE, radiusM: 50 });
check('สร้างจุดลงเวลา', site.status === 201, site.body);
check('รัศมีผิด = ไม่รับ', (await api(ADMIN, 'POST', '/sites', { name: 'x' + sfx, ...SITE, radiusM: 1 })).status === 400);
check('ไม่ใช่ admin สร้างจุดไม่ได้', (await api(u1, 'POST', '/sites', { name: 'y' + sfx, ...SITE })).status === 403);

const e1 = await api(ADMIN, 'POST', '/employees', { coreUserId: randomUUID(), username: u1, displayName: 'พนักงานทดสอบ 1' });
const e2 = await api(ADMIN, 'POST', '/employees', { coreUserId: randomUUID(), username: u2, displayName: 'พนักงานทดสอบ 2' });
check('เพิ่มพนักงาน', e1.status === 201 && e2.status === 201, [e1.body, e2.body]);
check('เพิ่มซ้ำไม่ได้', (await api(ADMIN, 'POST', '/employees', { coreUserId: randomUUID(), username: u1.toUpperCase(), displayName: 'x' })).status === 400);
for (const e of [e1, e2]) await api(ADMIN, 'PATCH', `/employees/${e.body.id}`, { siteId: site.body.id });
// admin ต้องมีทะเบียนพนักงาน + เครื่อง เพื่อทดสอบลงแทน
let adminEmp = (await api(ADMIN, 'GET', '/employees')).body.find((e) => e.username === ADMIN);
if (!adminEmp) adminEmp = (await api(ADMIN, 'POST', '/employees', { coreUserId: randomUUID(), username: ADMIN, displayName: ADMIN })).body;
await api(ADMIN, 'PATCH', `/employees/${adminEmp.id}`, { siteId: site.body.id });

// ข้อมูลส่วนตัว: คนทั่วไปไม่เห็นเลขประกันสังคม
await api(ADMIN, 'PATCH', `/employees/${e1.body.id}`, { socialSecurityNo: '1234567890123', shirtSize: 'L' });
const pub = (await api(u2, 'GET', '/employees')).body.find((e) => e.username === u1);
check('คนทั่วไปไม่เห็นข้อมูลส่วนตัว', pub && pub.socialSecurityNo === undefined, pub);
check('เลขประกันสังคมผิดรูปแบบ = ไม่รับ', (await api(ADMIN, 'PATCH', `/employees/${e1.body.id}`, { socialSecurityNo: '12' })).status === 400);

// เครื่อง
const punchIn = (user, extra = {}) => api(user, 'POST', '/punch', { kind: 'in', ...NEAR, deviceKey: dev1, photo: PHOTO, ...extra });
let r = await punchIn(u1);
check('ยังไม่ผูกเครื่อง = ไม่รับ', r.status === 403 && r.body.code === 'DEVICE', r.body);
check('ขอผูกเครื่อง', (await api(u1, 'POST', '/devices/request', { deviceKey: dev1, label: 'e2e phone' })).body.status === 'pending');
check('ขอซ้ำ = ยังรอ', (await api(u1, 'POST', '/devices/request', { deviceKey: dev1 })).body.status === 'pending');
r = await punchIn(u1);
check('เครื่องรออนุมัติ = ไม่รับ', r.status === 403 && r.body.code === 'DEVICE', r.body);
const pend = (await api(ADMIN, 'GET', '/devices?status=pending')).body.find((d) => d.employee.username === u1);
check('admin เห็นเครื่องรออนุมัติ', !!pend);
check('พนักงานทั่วไปอนุมัติเครื่องไม่ได้', (await api(u2, 'POST', `/devices/${pend.id}/approve`)).status === 403);
check('อนุมัติเครื่อง', (await api(ADMIN, 'POST', `/devices/${pend.id}/approve`)).body.status === 'active');

// เช็กพิกัด / รูป / ลำดับ
r = await punchIn(u1, FAR);
check('นอกรัศมี = ไม่รับ', r.status === 403 && r.body.code === 'GEO', r.body);
r = await punchIn(u1, { lat: null, lng: null });
check('ไม่มีพิกัด = ไม่รับ', r.status === 403 && r.body.code === 'GEO', r.body);
r = await punchIn(u1, { accuracy: 900 });
check('GPS ไม่แม่น = ไม่รับ', r.status === 403 && r.body.code === 'GEO', r.body);
r = await punchIn(u1, { photo: 'data:image/jpeg;base64,aGVsbG8=' });
check('ไม่มีรูปจริง = ไม่รับ', r.status === 403 && r.body.code === 'PHOTO', r.body);
r = await api(u1, 'POST', '/punch', { kind: 'out', ...NEAR, deviceKey: dev1, photo: PHOTO });
check('ยังไม่เข้า ลงออกไม่ได้', r.status === 403 && r.body.code === 'SEQUENCE', r.body);
r = await punchIn(u1);
check('ลงเข้าในรัศมี', r.status === 201 && r.body.distanceM <= 50 && r.body.next.includes('out'), r.body);
const punchId = r.body.id;
check('ลงเข้าซ้ำไม่ได้', (await punchIn(u1)).status === 403);
check('เริ่มพัก', (await api(u1, 'POST', '/punch', { kind: 'break_start', ...NEAR, deviceKey: dev1, photo: PHOTO })).status === 201);
check('จบพัก', (await api(u1, 'POST', '/punch', { kind: 'break_end', ...NEAR, deviceKey: dev1, photo: PHOTO })).status === 201);
const today = (await api(u1, 'GET', `/me/today?deviceKey=${dev1}`)).body;
check('วันนี้ของฉัน: 3 รายการ, เครื่อง active, ปุ่มถัดไป', today.punches.length === 3 && today.device.status === 'active' && today.next.join() === 'break_start,out', today);

// รูป: เจ้าของดูได้, คนอื่นไม่ได้, admin ได้
const ph = async (user) => (await fetch(`${BASE}/punches/${punchId}/photo`, { headers: { authorization: `Bearer ${tok(user)}` } })).status;
check('รูป: ตัวเองดูได้ / คนอื่นไม่ได้ / HR ได้', (await ph(u1)) === 200 && (await ph(u2)) === 403 && (await ph(ADMIN)) === 200);

// ลงแทน (H-03): admin ใช้เครื่องตัวเอง (ต้องผูกแล้ว)
await api(ADMIN, 'POST', '/devices/request', { deviceKey: devA, label: 'admin phone' });
const ad = (await api(ADMIN, 'GET', '/devices?status=pending')).body.find((d) => d.employee.username === ADMIN);
check('อนุมัติเครื่องตัวเองไม่ได้', (await api(ADMIN, 'POST', `/devices/${ad.id}/approve`)).status === 400);
// ให้ผู้มีสิทธิ์อีกคน (jack ใน HR_ROLES) อนุมัติ
const jack = process.env.HR_E2E_APPROVER || 'jack';
check('ผู้มีสิทธิ์อีกคนอนุมัติเครื่อง admin', (await api(jack, 'POST', `/devices/${ad.id}/approve`)).body.status === 'active');
check('พนักงานทั่วไปลงแทนไม่ได้', (await api(u1, 'POST', '/punch/proxy', { employeeId: e2.body.id, kind: 'in', ...NEAR, deviceKey: dev1, photo: PHOTO })).status === 403);
r = await api(ADMIN, 'POST', '/punch/proxy', { employeeId: e2.body.id, kind: 'in', ...FAR, deviceKey: devA, photo: PHOTO });
check('ลงแทนนอกรัศมี = ไม่รับ', r.status === 403 && r.body.code === 'GEO', r.body);
r = await api(ADMIN, 'POST', '/punch/proxy', { employeeId: e2.body.id, kind: 'in', ...NEAR, deviceKey: devA, photo: PHOTO, note: 'ลืมมือถือ' });
check('ลงแทน', r.status === 201, r.body);

// ขอแก้เวลา: ขอเอง → คนอื่นอนุมัติ → มีรายการ correction
const yday = new Date(Date.now() + 7 * 3600e3 - 86400e3).toISOString().slice(0, 10);
check('ขอแก้เวลาไม่มีเหตุผลไม่ได้', (await api(u1, 'POST', '/corrections', { date: yday, kind: 'in', time: '07:35' })).status === 400);
check('ขอเวลาอนาคตไม่ได้', (await api(u1, 'POST', '/corrections', { date: '2999-01-01', kind: 'in', time: '07:35', reason: 'x' })).status === 400);
const c1 = await api(u1, 'POST', '/corrections', { date: yday, kind: 'in', time: '07:35', reason: 'ลืมลงเวลาเข้า' });
check('ขอแก้เวลา', c1.status === 201, c1.body);
check('พนักงานเห็นคำขอของตัวเองเท่านั้น', (await api(u2, 'GET', '/corrections')).body.every((c) => c.employee.username === u2));
check('พนักงานทั่วไปอนุมัติไม่ได้', (await api(u2, 'POST', `/corrections/${c1.body.id}/approve`)).status === 403);
r = await api(ADMIN, 'POST', `/corrections/${c1.body.id}/approve`, {});
check('อนุมัติคำขอแก้เวลา → เพิ่มรายการลงเวลา', r.status === 201 && !!r.body.punchId, r.body);
check('อนุมัติซ้ำไม่ได้', (await api(ADMIN, 'POST', `/corrections/${c1.body.id}/approve`)).status === 400);
const c2 = await api(u1, 'POST', '/corrections', { date: yday, kind: 'out', time: '17:10', reason: 'ลืมลงออก' });
check('ไม่อนุมัติต้องมีเหตุผล', (await api(ADMIN, 'POST', `/corrections/${c2.body.id}/reject`, {})).status === 400);
check('ไม่อนุมัติ', (await api(ADMIN, 'POST', `/corrections/${c2.body.id}/reject`, { note: 'ไม่มีหลักฐาน' })).body.status === 'rejected');

// ภาพรวม/ประวัติ/ส่งออก
const day = (await api(ADMIN, 'GET', '/attendance/day')).body;
const row1 = day.rows?.find((x) => x.employee.username === u1);
check('ภาพรวมวันนี้มีพนักงานทดสอบ', !!row1 && row1.punches.length === 3, day.totals);
check('พนักงานทั่วไปดูภาพรวมไม่ได้', (await api(u1, 'GET', '/attendance/day')).status === 403);
const hist = (await api(u1, 'GET', '/me/history?days=2')).body;
const yrow = hist.find((h) => h.date === yday);
check('ประวัติเมื่อวาน: เข้า 07:35 จากคำขอแก้เวลา', yrow && yrow.punches.length === 1 && yrow.punches[0].source === 'correction', yrow);
const csv = await fetch(`${BASE}/attendance/export.csv?from=${yday}&to=${yday}`, { headers: { authorization: `Bearer ${tok(ADMIN)}` } });
check('ส่งออก CSV', csv.status === 200 && (await csv.text()).includes(u1));

// ลาออก = ปิดเครื่อง + ลงเวลาไม่ได้
await api(ADMIN, 'PATCH', `/employees/${e1.body.id}`, { status: 'resigned', resignedOn: yday, resignReason: 'e2e' });
r = await api(u1, 'POST', '/punch', { kind: 'out', ...NEAR, deviceKey: dev1, photo: PHOTO });
check('ลาออกแล้วลงเวลาไม่ได้', r.status === 403, r.body);

console.log(`\nผ่าน ${pass} ไม่ผ่าน ${fail}`);
process.exit(fail ? 1 : 0);
