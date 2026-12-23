// e2e ตารางขนส่ง + เช็กอินกลับถึงร้าน (VAL-0025 R23-R1–R4, R23-D1, Q-0386) — DB ทดสอบเท่านั้น
//   HR_URL=http://127.0.0.1:5100 CORE_JWT_SECRET=... node test/e2e-transport.mjs
// ADMIN (hr_admin = มี hr.transport.manage) · พนักงาน 4 คน + สาย 2 สาย (รหัสสุ่ม) สร้างใหม่ทุกรอบ · ใช้เดือนที่ 11 นับจากนี้ — ตารางเดือนนั้นเขียนทับทุกรอบ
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
// เดือนที่ 11 นับจากนี้ (ลาล่วงหน้าได้ไม่เกิน 1 ปี) — ตารางเดือนนั้นถูกเขียนทับ: อย่ารันบน DB ที่มีคนจัดตารางล่วงหน้าเกือบปี
const MONTH = (() => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + 11); return d.toISOString().slice(0, 7); })();
const SITE = { lat: 14.5289, lng: 100.9101 };
const NEAR = { lat: 14.529, lng: 100.9102, accuracy: 8 };
const FAR = { lat: 14.532, lng: 100.9101, accuracy: 8 };
// รอบก่อนประกาศเดือนนี้ไว้ → กลับเป็นร่าง
const prevRun = (await api(ADMIN, 'GET', '/transport/rosters')).body.find?.((r) => r.month === MONTH);
if (prevRun?.status === 'published') await api(ADMIN, 'POST', `/transport/rosters/${MONTH}/unpublish`, { reason: 'e2e เริ่มใหม่' });
const site = (await api(ADMIN, 'POST', '/sites', { name: `จุดขนส่ง ${sfx}`, ...SITE, radiusM: 50 })).body;

const mk = async (tag) => (await api(ADMIN, 'POST', '/employees', { coreUserId: randomUUID(), username: `e2e_tr_${tag}_${sfx}`, displayName: `ขนส่ง ${tag} ${sfx}` })).body;
const [d1, d2, h1, h2] = [await mk('d1'), await mk('d2'), await mk('h1'), await mk('h2')];
check('เพิ่มพนักงาน 4 คน', [d1, d2, h1, h2].every((e) => e?.id), [d1, d2, h1, h2]);
for (const e of [d1, d2, h1, h2]) await api(ADMIN, 'PATCH', `/employees/${e.id}`, { siteId: site.id });

// สิทธิ์
check('พนักงานทั่วไปตั้งทีมไม่ได้', (await api(d1.username, 'PUT', `/transport/members/${d1.id}`, { role: 'driver' })).status === 403);
check('พนักงานทั่วไปดูตารางทั้งเดือนไม่ได้', (await api(d1.username, 'GET', `/transport/rosters/${MONTH}`)).status === 403);
check('บทบาทผิด = ไม่รับ', (await api(ADMIN, 'PUT', `/transport/members/${d1.id}`, { role: 'boss' })).status === 400);
for (const [e, role] of [[d1, 'driver'], [d2, 'driver'], [h1, 'helper'], [h2, 'helper']]) {
  const r = await api(ADMIN, 'PUT', `/transport/members/${e.id}`, { role });
  if (r.status !== 200) check(`ตั้งทีม ${e.username}`, false, r.body);
}
check('ตั้งทีม 4 คน', true);

// สาย (รหัสสุ่ม — ไม่ต้องมีใน core สำหรับทดสอบ)
const FARL = `e2e-far-${sfx}`, NEARL = `e2e-near-${sfx}`;
check('ระดับสายผิด = ไม่รับ', (await api(ADMIN, 'PUT', `/transport/lines/${FARL}`, { name: 'x', tier: 'xx', weekdays: [1] })).status === 400);
check('ตั้งสายไกล', (await api(ADMIN, 'PUT', `/transport/lines/${FARL}`, { name: `ไกล ${sfx}`, tier: 'far', weekdays: [1, 2, 3, 4, 5, 6] })).status === 200);
check('ตั้งสายใกล้', (await api(ADMIN, 'PUT', `/transport/lines/${NEARL}`, { name: `ใกล้ ${sfx}`, tier: 'near', weekdays: [1, 2, 3, 4, 5, 6] })).status === 200);
check('ติ๊กจำทางคนนอกทีมไม่ได้', (await api(ADMIN, 'POST', '/transport/knows', { employeeId: randomUUID(), tptlId: FARL, knows: true })).status === 400);
for (const l of [FARL, NEARL]) for (const e of [d1, d2]) await api(ADMIN, 'POST', '/transport/knows', { employeeId: e.id, tptlId: l, knows: true });
const setup = (await api(ADMIN, 'GET', '/transport/setup')).body;
check('ตั้งค่าเห็นทีม/สาย/จำทาง', setup.members.some((m) => m.employeeId === h2.id) && setup.lines.some((l) => l.tptlId === FARL) && setup.knows.some((k) => k.employeeId === d1.id && k.tptlIds.includes(NEARL)), setup);

// เสนอ: ใช้คู่ที่กำหนด (ทีมทดสอบเท่านั้น — ไม่ปนพนักงานคนอื่นในระบบ) · เดือนอนาคตทั้งเดือน
const pairs = [[d1.id, h1.id], [d2.id, h2.id]];
const prop = await api(ADMIN, 'POST', `/transport/rosters/${MONTH}/propose`, { pairs, keepFrom: `${MONTH}-01` });
check('ระบบเสนอตาราง', prop.status === 201 && prop.body.assignments.length > 0, prop.body);
const mine = prop.body.assignments.filter((a) => [FARL, NEARL].includes(a.tptlId));
const fair = prop.body.fairness;
check('เสนอสายไกลเท่ากัน (ต่าง ≤ 1)', Math.abs((fair[d1.id]?.far ?? 0) - (fair[d2.id]?.far ?? 0)) <= 1, fair);
check('ไม่มีวันอาทิตย์', mine.every((a) => new Date(`${a.date}T00:00:00Z`).getUTCDay() !== 0));
check('คู่ผิด (คนเดียวหลายคู่) = ไม่รับ', (await api(ADMIN, 'POST', `/transport/rosters/${MONTH}/propose`, { pairs: [[d1.id, h1.id], [d1.id]] })).status === 400);

// บันทึก — เฉพาะสายทดสอบ
const save = await api(ADMIN, 'PUT', `/transport/rosters/${MONTH}`, { pairs, assignments: mine });
check('บันทึกตาราง', save.status === 200 && save.body.status === 'draft', save.body);
check('สายซ้ำวันเดียวกัน = ไม่รับ', (await api(ADMIN, 'PUT', `/transport/rosters/${MONTH}`, { pairs, assignments: [mine[0], mine[0]] })).status === 400);
check('วันที่นอกเดือน = ไม่รับ', (await api(ADMIN, 'PUT', `/transport/rosters/${MONTH}`, { pairs, assignments: [{ ...mine[0], date: '2098-01-05' }] })).status === 400);
check('แก้ทับคนอื่น (updatedAt เก่า) = ไม่รับ', (await api(ADMIN, 'PUT', `/transport/rosters/${MONTH}`, { pairs, assignments: mine, expectUpdatedAt: '2000-01-01T00:00:00Z' })).status === 403);

// เตือน: เปลี่ยนวันแรกให้เด็กรถ 2 คนไปเอง (ไม่มีคนขับ ไม่มีใครจำทาง) + d1 อยู่ 2 สาย
const d0 = mine[0].date;
const edited = mine.filter((a) => a.date !== d0).concat([{ date: d0, tptlId: FARL, employeeIds: [h1.id, h2.id] }, { date: d0, tptlId: NEARL, employeeIds: [d1.id] }, { date: mine.find((a) => a.date !== d0).date, tptlId: `${FARL}`, employeeIds: [d1.id] }].slice(0, 2));
await api(ADMIN, 'PUT', `/transport/rosters/${MONTH}`, { pairs, assignments: edited });
const view = (await api(ADMIN, 'GET', `/transport/rosters/${MONTH}`)).body;
const w0 = view.warnings.filter((w) => w.date === d0).map((w) => w.message);
check('เตือนไม่มีคนขับ', w0.some((m) => m.includes('ไม่มีคนขับ')), w0);
check('เตือนไม่มีใครจำทาง', w0.some((m) => m.includes('จำทาง')), w0);
check('เสมอภาคจากตาราง', view.fairness[d1.id]?.total > 0, view.fairness);
await api(ADMIN, 'PUT', `/transport/rosters/${MONTH}`, { pairs, assignments: mine });

// คนลา → เตือน (ยื่นลาให้ h1 วันแรกของตาราง)
const lts = (await api(ADMIN, 'GET', '/leave-types')).body;
const lt = lts.find((t) => t.code === 'personal') || lts.find((t) => t.units?.includes('full') && t.active);
const lv = lt ? await api(ADMIN, 'POST', '/leaves', { employeeId: h1.id, leaveTypeId: lt.id, unit: 'full', startDate: d0, endDate: d0, reason: 'e2e ขนส่ง' }) : { status: 0 };
if (lv.status === 201) {
  const v2 = (await api(ADMIN, 'GET', `/transport/rosters/${MONTH}`)).body;
  check('เตือนคนลา ให้เลือกคนแทน', v2.warnings.some((w) => w.date === d0 && w.message.includes('ลาวันนี้')), v2.warnings.slice(0, 5));
  const p2 = (await api(ADMIN, 'POST', `/transport/rosters/${MONTH}/propose`, { pairs, keepFrom: `${MONTH}-01` })).body;
  check('เสนอใหม่: คนลาไม่อยู่ในวันนั้น', !p2.assignments.some((a) => a.date === d0 && a.employeeIds.includes(h1.id)), p2.assignments.filter((a) => a.date === d0));
  await api(ADMIN, 'POST', `/leaves/${lv.body.id}/cancel`, { reason: 'e2e ล้าง' });
} else check('ยื่นลาทดสอบ', false, lv.body);

// ประกาศ + ตารางของฉัน
check('ยังไม่ประกาศ = คนขับไม่เห็น', (await api(d1.username, 'GET', `/transport/me?month=${MONTH}`)).body.published === false);
check('ประกาศ', (await api(ADMIN, 'POST', `/transport/rosters/${MONTH}/publish`)).body.status === 'published');
check('ยกเลิกประกาศไม่มีเหตุผล = ไม่รับ', (await api(ADMIN, 'POST', `/transport/rosters/${MONTH}/unpublish`, {})).status === 400);
const me = (await api(d1.username, 'GET', `/transport/me?month=${MONTH}`)).body;
check('คนขับเห็นตารางตัวเอง + คู่', me.published && me.items.length > 0 && me.items[0].with.length === 1, me);

// เช็กอินกลับถึงร้าน
const devKey = 'trdev' + randomBytes(12).toString('hex');
let r = await api(d1.username, 'POST', '/transport/checkin', { ...NEAR, deviceKey: devKey });
check('มือถือยังไม่ผูก = ไม่รับ', r.status === 403 && r.body.code === 'DEVICE', r.body);
check('คนนอกทีมเช็กอินไม่ได้', (await api(ADMIN, 'POST', '/transport/checkin', { ...NEAR, deviceKey: devKey })).body.code === 'MEMBER');
await api(d1.username, 'POST', '/devices/request', { deviceKey: devKey, label: 'e2e tr' });
const pend = (await api(ADMIN, 'GET', '/devices?status=pending')).body.find((d) => d.employee.username === d1.username);
await api(ADMIN, 'POST', `/devices/${pend.id}/approve`);
r = await api(d1.username, 'POST', '/transport/checkin', { ...FAR, deviceKey: devKey });
check('นอกรัศมี = ไม่รับ', r.status === 403 && r.body.code === 'GEO', r.body);
r = await api(d1.username, 'POST', '/transport/checkin', { ...NEAR, deviceKey: devKey });
check('เช็กอินกลับถึงร้าน', r.status === 201 && /^\d\d:\d\d$/.test(r.body.time), r.body);
check('เช็กอินซ้ำวันเดียวกันไม่ได้', (await api(d1.username, 'POST', '/transport/checkin', { ...NEAR, deviceKey: devKey })).status === 400);
const today = r.body.date;
check('คนทั่วไปคีย์แทนไม่ได้', (await api(d2.username, 'POST', '/transport/checkins', { employeeId: d1.id, date: today, time: '15:00', note: 'x' })).status === 403);
check('คีย์แทนไม่มีเหตุผล = ไม่รับ', (await api(ADMIN, 'POST', '/transport/checkins', { employeeId: d1.id, date: today, time: '00:01' })).status === 400);
check('คีย์เวลาอนาคต = ไม่รับ', (await api(ADMIN, 'POST', '/transport/checkins', { employeeId: d1.id, date: today, time: '23:59', note: 'x' })).status === 400 || new Date().getHours() === 23);
check('คนจัดแก้เวลา', (await api(ADMIN, 'POST', '/transport/checkins', { employeeId: d1.id, date: today, time: '00:01', note: 'e2e แก้เวลา' })).status === 201);
let list = (await api(ADMIN, 'GET', `/transport/checkins?from=${today}&to=${today}&employeeId=${d1.id}`)).body;
check('ประวัติเก็บทั้ง 2 รายการ ล่าสุดใช้คิด', list.length === 2 && list.find((x) => x.current)?.source === 'manual' && list.find((x) => x.current)?.time === '00:01', list);
check('ยกเลิกเช็กอิน', (await api(ADMIN, 'POST', '/transport/checkins', { employeeId: d1.id, date: today, time: null, note: 'e2e ยกเลิก' })).status === 201);
list = (await api(ADMIN, 'GET', `/transport/checkins?from=${today}&to=${today}&employeeId=${d1.id}`)).body;
check('ยกเลิกแล้วไม่มีรายการที่ใช้คิด', list.length === 3 && !list.some((x) => x.current && x.source !== 'cancel'), list);
check('ยกเลิกซ้ำไม่ได้', (await api(ADMIN, 'POST', '/transport/checkins', { employeeId: d1.id, date: today, time: null, note: 'x' })).status === 400);
const meToday = (await api(d1.username, 'GET', '/transport/me')).body;
check('หน้าของฉัน: วันนี้ยังไม่เช็กอิน (ถูกยกเลิก)', meToday.checkinToday === null, meToday);

// ค่าตั้งเบี้ยกลับเร็ว
const ps = (await api(ADMIN, 'GET', '/pay/settings')).body;
if (ps && ps.earlyReturnPerMinute !== undefined) {
  check('ค่าตั้งเริ่มต้น 0.5/นาที ถึง 18:00 ยอด > 200,000', ps.earlyReturnPerMinute === 0.5 && ps.earlyReturnUntil === '18:00' && ps.earlyReturnMinTotal === 200000, ps);
  check('เวลาผิดรูป = ไม่รับ', (await api(ADMIN, 'PUT', '/pay/settings', { earlyReturnUntil: '25:00' })).status === 400);
} else check('ค่าตั้งเงินเดือน (ข้าม — ADMIN ไม่มี hr.pay.view)', true);

// รอบวิ่ง (SRC-0114): เว้นสัปดาห์ · คนเดียว/คู่ต่อวัน · รวมเที่ยว · คนประจำสาย · ตั้งค่าอัตโนมัติจากตาราง
const mondays = Array.from({ length: 31 }, (_, i) => `${MONTH}-${String(i + 1).padStart(2, '0')}`).filter((d) => !isNaN(Date.parse(d)) && d.slice(0, 7) === new Date(`${d}T00:00:00Z`).toISOString().slice(0, 7) && new Date(`${d}T00:00:00Z`).getUTCDay() === 1);
const M1 = mondays[0];
check('เว้นสัปดาห์ไม่มีวันเริ่ม = ไม่รับ', (await api(ADMIN, 'PUT', `/transport/lines/${FARL}`, { name: `ไกล ${sfx}`, tier: 'far', schedule: [{ wd: 1, every: 2, crew: 'pair' }] })).status === 400);
check('วันเริ่มไม่ตรงวัน = ไม่รับ', (await api(ADMIN, 'PUT', `/transport/lines/${FARL}`, { name: `ไกล ${sfx}`, tier: 'far', schedule: [{ wd: 2, every: 2, start: M1, crew: 'pair' }] })).status === 400);
check('คนประจำสายนอกทีม = ไม่รับ', (await api(ADMIN, 'PUT', `/transport/lines/${FARL}`, { name: `ไกล ${sfx}`, tier: 'far', schedule: [], fixedIds: [randomUUID()] })).status === 400);
check('รวมเที่ยวกับสายที่ยังไม่ตั้ง = ไม่รับ', (await api(ADMIN, 'PUT', `/transport/lines/${NEARL}`, { name: `ใกล้ ${sfx}`, tier: 'near', schedule: [{ wd: 1, every: 1, crew: 'auto', joinWith: 'no-such-line' }] })).status === 400);
const putFar = await api(ADMIN, 'PUT', `/transport/lines/${FARL}`, { name: `ไกล ${sfx}`, tier: 'far', schedule: [{ wd: 1, every: 2, start: M1, crew: 'pair' }], fixedIds: [h2.id] });
check('ตั้งสายไกล: จ. เว้นสัปดาห์ ไปคู่ + คนประจำ', putFar.status === 200 && putFar.body.weekdays.join() === '1' && putFar.body.fixedIds[0] === h2.id, putFar.body);
const putNear = await api(ADMIN, 'PUT', `/transport/lines/${NEARL}`, { name: `ใกล้ ${sfx}`, tier: 'near', schedule: [{ wd: 1, every: 2, start: M1, crew: 'auto', joinWith: FARL }, { wd: 2, every: 1, crew: 'solo' }] });
check('ตั้งสายใกล้: จ. รวมเที่ยวกับสายไกล · อ. คนเดียว', putNear.status === 200 && putNear.body.solo === false, putNear.body);
const pr = (await api(ADMIN, 'POST', `/transport/rosters/${MONTH}/propose`, { pairs, keepFrom: `${MONTH}-01` })).body;
const ours = pr.assignments.filter((x) => [FARL, NEARL].includes(x.tptlId));
const at = (d, l) => ours.find((x) => x.date === d && x.tptlId === l);
check('สัปดาห์แรก: สายไกลวิ่ง มีคนประจำ + คู่', at(M1, FARL)?.employeeIds.includes(h2.id) && at(M1, FARL).employeeIds.length >= 2, at(M1, FARL));
check('สายใกล้รวมเที่ยว = คนชุดเดียวกับสายไกล', JSON.stringify(at(M1, NEARL)?.employeeIds) === JSON.stringify(at(M1, FARL)?.employeeIds), [at(M1, NEARL), at(M1, FARL)]);
check('สัปดาห์ถัดไป (เว้น): ไม่มีทั้งสองสาย', !at(mondays[1], FARL) && !at(mondays[1], NEARL), [at(mondays[1], FARL), at(mondays[1], NEARL)]);
const tue = ours.filter((x) => x.tptlId === NEARL && new Date(`${x.date}T00:00:00Z`).getUTCDay() === 2);
check('อังคาร: สายใกล้ไปคนเดียว (คนขับ)', tue.length > 0 && tue.every((x) => x.employeeIds.length === 1 && [d1.id, d2.id].includes(x.employeeIds[0])), tue.slice(0, 3));
check('ไม่เตือนอยู่ 2 สาย (รวมเที่ยว)', !pr.warnings.some((w) => w.date === M1 && w.message.includes('2 สาย')), pr.warnings.filter((w) => w.date === M1));
// บันทึกเฉพาะสายทดสอบ แล้วให้ระบบเดารอบวิ่งกลับ
await api(ADMIN, 'PUT', `/transport/lines/${FARL}`, { name: `ไกล ${sfx}`, tier: 'far', schedule: [{ wd: 1, every: 1, crew: 'auto' }] });
await api(ADMIN, 'PUT', `/transport/lines/${NEARL}`, { name: `ใกล้ ${sfx}`, tier: 'near', schedule: [] });
const cur = (await api(ADMIN, 'GET', `/transport/rosters/${MONTH}`)).body;
await api(ADMIN, 'PUT', `/transport/rosters/${MONTH}`, { pairs, assignments: ours, expectUpdatedAt: cur.roster?.updatedAt });
check('ตั้งค่าอัตโนมัติ: คนทั่วไปทำไม่ได้', (await api(d1.username, 'POST', '/transport/lines/learn', { month: MONTH })).status === 403);
const ln = await api(ADMIN, 'POST', '/transport/lines/learn', { month: MONTH, tptlIds: [FARL, NEARL] });
const lf = ln.body.items?.find((x) => x.tptlId === FARL), lnn = ln.body.items?.find((x) => x.tptlId === NEARL);
check('ตั้งค่าอัตโนมัติ (ดูก่อน): สายไกล จ. เว้นสัปดาห์', ln.status === 201 && !ln.body.applied && lf?.schedule[0]?.every === 2 && lf.schedule[0].start === M1, ln.body);
check('ตั้งค่าอัตโนมัติ: สายใกล้ จ. รวมเที่ยว · อ. คนเดียว', lnn?.schedule.find((r) => r.wd === 1)?.joinWith === FARL && lnn?.schedule.find((r) => r.wd === 2)?.crew === 'solo', lnn);
const ap = await api(ADMIN, 'POST', '/transport/lines/learn', { month: MONTH, tptlIds: [FARL, NEARL], apply: true });
const st2 = (await api(ADMIN, 'GET', '/transport/setup')).body.lines.find((l) => l.tptlId === FARL);
check('ตั้งค่าอัตโนมัติ (ใช้): บันทึกรอบวิ่งแล้ว', ap.body.applied && ap.body.updated === 2 && st2.schedule[0].every === 2, [ap.body.updated, st2.schedule]);
check('ไม่มีตาราง = ตั้งค่าอัตโนมัติไม่ได้', (await api(ADMIN, 'POST', '/transport/lines/learn', { month: '2099-01' })).status === 400);

// ปิดทีมทดสอบ (ไม่ลบประวัติ)
for (const e of [d1, d2, h1, h2]) await api(ADMIN, 'PUT', `/transport/members/${e.id}`, { role: e === h1 || e === h2 ? 'helper' : 'driver', active: false });
for (const l of [FARL, NEARL]) await api(ADMIN, 'PUT', `/transport/lines/${l}`, { name: `e2e ${l}`, tier: 'near', weekdays: [], active: false });

console.log(`\n${pass} ผ่าน, ${fail} ไม่ผ่าน`);
process.exit(fail ? 1 : 0);
