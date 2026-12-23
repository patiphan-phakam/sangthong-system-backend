// e2e ของ hr ช่วงที่ 5 เงินเดือน — ยิง API จริงของ service ที่เปิดอยู่ (DB ทดสอบเท่านั้น)
//   HR_URL=http://127.0.0.1:5100 CORE_JWT_SECRET=... node test/e2e-pay.mjs
// ผู้ใช้: PAY_E2E_MANAGER (hr.pay.manage + hr.admin, ค่าเริ่ม HR_E2E_ADMIN/dev_tester) · PAY_E2E_APPROVER (hr.pay.approve, ค่าเริ่ม jack) — ต้องเป็นคนละคน
// ใช้รอบ 1 ของเดือนเมื่อ 3 เดือนก่อน (ต้องยังไม่มีรอบนี้) · ตั้ง attendanceStart ชั่วคราวให้รอบอยู่ก่อนเปิดใช้ลงเวลา แล้วคืนค่า · ลบรอบตอนจบ
import { createHmac, randomBytes, randomUUID } from 'node:crypto';

const BASE = (process.env.HR_URL || 'http://127.0.0.1:5100') + '/api/hr';
const SECRET = process.env.CORE_JWT_SECRET;
const MGR = process.env.PAY_E2E_MANAGER || process.env.HR_E2E_ADMIN || 'dev_tester';
const APR = process.env.PAY_E2E_APPROVER || process.env.HR_E2E_APPROVER || 'jack';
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
  console.log(`${ok ? '✓' : '✗'} ${name}${ok ? '' : ' → ' + JSON.stringify(extra)?.slice(0, 400)}`);
};
const ok2 = (r) => r.status >= 200 && r.status < 300;
const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const addDays = (d, n) => new Date(new Date(`${d}T00:00:00Z`).getTime() + n * 86400e3).toISOString().slice(0, 10);
const monthBack = (k) => {
  const d = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - k);
  return d.toISOString().slice(0, 7);
};

const meM = (await api(MGR, 'GET', '/me')).body, meA = (await api(APR, 'GET', '/me')).body;
check(`${MGR} มี hr.pay.manage`, meM?.permissions?.includes('hr.pay.manage'), meM?.permissions);
check(`${APR} มี hr.pay.approve`, meA?.permissions?.includes('hr.pay.approve'), meA?.permissions);

const sfx = randomBytes(3).toString('hex');
const uM = `e2e_pm_${sfx}`, uD = `e2e_pd_${sfx}`;
const mk = async (u, name) => (await api(MGR, 'POST', '/employees', { coreUserId: randomUUID(), username: u, displayName: name })).body;
const M = await mk(uM, 'เงินเดือนรายเดือนทดสอบ'), Dd = await mk(uD, 'ค่าแรงรายวันทดสอบ');
await api(MGR, 'PATCH', `/employees/${M.id}`, { startDate: addDays(today, -800) });
await api(MGR, 'PATCH', `/employees/${Dd.id}`, { startDate: addDays(today, -800), employmentType: 'daily' });
check('เตรียมพนักงาน 2 คน', M.id && Dd.id, { M, Dd });

// สิทธิ์
check('คนทั่วไปดูข้อมูลเงินเดือนไม่ได้', (await api(uM, 'GET', '/pay/profiles')).status === 403);
check('คนทั่วไปดูรอบเงินเดือนไม่ได้', (await api(uM, 'GET', '/pay/rounds')).status === 403);

// ข้อมูลเงินเดือน
check('ตั้งเงินเดือนต้องมีเหตุผล', (await api(MGR, 'PUT', `/pay/profiles/${M.id}`, { salary: 15000 })).status === 400);
const pM = await api(MGR, 'PUT', `/pay/profiles/${M.id}`, { salary: 15000, reason: 'e2e' });
check('ตั้งเงินเดือน 15,000 (เริ่มต้นรับเงินสด)', ok2(pM) && pM.body.salary === 15000 && pM.body.payMethod === 'cash', pM.body);
check('ตั้งค่าแรงรายวัน 400', ok2(await api(MGR, 'PUT', `/pay/profiles/${Dd.id}`, { dailyWage: 400, ssoEnrolled: false, reason: 'e2e' })));
const prof = (await api(MGR, 'GET', '/pay/profiles')).body;
check('รายการข้อมูลเงินเดือนมีคนทดสอบ', Array.isArray(prof) && prof.some((x) => x.employee.id === M.id && x.profile?.salary === 15000), prof?.length);

// เปลี่ยนบัญชี: อีกคนอนุมัติ
check('เลขบัญชีผิดรูปแบบไม่รับ', (await api(MGR, 'POST', '/pay/bank-changes', { employeeId: M.id, payMethod: 'transfer', bankCode: 'TTB', bankAccountNo: '12ab', bankAccountName: 'x', reason: 'e2e' })).status === 400);
const bc = await api(MGR, 'POST', '/pay/bank-changes', { employeeId: M.id, payMethod: 'transfer', bankCode: 'TTB', bankAccountNo: '123-4-56789-0', bankAccountName: 'นาย ทดสอบ', reason: 'e2e' });
check('ขอเปลี่ยนบัญชี TTB', ok2(bc) && bc.body.bankAccountNo === '1234567890', bc.body);
check('ขอซ้ำตอนยังรอไม่ได้', (await api(MGR, 'POST', '/pay/bank-changes', { employeeId: M.id, payMethod: 'cash', reason: 'e2e' })).status === 400);
if (meM?.permissions?.includes('hr.pay.approve')) check('อนุมัติคำขอของตัวเองไม่ได้', (await api(MGR, 'POST', `/pay/bank-changes/${bc.body.id}/approve`)).status === 400);
check('อีกคนอนุมัติได้', ok2(await api(APR, 'POST', `/pay/bank-changes/${bc.body.id}/approve`)));
const prof2 = (await api(MGR, 'GET', '/pay/profiles')).body.find((x) => x.employee.id === M.id);
check('บัญชีใช้แล้ว (โอน)', prof2?.profile?.payMethod === 'transfer' && prof2.profile.bankAccountNo === '1234567890', prof2?.profile);
check('คำขอที่อนุมัติแล้วตัดสินซ้ำไม่ได้', (await api(APR, 'POST', `/pay/bank-changes/${bc.body.id}/reject`, { note: 'x' })).status === 400);

// เบี้ยขยันครั้งแรก — อนุมัติวันนี้ (รอบในอดีตไม่ได้ — ไม่ย้อนหลัง)
check('คนจัดการ (ไม่มีสิทธิ์อนุมัติ) อนุมัติเบี้ยขยันไม่ได้', meM?.permissions?.includes('hr.pay.approve') || (await api(MGR, 'POST', `/pay/profiles/${M.id}/diligence`, { action: 'approve' })).status === 403);
const dg = await api(APR, 'POST', `/pay/profiles/${M.id}/diligence`, { action: 'approve' });
check('อนุมัติเบี้ยขยันครั้งแรก', ok2(dg) && dg.body.diligenceApprovedOn === today, dg.body);
check('อนุมัติซ้ำไม่ได้', (await api(APR, 'POST', `/pay/profiles/${M.id}/diligence`, { action: 'approve' })).status === 400);

// เบิกล่วงหน้า (พนักงานขอเอง) + เงินกู้ (HR ขอแทน)
const adv = await api(uM, 'POST', '/me/advances', { kind: 'advance', amount: 1000, reason: 'e2e เบิก' });
check('พนักงานขอเบิกล่วงหน้าเอง', ok2(adv) && adv.body.status === 'pending', adv.body);
check('พนักงานอนุมัติเองไม่ได้', (await api(uM, 'POST', `/pay/advances/${adv.body.id}/approve`)).status === 403);
check('ไม่อนุมัติต้องมีเหตุผล', (await api(APR, 'POST', `/pay/advances/${adv.body.id}/reject`, {})).status === 400);
check('พี่แจ็คอนุมัติเบิก', ok2(await api(APR, 'POST', `/pay/advances/${adv.body.id}/approve`)));
check('เงินกู้ต้องมีงวดผ่อน', (await api(MGR, 'POST', '/pay/advances', { employeeId: M.id, kind: 'loan', amount: 3000, reason: 'e2e' })).status === 400);
const loan = await api(MGR, 'POST', '/pay/advances', { employeeId: M.id, kind: 'loan', amount: 3000, installment: 500, reason: 'e2e กู้' });
check('HR ขอกู้แทน', ok2(loan), loan.body);
check('อนุมัติกู้', ok2(await api(APR, 'POST', `/pay/advances/${loan.body.id}/approve`)));
const adv2 = await api(uM, 'POST', '/me/advances', { kind: 'advance', amount: 50, reason: 'ยกเลิก' });
check('ยกเลิกคำขอของตัวเอง', ok2(await api(uM, 'POST', `/me/advances/${adv2.body.id}/cancel`)) && (await api(uM, 'GET', '/me/advances')).body.find((x) => x.id === adv2.body.id)?.status === 'cancelled');

// รอบ: ตั้ง attendanceStart ชั่วคราว = หลังรอบ (ช่วงก่อนเปิดใช้ลงเวลา — ไม่นับขาด)
const S0 = (await api(MGR, 'GET', '/settings')).body;
// เดือนในอดีตที่ยังไม่มีรอบ (รอบที่จ่ายแล้วลบไม่ได้ — e2e รอบก่อนจึงเหลือไว้) เริ่มที่ 3 เดือนก่อน ย้อนไม่เกิน 20 เดือน (พนักงานทดสอบเริ่มงาน 800 วันก่อน)
const used = new Set((await api(MGR, 'GET', '/pay/rounds')).body.rows.map((r) => r.month));
let MONTH = null;
for (let k = 3; k <= 20 && !MONTH; k++) if (!used.has(monthBack(k))) MONTH = monthBack(k);
check('มีเดือนในอดีตที่ยังไม่มีรอบ', MONTH, [...used]);
await api(MGR, 'PUT', '/settings', { attendanceStart: `${MONTH}-16` });
let R;
try {
  check('เดือนผิดรูปแบบไม่รับ', (await api(MGR, 'POST', '/pay/rounds', { month: '2027-13', half: 1 })).status === 400);
  const cr = await api(MGR, 'POST', '/pay/rounds', { month: MONTH, half: 1 });
  R = cr.body;
  check('สร้างรอบ 1 (1–15)', ok2(cr) && R.periodFrom === `${MONTH}-01` && R.periodTo === `${MONTH}-15` && R.payDate <= `${MONTH}-15`, R);
  check('สร้างรอบซ้ำไม่ได้', (await api(MGR, 'POST', '/pay/rounds', { month: MONTH, half: 1 })).status === 400);
  check('ยังไม่คำนวณอนุมัติไม่ได้', (await api(APR, 'POST', `/pay/rounds/${R.id}/approve`)).status === 400);
  const c = await api(MGR, 'POST', `/pay/rounds/${R.id}/calculate`);
  check('คำนวณรอบ', ok2(c), c.body);
  const lm = c.body.lines.find((l) => l.employeeId === M.id), ld = c.body.lines.find((l) => l.employeeId === Dd.id);
  const it = (l, code) => (l?.items || []).find((i) => i.code === code);
  check('รายเดือน: เงินเดือนครึ่งเดือน 7,500 ไม่หักขาด (ก่อนเปิดใช้ลงเวลา)', it(lm, 'salary')?.amount === 7500 && !it(lm, 'absent'), lm?.items);
  check('เบี้ยขยันไม่ย้อนหลัง (อนุมัติหลังรอบ)', !it(lm, 'diligence') && lm.detail.diligence.reason.includes('ยังไม่อนุมัติ'), lm?.detail?.diligence);
  check('หักเบิกล่วงหน้า 1,000 + ผ่อนกู้ 500', it(lm, 'advance')?.amount === 1000 && it(lm, 'loan')?.amount === 500, lm?.items);
  check('รอบ 1 ไม่หักประกันสังคม', !it(lm, 'sso'));
  check('สุทธิ 6,000 · โอนเข้าบัญชี', lm.net === 6000 && lm.payMethod === 'transfer' && lm.bank?.accountNo === '1234567890', { net: lm.net, bank: lm.bank });
  const wd = ld?.items?.find((i) => i.code === 'wage');
  check('รายวัน: ก่อนเปิดใช้ลงเวลานับว่ามา × 400 + เตือน', wd && wd.amount > 0 && wd.amount % 400 === 0 && ld.detail.warnings.some((w) => w.includes('ก่อนเปิดใช้')), ld?.items);
  check('รายวันไม่มีบัญชี = เงินสด', ld.payMethod === 'cash');

  // รายการที่ใส่เอง
  check('ภาษีต้องมีเหตุผล', (await api(MGR, 'POST', `/pay/lines/${lm.id}/items`, { code: 'wht', amount: 200 })).status === 400);
  const wht = await api(MGR, 'POST', `/pay/lines/${lm.id}/items`, { code: 'wht', amount: 200, reason: 'บัญชีคิดให้' });
  check('ใส่ภาษีหัก ณ ที่จ่าย 200', ok2(wht), wht.body);
  const hw = await api(MGR, 'POST', `/pay/lines/${lm.id}/items`, { code: 'holiday_work', amount: 500, reason: 'มาทำวันหยุด อนุมัติแล้ว' });
  check('ใส่มาทำวันหยุด 500', ok2(hw));
  let g = (await api(MGR, 'GET', `/pay/rounds/${R.id}`)).body;
  let l2 = g.lines.find((l) => l.employeeId === M.id);
  check('สุทธิคิดใหม่ = 6,300', l2.net === 6300 && l2.manual.length === 2, { net: l2.net, items: l2.items });
  const c2 = await api(MGR, 'POST', `/pay/rounds/${R.id}/calculate`);
  l2 = c2.body.lines.find((l) => l.employeeId === M.id);
  check('คำนวณใหม่ รายการที่ใส่เองยังอยู่', l2.net === 6300 && l2.manual.length === 2, l2);
  check('ลบรายการได้', ok2(await api(MGR, 'DELETE', `/pay/items/${hw.body.id}`)) && (await api(MGR, 'GET', `/pay/rounds/${R.id}`)).body.lines.find((l) => l.employeeId === M.id).net === 5800);
  check('ไฟล์โอนก่อนอนุมัติไม่ได้', (await api(MGR, 'GET', `/pay/rounds/${R.id}/export/bank`)).status === 400);
  check('ไฟล์ประกันสังคมรอบ 1 ไม่ได้', (await api(MGR, 'GET', `/pay/rounds/${R.id}/export/sso`)).status === 400);
  const sum = await api(MGR, 'GET', `/pay/rounds/${R.id}/export/summary`);
  check('ไฟล์สรุป CSV', sum.status === 200 && sum.text.includes('เงินเดือนรายเดือนทดสอบ'), sum.status);
  check('สลิปยังไม่เห็นก่อนอนุมัติ', !(await api(uM, 'GET', '/me/payslips')).body.some((x) => x.round.id === R.id));

  // อนุมัติ → แก้ไม่ได้ → เปิด → อนุมัติ → จ่ายแล้ว
  check('คนจัดการ (ไม่มีสิทธิ์อนุมัติ) อนุมัติรอบไม่ได้', meM?.permissions?.includes('hr.pay.approve') || (await api(MGR, 'POST', `/pay/rounds/${R.id}/approve`)).status === 403);
  check('อนุมัติรอบ', ok2(await api(APR, 'POST', `/pay/rounds/${R.id}/approve`)));
  check('อนุมัติแล้วคำนวณใหม่ไม่ได้', (await api(MGR, 'POST', `/pay/rounds/${R.id}/calculate`)).status === 400);
  check('อนุมัติแล้วเพิ่มรายการไม่ได้', (await api(MGR, 'POST', `/pay/lines/${lm.id}/items`, { code: 'wht', amount: 1, reason: 'x' })).status === 400);
  check('อนุมัติแล้วลบรอบไม่ได้', (await api(MGR, 'DELETE', `/pay/rounds/${R.id}`)).status === 400);
  const bank = await api(MGR, 'GET', `/pay/rounds/${R.id}/export/bank`);
  const bl = bank.text.replace(/^\ufeff/, '').split('\r\n');
  const rowsB = bl.slice(1).map((r) => r.split(','));
  check('ไฟล์โอนตามแบบ ttb (B–Y: ชื่อ, ยอด, …, O บัญชี, P "011: ttb Bank", Y OUR)', bank.status === 200 && bl[0].startsWith('"Payee Name","Amount"') && rowsB.every((c) => c.length === 24) && rowsB.some((c) => c[0] === '"นาย ทดสอบ"' && c[1] === '5800.00' && c[13] === '="1234567890"' && c[14] === '"011: ttb Bank"' && c[23] === '"OUR"'), bl.slice(0, 3));
  const cash = await api(MGR, 'GET', `/pay/rounds/${R.id}/export/cash`);
  check('รายชื่อรับเงินสดมีคนรายวัน', cash.status === 200 && cash.text.includes('ค่าแรงรายวันทดสอบ') && !cash.text.includes('เงินเดือนรายเดือนทดสอบ'));
  const slips = (await api(uM, 'GET', '/me/payslips')).body;
  const slip = slips.find((x) => x.round.id === R.id);
  check('พนักงานเห็นสลิปตัวเอง (เลขบัญชีแค่ 4 ตัวท้าย)', slip && slip.line.net === 5800 && slip.line.bank?.last4 === '7890' && !JSON.stringify(slip).includes('1234567890'), slip);
  check('เปิดรอบต้องมีเหตุผล', (await api(APR, 'POST', `/pay/rounds/${R.id}/reopen`, {})).status === 400);
  check('เปิดรอบกลับมาแก้', ok2(await api(APR, 'POST', `/pay/rounds/${R.id}/reopen`, { reason: 'e2e' })));
  check('อนุมัติอีกครั้ง', ok2(await api(APR, 'POST', `/pay/rounds/${R.id}/approve`)));
  check('บันทึกจ่ายแล้ว', ok2(await api(APR, 'POST', `/pay/rounds/${R.id}/paid`)));
  check('จ่ายแล้วเปิดรอบไม่ได้', (await api(APR, 'POST', `/pay/rounds/${R.id}/reopen`, { reason: 'x' })).status === 400);
  const myAdv = (await api(uM, 'GET', '/me/advances')).body;
  check('ยอดคงเหลือ: เบิกหมด · กู้เหลือ 2,500', myAdv.find((x) => x.id === adv.body.id)?.remaining === 0 && myAdv.find((x) => x.id === loan.body.id)?.remaining === 2500, myAdv);

  // รอบ 2: หักประกันสังคม (ฐาน = รอบ 1 + รอบนี้) · เงินกู้งวดถัดไป · เบิกหมดแล้วไม่หักซ้ำ
  const r2 = (await api(MGR, 'POST', '/pay/rounds', { month: MONTH, half: 2 })).body;
  await api(MGR, 'PUT', '/settings', { attendanceStart: addDays(`${MONTH}-28`, 10) });
  const c3 = await api(MGR, 'POST', `/pay/rounds/${r2.id}/calculate`);
  const lm2 = c3.body.lines.find((l) => l.employeeId === M.id), ld2 = c3.body.lines.find((l) => l.employeeId === Dd.id);
  check('รอบ 2 หักประกันสังคม 750 (15,000 × 5%)', it(lm2, 'sso')?.amount === 750, lm2?.items);
  check('รอบ 2 ผ่อนกู้ 500 ไม่หักเบิกซ้ำ', it(lm2, 'loan')?.amount === 500 && !it(lm2, 'advance'), lm2?.items);
  check('ไม่เข้าประกันสังคม = ไม่หัก', !it(ld2, 'sso'));
  const sso = (await api(MGR, 'GET', `/pay/rounds/${r2.id}/export/sso`)).text.replace(/^\ufeff/, '').split('\r\n');
  check('ไฟล์ประกันสังคมตามแบบบัญชี (6 ช่อง, ค่าจ้างทั้งเดือน 15000.00, สมทบ 750.00)', sso[0] === '"เลขบัตรประชาชน","คำนำหน้า","ชื่อ","สกุล","ค่าจ้าง","เงินสมทบ"' && sso.some((r) => r.endsWith(',15000.00,750.00') && r.includes('"เงินเดือนรายเดือนทดสอบ"')), sso);
  check('ลบรอบ draft ได้', ok2(await api(MGR, 'DELETE', `/pay/rounds/${r2.id}`)));
} finally {
  await api(MGR, 'PUT', '/settings', { attendanceStart: S0.attendanceStart ?? null });
}
check('คืนค่า attendanceStart', (await api(MGR, 'GET', '/settings')).body.attendanceStart === (S0.attendanceStart ?? null));
// รอบที่จ่ายแล้วลบไม่ได้ (ตั้งใจ — ถาวร) จึงเหลือรอบทดสอบ 1 รอบในฐานข้อมูลทดสอบ: ปิดพนักงานทดสอบ
for (const e of [M, Dd]) await api(MGR, 'PATCH', `/employees/${e.id}`, { status: 'resigned', resignedOn: today, resignReason: 'e2e' });
console.log(`\n${fail ? '✗' : '✓'} pay e2e: ${pass} ผ่าน, ${fail} ไม่ผ่าน · รอบทดสอบ ${MONTH}/1 จ่ายแล้วคงอยู่ (ลบไม่ได้ตามกฎ)`);
process.exit(fail ? 1 : 0);
