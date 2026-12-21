// e2e ระบบผู้แทน ช่วงที่ 1–3 — ยิง API จริงของ partner + purchasing ที่เปิดอยู่ (DB ทดสอบเท่านั้น)
//   set -a && . ./.env && set +a && node test/e2e-partner.mjs
// ต้องมี: purchasing (4200) + master-data (4600, สร้างสินค้าจากข้อเสนอ — jack ต้องมี product.manage) ที่ใช้ INTERNAL_EVENT_KEY เดียวกัน · ผู้ใช้ jack = approver+buyer ใน PARTNER_ROLES และ PURCHASING_ROLES, su = buyer (purchasing)
// สร้างข้อมูลชื่อขึ้นต้น E2E ใหม่ทุกรอบ: บริษัท + แผนกแม่/ลูก/หลาน + เซลล์ + PO + บัญชีผู้แทน
import { createHmac } from 'node:crypto';

const SECRET = process.env.CORE_JWT_SECRET, KEY = process.env.INTERNAL_EVENT_KEY;
if (!SECRET || !KEY) throw new Error('ต้องตั้ง CORE_JWT_SECRET และ INTERNAL_EVENT_KEY');
const PT = (process.env.PARTNER_URL || 'http://127.0.0.1:5200') + '/api/partner';
const P = (process.env.PURCHASING_URL || 'http://127.0.0.1:4200') + '/api/purchasing';
const ADMIN = process.env.PARTNER_E2E_ADMIN || 'jack';

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const tok = (u) => { const h = b64({ alg: 'HS256', typ: 'JWT' }), p = b64({ userId: 'e2e-' + u, username: u, exp: Math.floor(Date.now() / 1000) + 900 }); return `${h}.${p}.${createHmac('sha256', SECRET).update(`${h}.${p}`).digest('base64url')}`; };
let pass = 0, fail = 0;
const check = (name, ok, extra) => { ok ? pass++ : fail++; console.log(`${ok ? '✓' : '✗'} ${name}${ok ? '' : ' → ' + JSON.stringify(extra)?.slice(0, 400)}`); };
async function req(url, { method = 'GET', user, cookie, body, headers = {} } = {}) {
  const h = { ...headers };
  if (body !== undefined && !(body instanceof FormData)) h['content-type'] = 'application/json';
  if (user) h.authorization = `Bearer ${tok(user)}`;
  if (cookie) h.cookie = cookie;
  const r = await fetch(url, { method, headers: h, body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body) });
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
  return { status: r.status, body: j, setCookie: r.headers.get('set-cookie') };
}
const must = async (url, o) => { const r = await req(url, o); if (r.status >= 300) { console.log('FAIL', o?.method || 'GET', url, r.status, JSON.stringify(r.body)); process.exit(1); } return r.body; };
const cookieOf = (sc) => (sc || '').split(';')[0];
const rep = (cookie, path, o = {}) => req(PT + '/rep' + path, { ...o, cookie, headers: { ...(o.method && o.method !== 'GET' ? { 'x-rep': '1' } : {}), ...(o.headers || {}) } });

const run = Date.now().toString(36).toUpperCase();

console.log('ข้อมูลตั้งต้นที่จัดซื้อ');
const sup = await must(P + '/suppliers', { method: 'POST', user: ADMIN, body: { code: 'E2E-RP-' + run, name: 'บริษัทผู้แทนทดสอบ ' + run, creditDays: 30 } });
const other = await must(P + '/suppliers', { method: 'POST', user: ADMIN, body: { code: 'E2E-RQ-' + run, name: 'บริษัทอื่น ' + run, creditDays: 30 } });
const dTop = await must(`${P}/suppliers/${sup.id}/departments`, { method: 'POST', user: ADMIN, body: { name: 'ฝ่ายขาย ' + run } });
const dSub = await must(`${P}/suppliers/${sup.id}/departments`, { method: 'POST', user: ADMIN, body: { name: 'ทีมเหนือ ' + run } });
const dSub2 = await must(`${P}/suppliers/${sup.id}/departments`, { method: 'POST', user: ADMIN, body: { name: 'ทีมเชียงใหม่ ' + run } });
const dSide = await must(`${P}/suppliers/${sup.id}/departments`, { method: 'POST', user: ADMIN, body: { name: 'ฝ่ายอื่น ' + run } });
const dOther = await must(`${P}/suppliers/${other.id}/departments`, { method: 'POST', user: ADMIN, body: { name: 'แผนก ' + run } });
await must(`${P}/departments/${dSub.id}`, { method: 'PATCH', user: ADMIN, body: { parentId: dTop.id } });
await must(`${P}/departments/${dSub2.id}`, { method: 'PATCH', user: ADMIN, body: { parentId: dSub.id } });
check('แผนกวนกลับตัวเอง → 400', (await req(`${P}/departments/${dTop.id}`, { method: 'PATCH', user: ADMIN, body: { parentId: dSub2.id } })).status === 400);
check('แผนกแม่ต่างบริษัท → 400', (await req(`${P}/departments/${dOther.id}`, { method: 'PATCH', user: ADMIN, body: { parentId: dTop.id } })).status === 400);
const lead = await must(`${P}/departments/${dTop.id}/reps`, { method: 'POST', user: ADMIN, body: { name: 'หัวหน้าทีม ' + run } });
const leaf = await must(`${P}/departments/${dSub2.id}/reps`, { method: 'POST', user: ADMIN, body: { name: 'เซลล์เชียงใหม่ ' + run } });
const otherRep = await must(`${P}/departments/${dOther.id}/reps`, { method: 'POST', user: ADMIN, body: { name: 'เซลล์บริษัทอื่น ' + run } });
const mkPo = async (supplierId, departmentId) => {
  const po = await must(P + '/pos', { method: 'POST', user: 'su', body: { supplierId, departmentId, lines: [{ proId: `E2E-RP-${run}`, unitName: 'ชิ้น', unitNum: 1, qtyBase: 10, basePrice: 5 }] } });
  await must(`${P}/pos/${po.id}/submit`, { method: 'POST', user: 'su' });
  await must(`${P}/pos/${po.id}/approve`, { method: 'POST', user: ADMIN });
  await must(`${P}/pos/${po.id}/send`, { method: 'POST', user: 'su' });
  return po;
};
const poLeaf = await mkPo(sup.id, dSub2.id);
const poSide = await mkPo(sup.id, dSide.id);
const poOther = await mkPo(other.id, dOther.id);

console.log('ลิงก์เดิมเห็นแผนกย่อย');
const linkLead = await must(P + '/rep-links', { method: 'POST', user: ADMIN, body: { repId: lead.id, purpose: 'po' } });
const viaLink = await must(`${P}/public/rep/${linkLead.token}`);
const ids = viaLink.pos.map((p) => p.id);
check('หัวหน้าแผนกแม่เห็น PO แผนกหลาน', ids.includes(poLeaf.id), ids);
check('ไม่เห็น PO แผนกข้าง ๆ', !ids.includes(poSide.id));
const linkLeaf = await must(P + '/rep-links', { method: 'POST', user: ADMIN, body: { repId: leaf.id, purpose: 'po' } });
check('เซลล์แผนกหลานไม่เห็นงานแผนกแม่ (เห็นของตัวเอง)', (await must(`${P}/public/rep/${linkLeaf.token}`)).pos.every((p) => p.id === poLeaf.id));

console.log('สิทธิ์ฝั่งร้าน');
check('ไม่มี token → 401', (await req(PT + '/accounts')).status === 401);
check('ไม่มีสิทธิ์ (ked) → 403', (await req(PT + '/accounts', { user: 'ked' })).status === 403);
check('internal ไม่มี key → 401', (await req(P + '/internal/rep-sessions', { method: 'POST', body: { repId: lead.id, purpose: 'po' } })).status === 401);

console.log('บัญชีผู้แทน');
const uname = 'e2e.' + run.toLowerCase();
check('ชื่อผู้ใช้ผิดรูปแบบ → 400', (await req(PT + '/accounts', { method: 'POST', user: ADMIN, body: { username: 'A B', displayName: 'x', repIds: [lead.id] } })).status === 400);
const acc = await must(PT + '/accounts', { method: 'POST', user: ADMIN, body: { username: uname, displayName: 'ผู้แทนทดสอบ ' + run, phone: '0812345678', repIds: [lead.id, otherRep.id] } });
check('สร้างบัญชี ผูก 2 บริษัท สถานะ invited', acc.status === 'invited' && acc.reps.length === 2, acc);
check('เซลล์ผูกบัญชีอื่นซ้ำไม่ได้', (await req(PT + '/accounts', { method: 'POST', user: ADMIN, body: { username: uname + 'x', displayName: 'ซ้ำ', repIds: [lead.id] } })).status === 400);
check('ยังไม่ตั้งรหัส ล็อกอินไม่ได้', (await req(PT + '/rep/login', { method: 'POST', body: { username: uname, password: 'whatever1' } })).status === 401);
const inv1 = await must(`${PT}/accounts/${acc.id}/invite`, { method: 'POST', user: ADMIN });
const inv = await must(`${PT}/accounts/${acc.id}/invite`, { method: 'POST', user: ADMIN });
const t1 = inv1.path.split('#')[1], t = inv.path.split('#')[1];
check('ออกลิงก์ใหม่ → ลิงก์เก่าใช้ไม่ได้', (await req(PT + '/rep/invite/check', { method: 'POST', body: { token: t1 } })).status === 403);
check('ลิงก์ใหม่ใช้ได้ + ได้ชื่อผู้ใช้', (await must(PT + '/rep/invite/check', { method: 'POST', body: { token: t } })).username === uname);
check('รหัสผ่านสั้น → 400', (await req(PT + '/rep/invite/accept', { method: 'POST', body: { token: t, password: 'ab1' } })).status === 400);
check('รหัสผ่านไม่มีตัวเลข → 400', (await req(PT + '/rep/invite/accept', { method: 'POST', body: { token: t, password: 'abcdefghij' } })).status === 400);
const PW = 'Rep' + run + '9x';
const acc1 = await req(PT + '/rep/invite/accept', { method: 'POST', body: { token: t, password: PW } });
check('ตั้งรหัสผ่าน → ได้ cookie httpOnly', acc1.status === 200 && /HttpOnly/i.test(acc1.setCookie || ''), acc1);
check('ลิงก์ใช้ซ้ำไม่ได้', (await req(PT + '/rep/invite/accept', { method: 'POST', body: { token: t, password: PW } })).status === 403);
const c0 = cookieOf(acc1.setCookie);
check('cookie จากตั้งรหัสใช้ได้', (await rep(c0, '/me')).status === 200);

console.log('ล็อกอิน');
const lg = await req(PT + '/rep/login', { method: 'POST', body: { username: uname.toUpperCase(), password: PW } });
check('ล็อกอิน (ชื่อตัวใหญ่ก็ได้)', lg.status === 200, lg);
const C = cookieOf(lg.setCookie);
check('ไม่มี cookie → 401', (await rep('', '/me')).status === 401);
check('token core ใช้กับฝั่งผู้แทนไม่ได้', (await req(PT + '/rep/me', { user: ADMIN })).status === 401);
const me = await must(PT + '/rep/me', { cookie: C });
check('me: 2 บริษัท', me.reps.length === 2, me);
check('POST ไม่มี x-rep → 403', (await req(PT + '/rep/me', { method: 'POST', cookie: C, body: { nickname: 'x' } })).status === 403);
check('แก้ข้อมูลติดต่อตัวเอง', (await rep(C, '/me', { method: 'POST', body: { nickname: 'ทดสอบ', lineId: 'e2e-line' } })).status === 200);

console.log('หน้าแรก + งาน');
const dash = await must(PT + '/rep/dashboard', { cookie: C });
const gLead = dash.groups.find((g) => g.repId === lead.id), gOther = dash.groups.find((g) => g.repId === otherRep.id);
check('หน้าแรก: กลุ่มบริษัทแรก PO รอตอบ ≥ 1 (แผนกย่อย)', gLead && gLead.counts.poWaitingReply >= 1 && !gLead.error, gLead);
check('หน้าแรก: บริษัทที่ 2 มี PO ของตัวเอง', gOther && gOther.counts.poWaitingReply === 1, gOther);
const pos = await must(`${PT}/rep/x/${lead.id}/rep`, { cookie: C });
check('งาน PO ผ่าน partner = เห็นแผนกย่อย ไม่เห็นแผนกข้าง', pos.pos.some((p) => p.id === poLeaf.id) && !pos.pos.some((p) => p.id === poSide.id || p.id === poOther.id));
check('เซลล์ที่ไม่ได้ผูก → 404', (await rep(C, `/x/${leaf.id}/rep`)).status === 404);
check('path นอกรายการ → 404', (await rep(C, `/x/${lead.id}/rep-stock`)).status === 404);
const msg = await rep(C, `/x/${lead.id}/rep/pos/${poLeaf.id}/messages`, { method: 'POST', body: { text: 'ทดสอบข้อความจากระบบผู้แทน' } });
check('ส่งข้อความใน PO ผ่าน partner', msg.status < 300, msg);
check('ส่งข้อความ PO แผนกข้าง ๆ → ไม่ได้', (await rep(C, `/x/${lead.id}/rep/pos/${poSide.id}/messages`, { method: 'POST', body: { text: 'x' } })).status >= 400);
const fd = new FormData();
fd.append('file', new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')], { type: 'image/png' }), 'a.png');
const up = await rep(C, `/x/${lead.id}/rep-files`, { method: 'POST', body: fd });
check('อัปโหลดไฟล์ผ่าน partner (multipart)', up.status < 300 && up.body?.id, up);
check('ลิงก์ session ไม่โผล่ในรายการลิงก์ของร้าน', (await must(`${P}/rep-links?repId=${lead.id}`, { user: ADMIN })).every((l) => l.createdBy !== 'svc:partner'));

console.log('ประกาศ');
const a1 = await must(PT + '/announcements', { method: 'POST', user: ADMIN, body: { title: 'ประกาศทุกบริษัท ' + run, body: 'ร้านปิดวันอาทิตย์', pinned: true } });
const a2 = await must(PT + '/announcements', { method: 'POST', user: ADMIN, body: { title: 'เฉพาะบริษัทอื่น ' + run, body: 'x', supplierIds: [other.id] } });
const a3 = await must(PT + '/announcements', { method: 'POST', user: ADMIN, body: { title: 'บริษัทที่ไม่ได้ผูก ' + run, body: 'x', supplierIds: [dSide.supplierId === sup.id ? '00000000-0000-0000-0000-000000000000' : sup.id] } });
const anns = await must(PT + '/rep/announcements', { cookie: C });
check('เห็นประกาศทุกบริษัท + บริษัทที่ผูก', anns.some((a) => a.id === a1.id) && anns.some((a) => a.id === a2.id), anns.map((a) => a.title));
check('ไม่เห็นประกาศบริษัทที่ไม่ได้ผูก', !anns.some((a) => a.id === a3.id));
check('อ่านประกาศ', (await rep(C, `/announcements/${a1.id}/read`, { method: 'POST' })).status === 200);
check('อ่านซ้ำได้ (ไม่ error)', (await rep(C, `/announcements/${a1.id}/read`, { method: 'POST' })).status === 200);
check('อ่านประกาศที่มองไม่เห็น → 404', (await rep(C, `/announcements/${a3.id}/read`, { method: 'POST' })).status === 404);
check('ร้านเห็นคนอ่าน', (await must(`${PT}/announcements/${a1.id}/reads`, { user: ADMIN })).length === 1);
await must(`${PT}/announcements/${a1.id}`, { method: 'PATCH', user: ADMIN, body: { active: false } });
check('ปิดประกาศ → ผู้แทนไม่เห็น', !(await must(PT + '/rep/announcements', { cookie: C })).some((a) => a.id === a1.id));

console.log('ตารางนัด');
const thDay = (n) => new Date(Date.now() + 7 * 3600e3 + n * 864e5).toISOString().slice(0, 10);
const D = thDay(3), D2 = thDay(4);
const at = (d, hm) => new Date(`${d}T${hm}:00+07:00`).toISOString();
// ผู้รับนัดที่ใช้ทดสอบ (ต้องมี partner.appointment.view) — เครื่อง dev = su (ไม่มีสิทธิ์จัดการ) · UAT ตั้ง PARTNER_E2E_HOST เป็นผู้ใช้ที่มีจริง
const HU = process.env.PARTNER_E2E_HOST || 'su';
const huPerms = (await must(PT + '/me', { user: HU })).permissions || [];
const huManage = huPerms.includes('partner.appointment.manage');
const neg = (name, fn) => (huManage ? console.log(`- ข้าม: ${name} (${HU} มีสิทธิ์จัดการ)`) : fn());
await neg('จัดการผู้รับนัดต้องมีสิทธิ์ manage', async () => check('จัดการผู้รับนัดต้องมีสิทธิ์ manage', (await req(PT + '/appt/hosts', { method: 'POST', user: HU, body: { displayName: 'x' } })).status === 403));
// ผู้ใช้ su เป็นผู้รับนัดได้คนเดียว — รอบก่อนมีแล้ว = เปิดใช้ใหม่
const oldSu = (await must(PT + '/appt/hosts', { user: ADMIN })).find((h) => h.username === HU);
const hSu = oldSu
  ? await must(PT + '/appt/hosts/' + oldSu.id, { method: 'PATCH', user: ADMIN, body: { displayName: 'ผู้รับนัด su ' + run, defaultLocation: 'หน้าร้าน', active: true } })
  : await must(PT + '/appt/hosts', { method: 'POST', user: ADMIN, body: { displayName: 'ผู้รับนัด su ' + run, username: HU, defaultLocation: 'หน้าร้าน' } });
const hJ = await must(PT + '/appt/hosts', { method: 'POST', user: ADMIN, body: { displayName: 'พี่แจ็ค ' + run } });
check('ผู้ใช้ซ้ำเป็นผู้รับนัด 2 คนไม่ได้', (await req(PT + '/appt/hosts', { method: 'POST', user: ADMIN, body: { displayName: 'y', username: HU } })).status === 400);
const w1 = await must(PT + '/appt/windows', { method: 'POST', user: HU, body: { hostId: hSu.id, date: D, start: '09:00', end: '10:40', slotMinutes: 30, repeatWeeks: 1 } });
check('ผู้รับนัดลงช่วงว่างของตัวเองได้ + ทำซ้ำ 1 สัปดาห์ = 2 ช่วง', w1.length === 2 && w1[0].location === 'หน้าร้าน', w1);
await neg('ลงช่วงของคนอื่นไม่ได้', async () => check('ลงช่วงของคนอื่นไม่ได้ (ไม่มีสิทธิ์ manage)', (await req(PT + '/appt/windows', { method: 'POST', user: HU, body: { hostId: hJ.id, date: D, start: '09:00', end: '10:00', slotMinutes: 30, location: 'x' } })).status === 403));
check('ช่วงทับกันไม่ได้', (await req(PT + '/appt/windows', { method: 'POST', user: ADMIN, body: { hostId: hSu.id, date: D, start: '10:00', end: '11:00', slotMinutes: 20 } })).status === 400);
await must(PT + '/appt/windows', { method: 'POST', user: ADMIN, body: { hostId: hJ.id, date: D, start: '13:00', end: '14:00', slotMinutes: 60, location: 'ออนไลน์' } });
const sl = await must(`${PT}/rep/appt/slots?from=${D}&to=${D}`, { cookie: C });
const mySlots = sl.slots.filter((x) => x.hostId === hSu.id);
check('ผู้แทนเห็นช่องว่าง (3 ช่อง ของช่วง 09:00–10:40 ช่องละ 30 นาที)', mySlots.length === 3 && sl.hosts.some((h) => h.id === hJ.id), mySlots);
check('จองในนามบริษัทที่ไม่ได้ผูก → 400', (await rep(C, '/appt', { method: 'POST', body: { hostId: hSu.id, repId: leaf.id, startAt: at(D, '09:00'), topic: 'x' } })).status === 400);
check('จองเวลาไม่ตรงช่อง → 400', (await rep(C, '/appt', { method: 'POST', body: { hostId: hSu.id, repId: lead.id, startAt: at(D, '09:15'), topic: 'x' } })).status === 400);
const ap = (await rep(C, '/appt', { method: 'POST', body: { hostId: hSu.id, repId: lead.id, startAt: at(D, '09:00'), topic: 'แนะนำสินค้าใหม่', note: 'ขอ 30 นาที' } })).body;
check('จองแล้ว = อนุมัติทันที', ap.status === 'approved' && ap.hostName === hSu.displayName, ap);
const dup = await Promise.all([1, 2].map(() => rep(C, '/appt', { method: 'POST', body: { hostId: hSu.id, repId: otherRep.id, startAt: at(D, '09:30'), topic: 'พร้อมกัน' } })));
check('จองช่องเดียวกันพร้อมกัน → ได้คนเดียว', dup.filter((x) => x.status === 200).length === 1, dup.map((x) => x.status));
check('ช่องที่จองแล้วหายจากรายการ', !(await must(`${PT}/rep/appt/slots?from=${D}&to=${D}&hostId=${hSu.id}`, { cookie: C })).slots.some((x) => x.startAt === at(D, '09:00')));
const alerts = await must(PT + '/internal/alerts', { headers: { 'x-internal-key': KEY } });
check('กระดิ่งร้าน: นัดใหม่ 2', alerts.some((x) => x.key === `appt-notice-${hSu.id}` && /นัดใหม่ 2/.test(x.title)), alerts);
const cal = await must(`${PT}/appt/calendar?from=${D}&to=${D2}`, { user: ADMIN });
const calW = cal.windows.find((w) => w.id === w1[0].id);
check('ปฏิทินร้าน: ช่วงว่างนับจองแล้ว 2 ว่าง 1', calW && calW.booked === 2 && calW.freeSlots === 1, calW);
check('ปิดช่วงที่มีนัดไม่ได้', (await req(`${PT}/appt/windows/${w1[0].id}/cancel`, { method: 'POST', user: HU, body: {} })).status === 400);
const rs = await req(`${PT}/appt/appointments/${ap.id}/reschedule`, { method: 'POST', user: HU, body: { date: D, start: '10:00', reason: 'ติดประชุม' } });
check('ร้านเลื่อนนัดได้เลย', rs.status === 200 && rs.body.startAt === at(D, '10:00') && rs.body.repNotice === 'rescheduled', rs.body);
check('เลื่อนไปทับนัดอื่นไม่ได้', (await req(`${PT}/appt/appointments/${ap.id}/reschedule`, { method: 'POST', user: ADMIN, body: { date: D, start: '09:30' } })).status === 400);
let dash2 = await must(PT + '/rep/dashboard', { cookie: C });
check('หน้าแรกผู้แทน: แจ้งว่าร้านเลื่อนนัด', dash2.appointments.notices.some((x) => x.id === ap.id && /เลื่อนนัด/.test(x.noticeText)) && dash2.appointments.upcoming.length === 2, dash2.appointments);
await rep(C, `/appt/${ap.id}/ack`, { method: 'POST' });
dash2 = await must(PT + '/rep/dashboard', { cookie: C });
check('ผู้แทนเปิดดูแล้ว แจ้งเตือนหาย', !dash2.appointments.notices.some((x) => x.id === ap.id));
const other1 = dash2.appointments.upcoming.find((x) => x.id !== ap.id);
check('ผู้แทนยกเลิกต้องมีเหตุผล', (await rep(C, `/appt/${other1.id}/cancel`, { method: 'POST', body: {} })).status === 400);
check('ผู้แทนยกเลิกนัด', (await rep(C, `/appt/${other1.id}/cancel`, { method: 'POST', body: { reason: 'ติดธุระ' } })).body.status === 'cancelled');
check('ช่องที่ยกเลิกกลับมาว่าง', (await must(`${PT}/rep/appt/slots?from=${D}&to=${D}&hostId=${hSu.id}`, { cookie: C })).slots.some((x) => x.startAt === at(D, '09:30')));
const al2 = await must(PT + '/internal/alerts', { headers: { 'x-internal-key': KEY } });
check('กระดิ่งร้าน: ผู้แทนยกเลิก 1 (นัดที่ร้านเลื่อนเอง = รับทราบแล้ว)', al2.some((x) => x.key === `appt-notice-${hSu.id}` && !/นัดใหม่/.test(x.title) && /ยกเลิก 1/.test(x.title)), al2.filter((x) => x.kind === 'partner_appt'));
await must(PT + '/appt/seen', { method: 'POST', user: HU, body: { ids: [ap.id, other1.id] } });
check('รับทราบแล้ว กระดิ่งหาย', !(await must(PT + '/internal/alerts', { headers: { 'x-internal-key': KEY } })).some((x) => x.key === `appt-notice-${hSu.id}`));
check('บันทึกผลก่อนถึงเวลาไม่ได้', (await req(`${PT}/appt/appointments/${ap.id}/result`, { method: 'POST', user: HU, body: { status: 'done' } })).status === 400);
check('ร้านยกเลิกต้องมีเหตุผล', (await req(`${PT}/appt/appointments/${ap.id}/cancel`, { method: 'POST', user: HU, body: {} })).status === 400);
await must(`${PT}/appt/appointments/${ap.id}/cancel`, { method: 'POST', user: HU, body: { reason: 'ร้านปิดวันนั้น' } });
const mine = await must(PT + '/rep/appt/mine', { cookie: C });
check('ผู้แทนเห็นว่าร้านยกเลิก + เหตุผล', mine.some((x) => x.id === ap.id && x.status === 'cancelled' && x.cancelledBy === 'shop' && x.notice === 'cancelled'), mine.find((x) => x.id === ap.id));
const hist2 = await must(`${PT}/appt/appointments/${ap.id}`, { user: ADMIN });
check('ประวัตินัด: จอง → เลื่อน → ยกเลิก', ['ผู้แทนจองนัด (อนุมัติอัตโนมัติ)', 'เลื่อนนัด', 'ร้านยกเลิกนัด'].every((t) => hist2.history.some((h) => h.action === t)), hist2.history.map((h) => h.action));
check('ปิดช่วงว่างทั้งชุด (ไม่มีนัดค้าง)', (await must(`${PT}/appt/windows/${w1[0].id}/cancel`, { method: 'POST', user: HU, body: { series: true } })).closed === 2);
await neg('ค่าตั้ง: เฉพาะ manage', async () => check('ค่าตั้ง: เฉพาะ manage', (await req(PT + '/appt/settings', { method: 'PUT', user: HU, body: { maxAdvanceDays: 10 } })).status === 403));
await must(PT + '/appt/hosts/' + hSu.id, { method: 'PATCH', user: ADMIN, body: { active: false } });
await must(PT + '/appt/hosts/' + hJ.id, { method: 'PATCH', user: ADMIN, body: { active: false } });

console.log('สินค้าใหม่จากผู้แทน + เอกสาร/สัญญา');
{
  const M = (process.env.MASTER_URL || 'http://127.0.0.1:4600') + '/api/master';
  const PDF = Buffer.from('%PDF-1.4\n% e2e ' + run + '\n%%EOF\n');
  const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
  const up = async (buf, name, type, as = { cookie: C }) => {
    const fd = new FormData(); fd.append('file', new Blob([buf], { type }), name);
    return as.cookie ? rep(as.cookie, '/files', { method: 'POST', body: fd }) : req(PT + '/files', { method: 'POST', user: as.user, body: fd });
  };
  check('อัปโหลดไฟล์ที่ไม่ใช่รูป/PDF → 400', (await up(Buffer.from('<html><script>alert(1)</script></html>'), 'x.pdf', 'application/pdf')).status === 400);
  const img = await up(PNG, 'รูปกล่อง.png', 'image/png');
  check('อัปโหลดรูป → ได้ id + ชนิดจากเนื้อไฟล์', img.status === 200 && img.body.contentType === 'image/png' && img.body.filename === 'รูปกล่อง.png', img.body);
  check('เปิดไฟล์ที่ตัวเองอัปโหลด (ยังไม่ผูก) ได้', (await rep(C, `/files/${img.body.id}`)).status === 200);
  const data = { nameTh: 'ยาทดสอบผู้แทน ' + run, genericName: 'Paracetamol', units: [{ name: 'เม็ด' }, { name: 'แผง', qty: 10, barcode: '99' + run.slice(-6) + '01', cost: 8, price: 15 }, { name: 'กล่อง', qty: 10, cost: 75, price: 140 }], drug: { drugClass: 'household', strength: '500 mg' }, deals: [{ title: 'ดีลเปิดตัว', detail: 'ซื้อ 10 กล่อง แถม 1' }], extraDiscount: 'ลดเพิ่ม 2% ถ้าจ่ายภายใน 30 วัน' };
  check('เสนอในนามเซลล์ที่ไม่ได้ผูก → 400', (await rep(C, '/product-proposals', { method: 'POST', body: { repId: leaf.id, data } })).status === 400);
  check('หน่วยผิด → 400', (await rep(C, '/product-proposals', { method: 'POST', body: { repId: lead.id, data: { ...data, units: [{ name: 'เม็ด' }, { name: 'แผง', qty: 1 }] } } })).status === 400);
  const pp = await rep(C, '/product-proposals', { method: 'POST', body: { repId: lead.id, data, fileIds: [img.body.id] } });
  check('ผู้แทนเสนอสินค้าใหม่ → submitted', pp.status === 200 && pp.body.status === 'submitted', pp.body);
  check('ใช้ไฟล์ที่ผูกแล้วซ้ำไม่ได้', (await rep(C, '/product-proposals', { method: 'POST', body: { repId: lead.id, data, fileIds: [img.body.id] } })).status === 400);
  let al = await must(PT + '/internal/alerts', { headers: { 'x-internal-key': KEY } });
  check('กระดิ่งร้าน: สินค้าใหม่รอตรวจ', al.some((x) => x.kind === 'partner_product' && x.permission === 'partner.product.review'), al);
  check('ร้านไม่มีสิทธิ์ตรวจ → 403', (await req(PT + '/product-proposals', { user: 'nobody' })).status === 403);
  const list = await must(PT + '/product-proposals?status=open', { user: ADMIN });
  check('ร้านเห็นในคิว', list.rows.some((x) => x.id === pp.body.id));
  let det = await must(`${PT}/product-proposals/${pp.body.id}`, { user: ADMIN });
  check('ร้านเห็นรายละเอียด + รูป + ประวัติ', det.files.length === 1 && det.data.units.length === 3 && det.history.length === 1, det);
  check('ร้านเปิดรูปได้', (await req(`${PT}/files/${img.body.id}`, { user: ADMIN })).status === 200);
  check('ส่งกลับแก้ต้องมีเหตุผล', (await req(`${PT}/product-proposals/${pp.body.id}/return`, { method: 'POST', user: ADMIN, body: { version: det.version } })).status === 400);
  await must(`${PT}/product-proposals/${pp.body.id}/return`, { method: 'POST', user: ADMIN, body: { version: det.version, note: 'ขอเลขทะเบียนยา' } });
  let mine = await must(PT + '/rep/product-proposals', { cookie: C });
  const m1 = mine.find((x) => x.id === pp.body.id);
  check('ผู้แทนเห็น "ส่งกลับแก้" + เหตุผล + แจ้งเตือน', m1.status === 'needs_change' && m1.staffNote === 'ขอเลขทะเบียนยา' && m1.notice, m1);
  check('หน้าแรกผู้แทน: ต้องแก้ 1', (await must(PT + '/rep/dashboard', { cookie: C })).productProposals.needsChange === 1);
  check('ร้านรับขณะผู้แทนยังไม่แก้ → 400', (await req(`${PT}/product-proposals/${pp.body.id}/approve`, { method: 'POST', user: ADMIN, body: { productId: '00000000-0000-0000-0000-000000000000' } })).status === 400);
  const rev = await rep(C, `/product-proposals/${pp.body.id}`, { method: 'POST', body: { version: m1.version, data: { ...data, drug: { ...data.drug, registrationNo: '1A 123/69' } }, keepFileIds: [img.body.id] } });
  check('ผู้แทนแก้แล้วส่งใหม่ → submitted', rev.status === 200 && rev.body.status === 'submitted', rev.body);
  check('แก้ด้วย version เก่า → 400', (await rep(C, `/product-proposals/${pp.body.id}`, { method: 'POST', body: { version: m1.version, data } })).status === 400);
  det = await must(`${PT}/product-proposals/${pp.body.id}`, { user: ADMIN });
  check('ร้านเห็นข้อมูลที่แก้ + รูปเดิมยังอยู่', det.data.drug.registrationNo === '1A 123/69' && det.files.length === 1);
  // หน้าเว็บร้านสร้างสินค้าใน master ด้วยสิทธิ์ของพนักงาน แล้วกดรับ
  check('รับโดยอ้างสินค้าที่ไม่มีจริง → 400', (await req(`${PT}/product-proposals/${pp.body.id}/approve`, { method: 'POST', user: ADMIN, body: { productId: '00000000-0000-4000-8000-000000000000' } })).status === 400);
  const prod = await must(M + '/products', { method: 'POST', user: ADMIN, body: { nameTh: data.nameTh, genericName: data.genericName, units: [{ uom: 'TAB' }, { uom: 'STRIP', contains: 'TAB', containsQty: 10, barcodes: [data.units[1].barcode] }, { uom: 'BOX', contains: 'STRIP', containsQty: 10 }] } });
  const ap = await req(`${PT}/product-proposals/${pp.body.id}/approve`, { method: 'POST', user: ADMIN, body: { productId: prod.id, note: 'ตั้งราคาแล้ว' } });
  check('ร้านรับ → ผูกรหัสสินค้าใน master', ap.status === 200 && ap.body.productCode === prod.code, ap.body);
  check('รับซ้ำไม่ได้', (await req(`${PT}/product-proposals/${pp.body.id}/approve`, { method: 'POST', user: ADMIN, body: { productId: prod.id } })).status === 400);
  mine = await must(PT + '/rep/product-proposals', { cookie: C });
  const m2 = mine.find((x) => x.id === pp.body.id);
  check('ผู้แทนเห็น "รับแล้ว" + รหัสสินค้า', m2.status === 'approved' && m2.masterProductCode === prod.code && m2.notice, m2);
  check('ผู้แทนแก้ข้อเสนอที่รับแล้วไม่ได้', (await rep(C, `/product-proposals/${pp.body.id}`, { method: 'POST', body: { version: m2.version, data } })).status === 400);
  await must(`${PT}/rep/product-proposals/${pp.body.id}/ack`, { method: 'POST', cookie: C, headers: { 'x-rep': '1' } });
  check('รับทราบ → แจ้งเตือนหาย', !(await must(PT + '/rep/dashboard', { cookie: C })).productProposals.notices.some((x) => x.id === pp.body.id));
  const pp2 = await must(PT + '/rep/product-proposals', { method: 'POST', cookie: C, headers: { 'x-rep': '1' }, body: { repId: otherRep.id, data: { ...data, nameTh: 'สินค้าที่จะถอน ' + run, units: [{ name: 'ขวด' }] } } });
  await must(`${PT}/rep/product-proposals/${pp2.id}/withdraw`, { method: 'POST', cookie: C, headers: { 'x-rep': '1' } });
  check('ผู้แทนถอนข้อเสนอได้', (await must(PT + '/rep/product-proposals', { cookie: C })).find((x) => x.id === pp2.id).status === 'withdrawn');

  // ----- เอกสาร -----
  const f1 = await up(PDF, 'สัญญารับยอด 2570.pdf', 'application/pdf');
  check('แนบเอกสารไม่มีไฟล์ → 400', (await rep(C, '/documents', { method: 'POST', body: { repId: lead.id, kind: 'volume_contract', title: 'x' } })).status === 400);
  const d1 = await rep(C, '/documents', { method: 'POST', body: { repId: lead.id, kind: 'volume_contract', title: 'สัญญารับยอดปี 2570', docNo: 'C-' + run, startDate: '2027-01-01', endDate: '2027-12-31', fileIds: [f1.body.id] } });
  check('ผู้แทนแนบสัญญา', d1.status === 200 && d1.body.source === 'rep' && d1.body.staffSeen === false, d1.body);
  al = await must(PT + '/internal/alerts', { headers: { 'x-internal-key': KEY } });
  check('กระดิ่งร้าน: ผู้แทนแนบเอกสาร', al.some((x) => x.kind === 'partner_doc'));
  let sd = await must(`${PT}/documents?supplierId=${sup.id}`, { user: ADMIN });
  check('ร้านเห็นเอกสาร + ไฟล์', sd.rows.length === 1 && sd.rows[0].files.length === 1 && sd.rows[0].kindLabel === 'สัญญารับยอด', sd);
  await must(PT + '/documents/seen', { method: 'POST', user: ADMIN, body: { ids: [d1.body.id] } });
  check('รับทราบเอกสาร → staffSeen', (await must(`${PT}/documents?supplierId=${sup.id}`, { user: ADMIN })).rows[0].staffSeen === true);
  const f2 = await up(PDF, 'ฉบับแก้.pdf', 'application/pdf');
  await must(`${PT}/rep/documents/${d1.body.id}/files`, { method: 'POST', cookie: C, headers: { 'x-rep': '1' }, body: { fileIds: [f2.body.id] } });
  sd = await must(`${PT}/documents?supplierId=${sup.id}`, { user: ADMIN });
  check('ฉบับใหม่อยู่บนสุด ฉบับเก่ายังอยู่ + ต้องรับทราบใหม่', sd.rows[0].files.length === 2 && sd.rows[0].files[0].id === f2.body.id && sd.rows[0].staffSeen === false, sd.rows[0]);
  // ร้านแนบเอกสารให้บริษัทที่ผู้แทนไม่ได้ผูก → ผู้แทนไม่เห็น
  const third = await must(P + '/suppliers', { method: 'POST', user: ADMIN, body: { code: 'E2E-RD-' + run, name: 'บริษัทไม่เกี่ยว ' + run, creditDays: 30 } });
  const sf = await up(PDF, 'ใบอนุญาต.pdf', 'application/pdf', { user: ADMIN });
  check('ร้านอัปโหลดไฟล์', sf.status === 200, sf.body);
  check('ร้านแนบให้บริษัทที่ไม่มีจริง → 400', (await req(PT + '/documents', { method: 'POST', user: ADMIN, body: { supplierId: '00000000-0000-4000-8000-000000000000', kind: 'license', title: 'x', fileIds: [sf.body.id] } })).status === 400);
  const d3 = await must(PT + '/documents', { method: 'POST', user: ADMIN, body: { supplierId: third.id, kind: 'license', title: 'ใบอนุญาตขายยา', fileIds: [sf.body.id] } });
  check('ร้านแนบเอกสาร (ชื่อบริษัทจากจัดซื้อ)', d3.supplierName === third.name && d3.staffSeen === true);
  const rd = await must(PT + '/rep/documents', { cookie: C });
  check('ผู้แทนเห็นเฉพาะเอกสารบริษัทที่ผูก', rd.rows.some((x) => x.id === d1.body.id) && !rd.rows.some((x) => x.id === d3.id));
  check('ผู้แทนเปิดไฟล์บริษัทอื่นไม่ได้ → 404', (await rep(C, `/files/${sf.body.id}`)).status === 404);
  check('ผู้แทนแนบไฟล์ให้เอกสารบริษัทอื่นไม่ได้', (await rep(C, `/documents/${d3.id}/files`, { method: 'POST', body: { fileIds: [(await up(PDF, 'x.pdf', 'application/pdf')).body.id] } })).status === 404);
  await must(`${PT}/documents/${d1.body.id}`, { method: 'PATCH', user: ADMIN, body: { active: false } });
  check('ร้านซ่อนเอกสาร → ผู้แทนไม่เห็น/เปิดไฟล์ไม่ได้', !(await must(PT + '/rep/documents', { cookie: C })).rows.some((x) => x.id === d1.body.id) && (await rep(C, `/files/${f1.body.id}`)).status === 404);
}

console.log('รหัสผ่าน / ล็อก / ปิดบัญชี');
check('เปลี่ยนรหัส รหัสเดิมผิด → 400', (await rep(C, '/password', { method: 'POST', body: { current: 'wrong', password: PW + 'b1' } })).status === 400);
const ch = await rep(C, '/password', { method: 'POST', body: { current: PW, password: PW + 'b1' } });
check('เปลี่ยนรหัส → ได้ cookie ใหม่', ch.status === 200 && ch.setCookie, ch);
check('cookie เดิมใช้ไม่ได้แล้ว (ออกทุกเครื่อง)', (await rep(C, '/me')).status === 401);
const C2 = cookieOf(ch.setCookie);
for (let i = 0; i < 5; i++) await req(PT + '/rep/login', { method: 'POST', body: { username: uname, password: 'Wrong' + i + 'pass' } });
check('รหัสผิด 5 ครั้ง → ล็อก (รหัสถูกก็เข้าไม่ได้)', (await req(PT + '/rep/login', { method: 'POST', body: { username: uname, password: PW + 'b1' } })).status === 403);
await must(`${PT}/accounts/${acc.id}/logout-all`, { method: 'POST', user: ADMIN });
check('ร้านปลดล็อก → เข้าได้', (await req(PT + '/rep/login', { method: 'POST', body: { username: uname, password: PW + 'b1' } })).status === 200);
check('ปิดบัญชีต้องมีเหตุผล', (await req(`${PT}/accounts/${acc.id}/status`, { method: 'POST', user: ADMIN, body: { disabled: true } })).status === 400);
await must(`${PT}/accounts/${acc.id}/status`, { method: 'POST', user: ADMIN, body: { disabled: true, reason: 'e2e ลาออก' } });
check('ปิดบัญชี → cookie ใช้ไม่ได้', (await rep(C2, '/me')).status === 401);
check('ปิดบัญชี → ล็อกอินไม่ได้', (await req(PT + '/rep/login', { method: 'POST', body: { username: uname, password: PW + 'b1' } })).status === 403);
const hist = await must(`${PT}/accounts/${acc.id}`, { user: ADMIN });
check('ประวัติบัญชีมีการกระทำของผู้แทน', hist.history.some((h) => h.entity === 'REP_ACTION') && hist.history.some((h) => h.action === 'ปิดบัญชีผู้แทน'), hist.history.map((h) => h.action));

console.log(`\n${pass} ผ่าน, ${fail} ไม่ผ่าน`);
process.exit(fail ? 1 : 0);
