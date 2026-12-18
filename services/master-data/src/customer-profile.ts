// ลูกค้าที่เดียว (VAL-0014 / VAL-0015) — ส่วนที่ไม่ผูก HTTP (ทดสอบได้): รูป "profile" ของลูกค้า, แปลงจาก payload ของ ecommerce,
// เทียบค่าเดิม→ใหม่ทีละช่อง (log ละเอียด C-06), เขียนลงข้อมูลหลัก, และรูปที่ส่งให้ core
//
// profile = ช่องที่ ecommerce ขอแก้ได้ (ประเภท/ระดับราคา/เซลล์ admin ตั้งเองในหน้าข้อมูลหลัก ไม่อยู่ในนี้)
import { CORE_CUSTOMER_TYPE } from './tools/core-map';
import { need } from './common/http';
import { Tx } from './common/prisma.service';

export const PROFILE_FIELDS = ['displayName', 'kind', 'taxId', 'contactName', 'phone', 'email', 'lineId', 'address', 'address2', 'lat', 'lng', 'businessLicense', 'storefrontPhoto', 'reference'] as const;
export type ProfileField = (typeof PROFILE_FIELDS)[number];
export type Profile = Partial<Record<ProfileField, string | number | null>>;

export const FIELD_LABEL: Record<ProfileField, string> = {
  displayName: 'ชื่อร้าน/ชื่อลูกค้า', kind: 'บุคคล/นิติบุคคล', taxId: 'เลขประจำตัวผู้เสียภาษี', contactName: 'ชื่อผู้ติดต่อ', phone: 'เบอร์โทร', email: 'อีเมล', lineId: 'LINE',
  address: 'ที่อยู่', address2: 'ที่อยู่ (ต่อ)', lat: 'ละติจูด', lng: 'ลองจิจูด', businessLicense: 'รูปใบอนุญาต', storefrontPhoto: 'รูปหน้าร้าน', reference: 'รู้จักร้านจาก',
};

const norm = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();
const has = (b: any, k: string) => b && Object.prototype.hasOwnProperty.call(b, k);
const cut = (v: unknown, max: number, label: string) => {
  const s = norm(v);
  need(s.length <= max, `${label} ยาวเกิน ${max} ตัว`);
  return s || null;
};

// เบอร์โทรเทียบกันด้วยตัวเลขล้วน (+66 → 0) — แบบเดียวกับสมัครสมาชิกหน้าร้าน
export const phoneDigits = (v: unknown) => {
  const d = String(v ?? '').replace(/\D/g, '');
  return d.startsWith('66') && d.length === 11 ? '0' + d.slice(2) : d;
};

// payload จาก ecommerce (ชื่อช่องแบบตาราง customer ของ core) → profile เฉพาะช่องที่ส่งมา
// ชื่อ: ส่ง storeName / titleName / firstName / lastName ชุดใดชุดหนึ่งมา = คำนวณชื่อใหม่ทั้งชุด (ช่องที่ไม่ส่งถือว่าว่าง)
export function extProfile(b: any): Profile {
  need(b && typeof b === 'object', 'ข้อมูลไม่ครบ');
  const p: Profile = {};
  if (['storeName', 'titleName', 'firstName', 'lastName'].some((k) => has(b, k))) {
    const person = norm([b.titleName, b.firstName, b.lastName].filter(Boolean).join(' '));
    const store = norm(b.storeName);
    need(person || store, 'ต้องมีชื่อหรือชื่อร้าน');
    p.displayName = cut(store || person, 250, 'ชื่อ');
    p.kind = store ? 'org' : 'person';
    p.contactName = cut(person || store, 150, 'ชื่อผู้ติดต่อ');
  }
  if (has(b, 'taxId')) {
    p.taxId = cut(b.taxId, 13, 'เลขภาษี');
    need(!p.taxId || /^\d{13}$/.test(String(p.taxId)), 'เลขประจำตัวผู้เสียภาษีต้องเป็นตัวเลข 13 หลัก');
  }
  if (has(b, 'phone')) p.phone = cut(b.phone, 30, 'เบอร์โทร');
  if (has(b, 'email')) p.email = cut(b.email, 150, 'อีเมล');
  if (has(b, 'lineId')) p.lineId = cut(b.lineId, 80, 'LINE');
  if (has(b, 'address')) p.address = cut(b.address, 250, 'ที่อยู่');
  if (has(b, 'address2')) p.address2 = cut(b.address2, 250, 'ที่อยู่ (ต่อ)');
  if (has(b, 'latitude') || has(b, 'longitude')) {
    const lat = b.latitude === null || b.latitude === '' || b.latitude === undefined ? null : Number(b.latitude);
    const lng = b.longitude === null || b.longitude === '' || b.longitude === undefined ? null : Number(b.longitude);
    const ok = lat !== null && lng !== null && Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
    need(ok || (lat === null && lng === null) || (lat === 0 && lng === 0), 'พิกัดไม่ถูกต้อง (ต้องส่ง latitude และ longitude คู่กัน)');
    p.lat = ok ? Math.round(lat! * 1e6) / 1e6 : null;
    p.lng = ok ? Math.round(lng! * 1e6) / 1e6 : null;
  }
  if (has(b, 'businessLicense')) p.businessLicense = cut(b.businessLicense, 500, 'รูปใบอนุญาต');
  if (has(b, 'storefrontPhoto')) p.storefrontPhoto = cut(b.storefrontPhoto, 500, 'รูปหน้าร้าน');
  if (has(b, 'reference')) p.reference = cut(b.reference, 200, 'รู้จักร้านจาก');
  return p;
}

export const PROFILE_INCLUDE = {
  party: { include: { addresses: { where: { active: true }, orderBy: [{ isDefault: 'desc' as const }, { kind: 'desc' as const }] }, contacts: { where: { active: true }, orderBy: { name: 'asc' as const } } } },
  documents: { where: { active: true }, orderBy: { createdAt: 'desc' as const } },
  account: true,
  customerType: true,
  priceLevel: true,
};

// ที่อยู่/ผู้ติดต่อหลักที่ profile ใช้: ที่อยู่ส่งของที่เป็นค่าเริ่ม (ไม่มี = ตัวแรก), ผู้ติดต่อตัวแรก
const mainAddress = (c: any) => (c.party?.addresses || []).find((a: any) => a.kind === 'shipping' && a.isDefault) || (c.party?.addresses || [])[0] || null;
const mainContact = (c: any) => (c.party?.contacts || [])[0] || null;
const docUrl = (c: any, kind: string) => (c.documents || []).find((d: any) => d.kind === kind && d.active !== false)?.url ?? null;

export function profileOf(c: any): Required<Profile> {
  const a = mainAddress(c);
  const k = mainContact(c);
  return {
    displayName: c.displayName,
    kind: c.party?.kind ?? 'org',
    taxId: c.party?.taxId ?? null,
    contactName: k?.name ?? null,
    phone: k?.phone ?? null,
    email: k?.email ?? null,
    lineId: k?.lineId ?? null,
    address: a?.line1 ?? null,
    address2: a?.line2 ?? null,
    lat: a?.lat === null || a?.lat === undefined ? null : Number(a.lat),
    lng: a?.lng === null || a?.lng === undefined ? null : Number(a.lng),
    businessLicense: docUrl(c, 'business_license'),
    storefrontPhoto: docUrl(c, 'storefront_photo'),
    reference: c.account?.reference ?? null,
  };
}

const same = (f: string, a: unknown, b: unknown) => {
  if ((f === 'lat' || f === 'lng') && a !== null && b !== null && a !== undefined && b !== undefined) return Math.abs(Number(a) - Number(b)) < 5e-7;
  return norm(a) === norm(b);
};

// [{field, label, from, to}] เฉพาะช่องที่ส่งมาและต่างจากเดิม
export function diffProfile(cur: Profile, next: Profile) {
  return (Object.keys(next) as ProfileField[]).filter((f) => PROFILE_FIELDS.includes(f) && !same(f, cur[f], next[f])).map((f) => ({ field: f, label: FIELD_LABEL[f], from: cur[f] ?? null, to: next[f] ?? null }));
}

// เขียน profile (บางช่อง) ลงข้อมูลหลัก — ผู้เรียกต้อง audit + emit เอง
export async function applyProfile(tx: Tx, customerId: string, p: Profile, by: string) {
  const db = tx as any;
  const c = await db.customer.findUnique({ where: { id: customerId }, include: PROFILE_INCLUDE });
  need(c, 'ไม่พบลูกค้า');
  const party: any = {};
  if (has(p, 'displayName') && p.displayName) party.legalName = p.displayName;
  if (has(p, 'kind') && p.kind) party.kind = p.kind;
  if (has(p, 'taxId')) {
    party.taxId = p.taxId || null;
    party.branchNo = p.taxId ? c.party.branchNo || '00000' : c.party.branchNo;
  }
  if (Object.keys(party).length) await db.party.update({ where: { id: c.partyId }, data: party });
  if (has(p, 'displayName') && p.displayName) await db.customer.update({ where: { id: customerId }, data: { displayName: p.displayName } });

  const addr: any = {};
  if (has(p, 'address')) addr.line1 = p.address || '(ไม่มีที่อยู่)';
  if (has(p, 'address2')) addr.line2 = p.address2 || null;
  if (has(p, 'lat') || has(p, 'lng')) {
    addr.lat = p.lat ?? null;
    addr.lng = p.lng ?? null;
    addr.geoSource = p.lat === null || p.lat === undefined ? null : 'manual';
    addr.geoVerifiedAt = p.lat === null || p.lat === undefined ? null : new Date();
    addr.geoVerifiedBy = p.lat === null || p.lat === undefined ? null : by.slice(0, 100);
  }
  if (Object.keys(addr).length) {
    const a = mainAddress(c);
    if (a) await db.partyAddress.update({ where: { id: a.id }, data: addr });
    else if (p.address || p.lat != null) await db.partyAddress.create({ data: { partyId: c.partyId, kind: 'shipping', isDefault: true, line1: '(ไม่มีที่อยู่)', ...addr } });
  }

  const con: any = {};
  for (const k of ['phone', 'email', 'lineId'] as const) if (has(p, k)) con[k] = p[k] || null;
  if (has(p, 'contactName') && p.contactName) con.name = p.contactName;
  if (Object.keys(con).length) {
    const k = mainContact(c);
    if (k) await db.partyContact.update({ where: { id: k.id }, data: con });
    else if (con.phone || con.email || con.lineId) await db.partyContact.create({ data: { partyId: c.partyId, name: (p.contactName || p.displayName || c.displayName).slice(0, 150), ...con } });
  }

  for (const [f, kind] of [['businessLicense', 'business_license'], ['storefrontPhoto', 'storefront_photo']] as const) {
    if (!has(p, f)) continue;
    await db.customerDocument.updateMany({ where: { customerId, kind, active: true }, data: { active: false } });
    if (p[f]) await db.customerDocument.create({ data: { customerId, kind, url: String(p[f]), submittedBy: by.slice(0, 100) } });
  }
  if (has(p, 'reference')) await db.customerAccount.upsert({ where: { customerId }, create: { customerId, reference: p.reference || null }, update: { reference: p.reference || null } });
  await db.customer.update({ where: { id: customerId }, data: { version: { increment: 1 } } });
}

// ---------- ส่ง core ----------
export const customerCoreSyncOn = () => process.env.CUSTOMER_CORE_SYNC_ENABLED === 'true';

// เรียกใน transaction เดียวกับที่แก้ลูกค้า (emitCustomer เรียกให้ทุกครั้ง)
export async function queueCustomerCoreSync(tx: Tx, customerId: string) {
  await (tx as any).customerCoreSync.upsert({ where: { customerId }, create: { customerId }, update: { queuedAt: new Date(), attempts: 0 } });
}

const TYPE_TO_CORE = Object.fromEntries(Object.entries(CORE_CUSTOMER_TYPE).map(([name, code]) => [code, name]));

// R15-C3: pending → 'pending' (ห้ามล็อกอิน), rejected → 'no', approved → 'yes' เฉพาะลูกค้าที่มีบัญชี ecommerce
// ลูกค้าเดิมที่ไม่มีบัญชี (C-05: New 11,149 ราย = ลูกค้าปกติ) → ไม่ส่ง confirm (คงค่าเดิมใน core)
export function coreConfirm(c: { approval: string; account?: { username?: string | null } | null }) {
  if (c.approval === 'pending') return 'pending';
  if (c.approval === 'rejected') return 'no';
  return c.account?.username ? 'yes' : undefined;
}

// รูปที่ส่ง PUT core /api/customer-sync/:cusId — ไม่มี username / password / coin (ecommerce ดูแล)
export function customerCorePayload(c: any) {
  const p = profileOf(c);
  const lv = /^P(\d+)$/.exec(c.priceLevel?.code || '');
  const confirm = coreConfirm(c);
  return {
    cusIdMembersoft: c.legacyCode || c.code, // ลูกค้าใหม่ที่ไม่มีรหัส MemberSoft → ใช้รหัสของข้อมูลหลัก (C-03)
    fullName: p.kind === 'person' ? p.displayName : p.contactName,
    storeName: p.kind === 'org' ? p.displayName : null,
    address: p.address,
    address2: p.address2,
    phone: p.phone,
    lineId: p.lineId,
    email: p.email,
    businessLicense: p.businessLicense,
    storefrontPhoto: p.storefrontPhoto,
    latitude: p.lat,
    longitude: p.lng,
    typeName: TYPE_TO_CORE[c.customerType?.code] || c.customerType?.name || null,
    priceKey: lv ? lv[1] : null,
    ...(confirm ? { confirm } : {}),
    ...(c.account ? { reference: p.reference } : {}),
  };
}
