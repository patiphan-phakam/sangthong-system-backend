// ทดสอบหน้าตั้งค่าสิทธิ์ของ purchasing / returns / finance / inventory: ใครแก้ได้ มีผลทันที กันชนกัน กันล็อกตัวเอง มีประวัติ
// ⚠️ เขียนข้อมูลจริง — ใช้กับ DB dev ในเครื่องหรือ Postgres ชั่วคราวเท่านั้น ห้ามชี้ production
// จบแล้วคืนค่าสิทธิ์ให้เหมือนก่อนรัน (ประวัติยังอยู่)
// ใช้: CORE_JWT_SECRET=… node services/purchasing/test/e2e-permissions.mjs   (ผู้ใช้ jack = approver, ked = ไม่ใช่ approver)
import { createHmac } from 'crypto';
const SECRET = process.env.CORE_JWT_SECRET;
if (!SECRET) { console.error('ตั้ง CORE_JWT_SECRET ก่อน'); process.exit(2); }
const host = process.env.E2E_HOST || 'http://127.0.0.1';
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const tok = (u) => { const h = b64({ alg: 'HS256', typ: 'JWT' }), p = b64({ userId: 'u-' + u, username: u, exp: Math.floor(Date.now() / 1000) + 3600 }); return `${h}.${p}.${createHmac('sha256', SECRET).update(`${h}.${p}`).digest('base64url')}`; };
let fails = 0;
const ok = (cond, msg, extra) => { console.log((cond ? '  ✓ ' : '  ✗ ') + msg + (cond || extra === undefined ? '' : '  → ' + JSON.stringify(extra).slice(0, 300))); if (!cond) fails++; };
async function call(user, method, url, body) {
  const r = await fetch(url, { method, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + tok(user) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
  return { status: r.status, body: j };
}
const payload = (s) => ({ version: s.version, members: Object.fromEntries(s.roles.map((r) => [r.key, r.users])), grants: Object.fromEntries(s.permissions.map((p) => [p.key, p.roles])) });

// [service, port, ขั้นตอนที่ใช้ทดสอบ, ฟังก์ชันเรียก API ของขั้นนั้น (403 = ไม่มีสิทธิ์)]
const CASES = [
  ['purchasing', 4200, 'audit.view', (u, B) => call(u, 'GET', B + '/audit')],
  ['returns', 4500, 'settings.manage', (u, B) => call(u, 'PUT', B + '/settings', {})],
  ['finance', 4400, 'budget.view', (u, B) => call(u, 'GET', B + '/budgets')],
  ['inventory', 4300, 'location.manage', (u, B) => call(u, 'POST', B + '/locations', {})],
];
const user = 'perm_tester';

for (const [svc, port, key, probe] of CASES) {
  console.log(svc);
  const B = `${host}:${port}/api/${svc}`;
  ok((await call('ked', 'GET', B + '/permissions')).status === 403, 'คนไม่ใช่ผู้อนุมัติ เปิดหน้าสิทธิ์ไม่ได้');
  ok((await call('ked', 'GET', B + '/permissions/history')).status === 403, 'และดูประวัติไม่ได้');
  const g = await call('jack', 'GET', B + '/permissions');
  ok(g.status === 200 && g.body.permissions.length > 0, 'ผู้อนุมัติเปิดได้', g);
  const original = payload(g.body);
  try {
    ok((await probe(user, B)).status === 403, `ก่อนให้สิทธิ์: ${key} → 403`);
    const grant = { ...original, members: { ...original.members, perm_test_role: [user] }, grants: { ...original.grants, [key]: [...original.grants[key], 'perm_test_role'] } };
    const s1 = await call('jack', 'PUT', B + '/permissions', grant);
    ok(s1.status === 200 && s1.body.version, 'บันทึกบทบาทใหม่ + ติ๊กสิทธิ์', s1);
    ok((await probe(user, B)).status !== 403, 'มีผลทันที (ไม่ต้องล็อกอินใหม่)');
    const me = await call(user, 'GET', B + '/me');
    ok(me.body.permissions.includes(key) && me.body.roles.includes('perm_test_role'), '/me บอกสิทธิ์ใหม่', me.body);
    ok((await call('jack', 'PUT', B + '/permissions', grant)).status === 409, 'บันทึกทับด้วย version เก่า → 409');
    const lock = await call('jack', 'PUT', B + '/permissions', { ...grant, version: s1.body.version, members: { ...grant.members, approver: ['someone'] } });
    ok(lock.status === 400, 'ถอดตัวเองออกจากผู้อนุมัติ → 400', lock);
    const bad = await call('jack', 'PUT', B + '/permissions', { ...grant, version: s1.body.version, grants: { [key]: [] } });
    ok(bad.status === 400, 'ส่งขั้นตอนไม่ครบ → 400', bad);
    const off = await call('jack', 'PUT', B + '/permissions', { ...grant, version: s1.body.version, grants: original.grants });
    ok(off.status === 200 && (await probe(user, B)).status === 403, 'เอาติ๊กออก → 403 ทันที', off);
    const h = await call('jack', 'GET', B + '/permissions/history');
    ok(h.status === 200 && h.body[0].actor === 'jack', 'มีประวัติว่าใครแก้', h.body[0]);
    ok(JSON.stringify(h.body[0].detail).includes(key), 'ประวัติบอกขั้นที่เปลี่ยน', h.body[0].detail);
  } finally {
    const now = await call('jack', 'GET', B + '/permissions');
    const back = await call('jack', 'PUT', B + '/permissions', { ...original, version: now.body.version, });
    ok(back.status === 200, 'คืนค่าเดิม', back);
  }
}
console.log(fails ? `ไม่ผ่าน ${fails} ข้อ` : 'ผ่านทั้งหมด');
process.exit(fails ? 1 : 0);
