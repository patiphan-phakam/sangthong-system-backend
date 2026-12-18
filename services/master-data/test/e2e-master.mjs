// ทดสอบ master-data ทั้งเส้นทางกับ service ที่รันอยู่ (DB dev เท่านั้น — สร้างข้อมูลทดสอบชื่อขึ้นต้น "E2E")
//   MASTER_URL=http://127.0.0.1:4600 CORE_JWT_SECRET=... INTERNAL_EVENT_KEY=... node test/e2e-master.mjs
import { createHmac } from 'crypto';

const BASE = (process.env.MASTER_URL || 'http://127.0.0.1:4600') + '/api/master';
const SECRET = process.env.CORE_JWT_SECRET;
const KEY = process.env.INTERNAL_EVENT_KEY;
if (!SECRET || !KEY) throw new Error('ต้องตั้ง CORE_JWT_SECRET และ INTERNAL_EVENT_KEY');

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
function token(username) {
  const h = b64({ alg: 'HS256', typ: 'JWT' });
  const p = b64({ userId: 'u-' + username, username, exp: Math.floor(Date.now() / 1000) + 3600 });
  return `${h}.${p}.${createHmac('sha256', SECRET).update(`${h}.${p}`).digest('base64url')}`;
}
async function call(user, method, path, body, internal = false) {
  const headers = { 'content-type': 'application/json' };
  if (internal) headers['x-internal-key'] = KEY;
  else headers.authorization = 'Bearer ' + token(user);
  const res = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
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
const jack = (...a) => call('jack', ...a);
const su = (...a) => call('su', ...a);
const ked = (...a) => call('ked', ...a);

const stamp = Date.now().toString().slice(-6);
const realBtl = (() => { const body = '885' + stamp + '123'; let s = 0; for (let i = 0; i < 12; i++) s += Number(body[11 - i]) * (i % 2 === 0 ? 3 : 1); return body + ((10 - (s % 10)) % 10); })();

// ---------- สินค้า + หน่วย + บาร์โค้ด ----------
check('health', ok(await call(null, 'GET', '/health')));
let r = await jack('POST', '/products', {
  nameTh: `E2E น้ำดื่มทดสอบ ${stamp}`, nameEn: `E2E Test Water ${stamp}`, legacyCode: `E2E-${stamp}`, coreProId: `E2E${stamp}`, productType: 'GENERAL',
  units: [
    { uom: 'BOX', contains: 'DOZ', containsQty: 24, grossWeightG: 1400000, channels: [{ channel: 'ECOM', canSell: true }] },
    { uom: 'DOZ', contains: 'PACK', containsQty: 12 },
    { uom: 'PACK', contains: 'BTL', containsQty: 6, channels: [{ channel: 'ECOM', canSell: true }] },
    { uom: 'BTL', netWeightG: 600, grossWeightG: 640, barcodes: [realBtl], channels: [{ channel: 'ECOM', canSell: false }] },
  ],
  aliases: ['น้ำเปล่าทดสอบ'],
});
check('สร้างสินค้า 4 หน่วย', ok(r), r.data);
const P = r.data;
const unit = (code) => P.units.find((u) => u.uom.code === code);
check('รหัสสินค้าใหม่ 7 หลัก', /^\d{7}$/.test(P.code), P.code);
check('ตัวคูณ ลัง=1728 โหล=72 แพ็ค=6 ขวด=1', [unit('BOX'), unit('DOZ'), unit('PACK'), unit('BTL')].map((u) => Number(u.factorToBase)).join() === '1728,72,6,1');
check('ทุกหน่วยมีบาร์โค้ด (ขวดใช้ของจริง หน่วยอื่นออกบาร์โค้ดภายในอัตโนมัติ)', P.units.every((u) => u.barcodes.length === 1) && unit('BTL').barcodes[0].code === realBtl && unit('BOX').barcodes[0].kind === 'internal' && unit('BOX').barcodes[0].code.startsWith('20' + P.code));

r = await jack('GET', '/barcodes/' + realBtl);
check('ยิงบาร์โค้ดขวด → ได้สินค้า + ทั้ง 4 หน่วย + บอกหน่วยที่ยิง', r.data.found && r.data.product.units.length === 4 && r.data.scannedUnitId === unit('BTL').id, r.data);
r = await jack('GET', '/barcodes/' + unit('BOX').barcodes[0].code);
check('ยิงบาร์โค้ดภายในของลัง → หน่วยลัง', r.data.scannedUnitId === unit('BOX').id);
const thai = realBtl.replace(/[0-9]/g, (d) => 'จๅ/-ภถุึคต'[d]);
r = await jack('GET', '/barcodes/' + encodeURIComponent(thai));
check('ยิงตอนแป้นไทยค้าง ยังเจอ', r.data.found === true, r.data);
r = await jack('GET', '/barcodes/' + encodeURIComponent(`(01)0${realBtl}(17)271231(10)LOT${stamp}`));
check('GS1 DataMatrix → เจอสินค้า + lot + วันหมดอายุ', r.data.found && r.data.gs1.lot === 'LOT' + stamp && r.data.gs1.exp === '2027-12-31', r.data);

r = await jack('POST', `/units/${unit('DOZ').id}/barcodes`, { code: realBtl });
check('บาร์โค้ดซ้ำ → 409 บอกว่าเป็นของสินค้าไหน', r.status === 409 && String(r.data.message).includes(P.code), r);
r = await jack('POST', `/units/${unit('DOZ').id}/barcodes`, { code: '8850000000012' });
check('เลขตรวจสอบผิด → 400', r.status === 400, r);

r = await jack('GET', '/products?q=' + encodeURIComponent(`น้ำดื่มทดสอบ ${stamp}`.replace('ดื่ม', 'ดิ่ม')));
check('ค้นชื่อสะกดผิด', r.data.rows?.some((x) => x.id === P.id), r.data);
r = await jack('GET', '/products?q=' + `E2E-${stamp}`);
check('ค้นด้วยรหัส Membersoft', r.data.rows?.[0]?.id === P.id && r.data.exactMatch);
r = await jack('GET', `/products/${P.id}/breakdown?qtyBase=3455`);
check('แตกหน่วย 3455 ขวด = 1 ลัง 23 โหล 11 แพ็ค 5 ขวด', r.data.map((x) => x.qty).join() === '1,23,11,5', r.data);

r = await ked('POST', '/products', { nameTh: 'x', units: [{ uom: 'BTL' }] });
check('คนไม่มีสิทธิ์สร้างสินค้า → 403', r.status === 403, r);

// ---------- ราคา ----------
r = await su('POST', '/prices', { rows: [
  { productUnitId: unit('BTL').id, level: 'P1', price: 25 },
  { productUnitId: unit('PACK').id, level: 'P1', price: 145 },
  { productUnitId: unit('BOX').id, level: 'P1', price: 40000 },
  { productUnitId: unit('BOX').id, level: 'P1', minQty: 10, price: 38500 },
] });
check('ตั้งราคาระดับ P1 + ขั้นจำนวนของลัง', ok(r) && r.data.length === 4, r.data);
r = await su('POST', '/prices', { rows: [{ productUnitId: unit('BTL').id, level: 'P1', price: 26, reason: 'ปรับราคา' }] });
const hist = await jack('GET', `/products/${P.id}/prices`);
check('เปลี่ยนราคาขวด → แถวเดิมถูกปิด (มีประวัติ 2 แถว)', ok(r) && hist.data.filter((x) => x.productUnit.id === unit('BTL').id).length === 2 && hist.data.filter((x) => x.productUnit.id === unit('BTL').id && !x.effectiveTo).length === 1);

r = await jack('POST', '/prices/suggest', { productUnitId: unit('BOX').id, fromUnitId: unit('BTL').id, level: 'P1', discountPct: 10, roundTo: 10 });
check('ช่วยคำนวณราคาลังจากขวด', r.data.ratio === 1728 && r.data.suggested === 40440, r.data);

r = await jack('POST', '/customers', {
  kind: 'org', legalName: `E2E ร้านยาทดสอบ ${stamp}`, taxId: ('9' + stamp + '000000').slice(0, 13), customerType: 'PHARMACY', priceLevel: 'P1', defaultChannel: 'POS',
  addresses: [{ kind: 'shipping', line1: '1 ถ.ทดสอบ', province: 'กรุงเทพฯ', postcode: '10200', lat: 13.7563, lng: 100.5018, geoSource: 'pin', isDefault: true }],
  contacts: [{ name: 'คุณทดสอบ', phone: '0800000000' }],
});
check('สร้างลูกค้า + ที่อยู่พร้อมพิกัด', ok(r) && /^C\d{6}$/.test(r.data.code) && Number(r.data.party.addresses[0].lat) === 13.7563, r.data);
const C = r.data;

const resolve = async (lines, extra = {}) => (await jack('POST', '/prices/resolve', { customerId: C.id, lines, ...extra })).data;
let x = await resolve([{ productUnitId: unit('DOZ').id, qty: 1 }, { productUnitId: unit('BOX').id, qty: 10 }, { productUnitId: unit('BOX').id, qty: 2 }]);
check('โหลไม่มีราคา → คูณจากแพ็ค 145×12 = 1740 (COMPUTED)', x.lines[0].price === 1740 && x.lines[0].source === 'COMPUTED', x.lines[0]);
check('ลัง 10 ลัง → ราคาขั้นจำนวน 38500', x.lines[1].price === 38500 && x.lines[2].price === 40000, x.lines);

r = await su('POST', '/customer-prices', { customerId: C.id, productId: P.id, priceUnitId: unit('PACK').id, price: 138 });
check('คนที่ไม่ใช่เจ้าของตั้งราคาพิเศษไม่ได้ → 403', r.status === 403, r);
r = await jack('POST', '/customer-prices', { customerId: C.id, productId: P.id, priceUnitId: unit('PACK').id, price: 138, note: 'ต่อรอง' });
check('พี่แจ็คตั้งราคาพิเศษ แพ็คละ 138', ok(r), r.data);
r = await jack('POST', '/customer-prices', { customerId: C.id, productId: P.id, priceUnitId: unit('BOX').id, price: 39000, conditionUnitId: unit('BOX').id, minQty: 10 });
check('ราคาพิเศษแบบมีเงื่อนไข: ยกลัง ≥10 ลัง ลังละ 39000', ok(r), r.data);
x = await resolve([{ productUnitId: unit('PACK').id, qty: 1 }, { productUnitId: unit('DOZ').id, qty: 1 }, { productUnitId: unit('BOX').id, qty: 10 }], { record: { refType: 'E2E', refId: stamp } });
check('ราคาพิเศษแพ็ค 138 และแปลงเป็นโหล 1656', x.lines[0].price === 138 && x.lines[0].source === 'CUSTOMER_SPECIAL' && x.lines[1].price === 1656, x.lines);
check('ราคาพิเศษชนะแม้ราคาปกติถูกกว่า (39000 > 38500) + ติดธงแจ้งเตือน', x.lines[2].price === 39000 && x.lines[2].specialAboveLevel === true, x.lines[2]);
r = await jack('GET', '/price-alerts?kind=special_above_level');
check('บันทึกแจ้งเตือนเมื่อเป็นเอกสารจริง', r.data.some((a) => a.refType === 'E2E' && a.refId === stamp));

r = await jack('POST', '/customer-prices/reset', { customerId: C.id, productId: P.id });
check('reset ต้องมีเหตุผล', r.status === 400);
r = await jack('POST', '/customer-prices/reset', { customerId: C.id, productId: P.id, reason: 'E2E กลับราคาปกติ' });
check('reset ราคาพิเศษ (ลูกค้านี้ ยาตัวนี้) → 2 รายการ', ok(r) && r.data.affected === 2, r.data);
x = await resolve([{ productUnitId: unit('PACK').id, qty: 1 }]);
check('หลัง reset กลับไปราคาระดับปกติ 145', x.lines[0].price === 145 && x.lines[0].source === 'LEVEL', x.lines[0]);
r = await jack('GET', `/customers/${C.id}/special-prices?history=true`);
check('ประวัติราคาพิเศษยังอยู่ (ไม่ลบ)', r.data.length === 2 && r.data.every((s) => s.endedAt && s.resetId));

// ---------- หน่วยถูกล็อกหลังใช้ในเอกสาร ----------
r = await call(null, 'POST', '/internal/units/lock', { unitIds: [unit('BOX').id], by: 'e2e' }, true);
check('internal: ล็อกหน่วยลัง', r.data.locked === 1, r);
r = await jack('PATCH', `/units/${unit('BOX').id}`, { containsQty: 2 });
check('หน่วยที่ล็อกแล้วเปลี่ยนตัวคูณไม่ได้', r.status === 400 || r.status === 409, r);
r = await jack('PATCH', `/units/${unit('DOZ').id}`, { containsQty: 10 });
check('แก้โหลที่ลังอ้างอยู่ (ลังล็อก) ก็ไม่ได้', r.status === 400 || r.status === 409, r);
r = await jack('PATCH', `/units/${unit('BOX').id}`, { grossWeightG: 1500000 });
check('แต่แก้น้ำหนักหน่วยที่ล็อกได้', ok(r), r.data);
r = await call(null, 'POST', '/internal/units/lock', { unitIds: [unit('BOX').id] }, false);
check('internal ไม่มี key → 401', r.status === 401);

// ---------- ป้าย ----------
r = await jack('POST', '/barcodes/labels', { items: [{ unitId: unit('BOX').id, copies: 3 }, { unitId: unit('BTL').id }] });
check('ข้อมูลพิมพ์ป้าย', ok(r) && r.data[0].copies === 3 && r.data[1].barcode === realBtl, r.data);

// ---------- ผู้ขาย + บัญชีธนาคาร ----------
r = await su('POST', '/suppliers', { kind: 'org', legalName: `E2E บริษัทยาทดสอบ ${stamp}`, taxId: ('8' + stamp + '000000').slice(0, 13), paymentTermDays: 30 });
check('สร้างผู้ขาย', ok(r) && /^S\d{5}$/.test(r.data.code), r.data);
const S = r.data;
r = await su('POST', `/suppliers/${S.id}/bank-accounts`, { bankCode: 'KBANK', accountNo: '123-4-56789-0', accountName: 'บจก.ทดสอบ' });
check('ขอเพิ่มบัญชี → pending + เลขบัญชีถูกปิดบัง', ok(r) && r.data.status === 'pending' && r.data.accountNo.endsWith('7890') && r.data.accountNo.includes('•'), r.data);
const bankId = r.data.id;
r = await jack('POST', `/bank-accounts/${bankId}/approve`, { approve: true });
check('อนุมัติบัญชีโดยคนอื่น', ok(r) && r.data.status === 'approved', r);
r = await call(null, 'POST', '/internal/supplier-bank-accounts', { supplierId: S.id }, true);
check('internal: ระบบจ่ายเงินเห็นเลขเต็มเฉพาะบัญชีที่อนุมัติ', r.data.length === 1 && r.data[0].accountNo === '1234567890', r.data);
r = await su('PUT', `/suppliers/${S.id}/products/${P.id}`, { supplierSku: 'SUP-' + stamp, purchaseUnitId: unit('BOX').id, moq: 5, leadTimeDays: 7, isPreferred: true });
check('ตั้งสินค้าของผู้ขาย (หน่วยซื้อ = ลัง)', ok(r), r.data);

// องค์กรเดียวเป็นทั้งลูกค้าและผู้ขาย → ใช้ party เดิม
r = await jack('POST', '/customers', { kind: 'org', legalName: S.party.legalName, taxId: S.party.taxId, customerType: 'WHOLESALE', priceLevel: 'P2' });
check('ผู้ขายที่เป็นลูกค้าด้วย ใช้ตัวตน (party) เดียวกัน', ok(r) && r.data.partyId === S.partyId, r.data);

// ---------- ปักหมุด (ขนส่ง) / น้ำหนัก (คลัง) / ชื่อหน่วยเฉพาะสินค้า / ประวัติ ----------
const tum = (...a) => call('tum', ...a); // ขนส่ง (transport)
const kla = (...a) => call('kla', ...a); // คลัง (warehouse)
r = await jack('POST', `/customers/${C.id}/addresses`, { kind: 'shipping', label: 'สาขา 2', line1: '2 ถ.ทดสอบ', province: 'นครปฐม' });
const A2 = r.data;
r = await jack('GET', '/customer-pins?q=' + C.code);
check('รายการที่อยู่ที่ยังไม่มีพิกัด (งานปักหมุด)', ok(r) && r.data.rows.some((x) => x.id === A2.id) && !r.data.rows.some((x) => x.lat != null), r.data);
r = await tum('PATCH', `/customers/${C.id}`, { version: 1, displayName: 'x' });
check('ขนส่งแก้ข้อมูลลูกค้าไม่ได้', r.status === 403, r);
r = await tum('PUT', `/customers/${C.id}/addresses/${A2.id}/location`, { lat: 13.82, lng: 100.06, geoSource: 'pin', pinNote: 'ร้านหัวมุม' });
check('ขนส่งปักหมุดได้ + บันทึกว่าใครปัก', ok(r) && Number(r.data.lat) === 13.82 && r.data.geoVerifiedBy === 'tum', r.data);
r = await ked('PUT', `/customers/${C.id}/addresses/${A2.id}/location`, { lat: 13.8, lng: 100.0, geoSource: 'pin' });
check('คนไม่มีสิทธิ์ปักหมุดไม่ได้', r.status === 403, r);
const btl = (await jack('GET', `/products/${P.id}`)).data.units.find((u) => u.uom.code === 'BTL');
r = await kla('PATCH', `/units/${btl.id}`, { version: btl.version, netWeightG: 600, grossWeightG: 625 });
check('คลังกรอกน้ำหนักสุทธิ/รวมกล่องได้', ok(r), r.data);
r = await kla('PATCH', `/units/${btl.id}`, { version: btl.version + 1, canSell: false });
check('คลังแก้อย่างอื่นนอกจากน้ำหนัก/ขนาดไม่ได้', r.status === 403, r);
r = await jack('PATCH', `/units/${unit('BOX').id}`, { version: (await jack('GET', `/products/${P.id}`)).data.units.find((u) => u.uom.code === 'BOX').version, label: 'ลังใหญ่ 24 โหล' });
x = (await jack('GET', `/products/${P.id}/breakdown?qtyBase=1730`)).data;
check('ชื่อหน่วยเฉพาะสินค้าใช้ในการแตกหน่วย', ok(r) && JSON.stringify(x).includes('ลังใหญ่ 24 โหล'), x);
const ean = (body) => { let s = 0; for (let i = 0; i < 12; i++) s += Number(body[11 - i]) * (i % 2 === 0 ? 3 : 1); return body + ((10 - (s % 10)) % 10); };
r = await jack('POST', `/units/${unit('PACK').id}/barcodes`, { code: ean('886' + stamp + '321') });
check('เพิ่มบาร์โค้ดจริงให้แพ็ค', ok(r), r.data);
r = await jack('GET', `/audit?scope=PRODUCT&scopeRef=${P.id}&take=200`);
const acts = (r.data.rows || []).map((x) => x.action);
check('ประวัติรวมของสินค้า: สร้าง + หน่วย + บาร์โค้ด + ราคา + ใครทำ', ok(r) && acts.some((a) => a.startsWith('สร้างสินค้า')) && acts.includes('แก้หน่วย') && acts.includes('ตั้งราคา') && acts.some((a) => a.includes('บาร์โค้ด')) && r.data.rows.some((x) => x.actor === 'kla'), acts);
r = await jack('GET', `/audit?scope=CUSTOMER&scopeRef=${C.id}&take=200`);
check('ประวัติรวมของลูกค้า: ปักหมุดโดยขนส่ง + ราคาพิเศษ', ok(r) && r.data.rows.some((x) => x.action === 'ปักหมุด' && x.actor === 'tum') && r.data.rows.some((x) => x.action.startsWith('ตั้งราคาพิเศษ')), r.data.rows?.map((x) => x.action));
r = await jack('GET', '/audit/facets');
check('ตัวกรองประวัติ: รายชื่อคนทำ', ok(r) && r.data.actors.includes('tum'), r.data);

// ---------- ลูกค้าที่เดียว: สมัครทาง ecommerce → รออนุมัติ → อนุมัติ / คำขอแก้ (VAL-0014) ----------
const FEED = process.env.ECOMMERCE_FEED_KEY;
if (FEED && FEED.length >= 32) {
  const ext = async (method, path, body, key = FEED) => {
    const res = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', 'x-api-key': key }, body: body === undefined ? undefined : JSON.stringify(body) });
    const t = await res.text();
    let data; try { data = JSON.parse(t); } catch { data = t; }
    return { status: res.status, data };
  };
  r = await ext('POST', '/ext/customers/signup', { username: 'x' }, 'wrong'.padEnd(40, 'x'));
  check('ช่อง ecommerce: key ผิด = 403', r.status === 403, r);
  const uname = 'e2e' + stamp;
  r = await ext('POST', '/ext/customers/signup', { username: uname, password: 'ไม่ควรเก็บ', storeName: 'E2E ร้านยาสมัครเว็บ ' + stamp, firstName: 'สมหญิง', lastName: 'ทดสอบ', phone: '09' + stamp + '11', address: '9 ถ.เว็บ', latitude: 13.75, longitude: 100.5, storefrontPhoto: 'https://img.example/s.jpg', customerType: 'ลูกค้าร้านยา', reference: 'Google' });
  check('สมัครทาง ecommerce → สร้างทันที สถานะรออนุมัติ + coreCusId', ok(r) && r.data.approval === 'pending' && /^[0-9a-f-]{36}$/.test(r.data.coreCusId), r.data);
  const SG = r.data;
  r = await ext('POST', '/ext/customers/signup', { username: uname.toUpperCase(), storeName: 'ซ้ำ' });
  check('username ซ้ำ (ไม่สนตัวพิมพ์) = 409', r.status === 409, r);
  r = await ext('POST', '/ext/customers/signup', { username: uname + 'b', firstName: 'คนซ้ำเบอร์', phone: '+66 9' + stamp + '11' });
  check('เบอร์ซ้ำลูกค้าเดิม → ยังสมัครได้ แต่ติดธงอาจซ้ำ', ok(r) && r.data.possibleDuplicates >= 1, r.data);
  const SG2 = r.data;
  r = await jack('GET', `/customers/${SG.customerId}`);
  check('ลูกค้าสมัครใหม่: ระดับราคา P4 ประเภทร้านยา ไม่มีรหัสผ่านในข้อมูลหลัก', ok(r) && r.data.priceLevel.code === 'P4' && r.data.customerType.code === 'PHARMACY' && !JSON.stringify(r.data).includes('ไม่ควรเก็บ'), r.data);
  r = await su('GET', '/customer-requests');
  const sreq = (r.data.rows || []).find((x) => x.customerId === SG.customerId);
  check('แท็บรออนุมัติเห็นคำขอสมัคร + ค่าปัจจุบัน', ok(r) && sreq?.kind === 'signup' && sreq.current.storefrontPhoto === 'https://img.example/s.jpg', r.data);
  r = await tum('GET', '/customer-requests');
  check('คนไม่มีสิทธิ์ customer.approve ดูแท็บรออนุมัติไม่ได้', r.status === 403, r);
  r = await ext('POST', `/ext/customers/${SG.coreCusId}/update-request`, { phone: '0811111111' });
  check('ขอแก้ระหว่างยังไม่อนุมัติได้ (คำขอแยก)', ok(r) && r.data.status === 'pending', r.data);
  r = await jack('POST', `/customer-requests/${sreq.id}/approve`, { priceLevel: 'P3', salesRepUser: 'su' });
  check('อนุมัติลูกค้าสมัครใหม่ + ตั้งระดับราคา/เซลล์', ok(r), r.data);
  r = await jack('POST', `/customer-requests/${sreq.id}/approve`, {});
  check('อนุมัติซ้ำไม่ได้', r.status === 400, r);
  r = await ext('POST', `/ext/customers/${SG.coreCusId}/update-request`, { phone: '0822222222', address: '10 ถ.ใหม่', lineId: 'newline' });
  check('คำขอแก้ใหม่ → คำขอเก่า superseded', ok(r) && r.data.superseded && r.data.fields.length === 3, r.data);
  const ureq = r.data.requestId;
  r = await jack('GET', `/customers/${SG.customerId}`);
  check('คำขอแก้ยังไม่แตะข้อมูลหลัก', r.data.party.contacts[0].phone === '09' + stamp + '11', r.data.party.contacts);
  r = await jack('POST', `/customer-requests/${ureq}/approve`, { fields: ['phone', 'lineId', 'email'] });
  check('อนุมัติได้เฉพาะช่องที่ลูกค้าขอ', r.status === 400, r);
  r = await jack('POST', `/customer-requests/${ureq}/approve`, { fields: ['phone', 'lineId'] });
  r = await jack('GET', `/customers/${SG.customerId}`);
  check('อนุมัติบางช่อง: เบอร์/LINE เปลี่ยน ที่อยู่ไม่เปลี่ยน', r.data.party.contacts[0].phone === '0822222222' && r.data.party.contacts[0].lineId === 'newline' && r.data.party.addresses[0].line1 === '9 ถ.เว็บ', r.data.party);
  r = await jack('GET', `/audit?scope=CUSTOMER&scopeRef=${SG.customerId}&take=50`);
  const lg = (r.data.rows || []).find((x) => x.action.startsWith('อนุมัติคำขอแก้'));
  check('log ละเอียด: ค่าเดิม → ใหม่ทีละช่อง', lg && JSON.stringify(lg.detail.changes).includes('0822222222') && JSON.stringify(lg.detail.changes).includes('"from"'), lg);
  r = await jack('POST', `/customer-requests/${(await su('GET', '/customer-requests')).data.rows.find((x) => x.customerId === SG2.customerId).id}/reject`, { reason: ' ' });
  check('ไม่อนุมัติต้องมีเหตุผล', r.status === 400, r);
  const r2 = (await su('GET', '/customer-requests')).data.rows.find((x) => x.customerId === SG2.customerId);
  r = await jack('POST', `/customer-requests/${r2.id}/reject`, { reason: 'ซ้ำกับลูกค้าเดิม' });
  r = await jack('GET', `/customers/${SG2.customerId}`);
  check('ไม่อนุมัติสมัคร → approval rejected + ปิดใช้', r.data.approval === 'rejected' && r.data.status === 'inactive', r.data);
  r = await ext('POST', `/ext/customers/${SG.coreCusId}/coin`, { coin: 120.5, at: new Date().toISOString() });
  check('รับยอดเหรียญจาก ecommerce', ok(r) && r.data.status === 'ok', r.data);
  r = await ext('GET', `/feed/customers?since=${encodeURIComponent(new Date(Date.now() - 600000).toISOString())}&limit=500`);
  const fc = (r.data.items || []).find((x) => x.coreCusId === SG.coreCusId);
  check('feed ลูกค้า: ผลอนุมัติ + ระดับราคา + ข้อมูลล่าสุด', ok(r) && fc?.approval === 'approved' && fc.priceLevel === 'P3' && fc.profile.phone === '0822222222' && fc.account.username === uname, fc || r.data);
  r = await jack('GET', '/customer-core-sync');
  check('สถานะคิวส่งลูกค้ากลับ core (ปิดอยู่ = รอในคิว)', ok(r) && r.data.pending >= 1, r.data);
} else console.log('(ข้ามช่องลูกค้า ecommerce — ไม่ได้ตั้ง ECOMMERCE_FEED_KEY)');

console.log(failed ? `\n✗ ไม่ผ่าน ${failed} ข้อ` : '\nผ่านทั้งหมด');
process.exit(failed ? 1 : 0);
