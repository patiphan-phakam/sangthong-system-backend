// ลูกค้า ผู้ขาย และสิ่งที่ใช้ร่วม (ตัวตนตามกฎหมาย = party, ที่อยู่พร้อมพิกัด, ผู้ติดต่อ)
// องค์กรเดียวเป็นทั้งลูกค้าและผู้ขายได้: เลขภาษี+สาขาเดียวกัน → ใช้ party เดิม
import { Body, Controller, ForbiddenException, Get, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { Actor, Can, CurrentActor, can } from './common/auth';
import { audit } from './common/audit';
import { need, optStr, str } from './common/http';
import { PrismaService, Tx } from './common/prisma.service';
import { Events } from './outbox';
import { diffProfile, profileOf, PROFILE_INCLUDE, queueCustomerCoreSync } from './customer-profile';
import { bool, found, isUuid, nextCode, optNum, sameVersion } from './support';

const STATUSES = ['active', 'inactive', 'discontinued'];
const TAX_ID = /^\d{13}$/;
const PARTY_INCLUDE = { addresses: { where: { active: true }, orderBy: [{ isDefault: 'desc' as const }] }, contacts: { where: { active: true } } };
const CUSTOMER_INCLUDE = {
  party: { include: PARTY_INCLUDE },
  customerType: true,
  priceLevel: true,
  defaultChannel: true,
  credit: true,
  groups: { where: { effectiveTo: null }, include: { group: true } },
};
const SUPPLIER_INCLUDE = {
  party: { include: PARTY_INCLUDE },
  purchaseTax: true,
  bankAccounts: { where: { active: true }, orderBy: { requestedAt: 'desc' as const } },
};

export function partyFields(b: any) {
  need(['person', 'org'].includes(b.kind ?? 'org'), 'kind ต้องเป็น person หรือ org');
  const taxId = optStr(b.taxId, 13);
  need(!taxId || TAX_ID.test(taxId), 'เลขประจำตัวผู้เสียภาษีต้องเป็นตัวเลข 13 หลัก');
  const branchNo = optStr(b.branchNo, 5);
  need(!branchNo || /^\d{5}$/.test(branchNo), 'เลขสาขาต้องเป็นตัวเลข 5 หลัก (00000 = สำนักงานใหญ่)');
  return { kind: b.kind ?? 'org', legalName: str(b.legalName ?? b.displayName, 'ชื่อตามกฎหมาย', 250), taxId, branchNo: taxId ? branchNo ?? '00000' : branchNo };
}

const scopeOf = (owner: 'customers' | 'suppliers', id: string): [string, string] => [owner === 'customers' ? 'CUSTOMER' : 'SUPPLIER', id];

export function addressFields(b: any, partial: boolean) {
  const d: any = {};
  if (!partial || b.kind !== undefined) {
    need(['billing', 'shipping', 'office'].includes(b.kind), 'ประเภทที่อยู่ต้องเป็น billing / shipping / office');
    d.kind = b.kind;
  }
  if (!partial || b.line1 !== undefined) d.line1 = str(b.line1, 'ที่อยู่', 250);
  for (const [k, max] of [['label', 80], ['line2', 250], ['subdistrict', 80], ['district', 80], ['province', 80], ['pinNote', 300], ['photoUrl', 500], ['transportLineRef', 40]] as const)
    if (b[k] !== undefined) d[k] = optStr(b[k], max);
  if (b.postcode !== undefined) {
    d.postcode = optStr(b.postcode, 5);
    need(!d.postcode || /^\d{5}$/.test(d.postcode), 'รหัสไปรษณีย์ต้องเป็นตัวเลข 5 หลัก');
  }
  if (b.isDefault !== undefined) d.isDefault = bool(b.isDefault, false);
  if (b.lat !== undefined || b.lng !== undefined) {
    const lat = optNum(b.lat);
    const lng = optNum(b.lng);
    need((lat === null) === (lng === null), 'ต้องส่ง lat และ lng คู่กัน');
    need(lat === null || (lat >= -90 && lat <= 90 && lng! >= -180 && lng! <= 180), 'พิกัดไม่ถูกต้อง');
    d.lat = lat;
    d.lng = lng;
    if (lat !== null) {
      need(['pin', 'gps', 'geocode', 'manual'].includes(b.geoSource), 'ระบุที่มาของพิกัด geoSource: pin / gps / geocode / manual');
      d.geoSource = b.geoSource;
    } else d.geoSource = null;
  }
  return d;
}

export function contactFields(b: any, partial: boolean) {
  const d: any = {};
  if (!partial || b.name !== undefined) d.name = str(b.name, 'ชื่อผู้ติดต่อ', 150);
  for (const [k, max] of [['role', 80], ['phone', 30], ['email', 150], ['lineId', 80]] as const) if (b[k] !== undefined) d[k] = optStr(b[k], max);
  if (b.active !== undefined) d.active = bool(b.active, true);
  return d;
}

// ค่าเดิม → ใหม่ทุกช่อง (VAL-0014 C-06: log ละเอียด)
export function customerChanges(before: any, after: any) {
  const extra = (c: any) => ({ code: c.code, legacyCode: c.legacyCode, status: c.status, approval: c.approval, customerType: c.customerType?.code, priceLevel: c.priceLevel?.code, salesRepUser: c.salesRepUser, defaultChannel: c.defaultChannel?.code ?? null, note: c.note, branchNo: c.party?.branchNo ?? null });
  const b = { ...profileOf(before), ...extra(before) } as any;
  const a = { ...profileOf(after), ...extra(after) } as any;
  return [...diffProfile(b, a), ...Object.keys(extra(after)).filter((k) => String(b[k] ?? '') !== String(a[k] ?? '')).map((k) => ({ field: k, from: b[k] ?? null, to: a[k] ?? null }))];
}

export async function emitCustomer(tx: Tx, events: Events, id: string) {
  const c: any = await tx.customer.findUnique({ where: { id }, include: CUSTOMER_INCLUDE });
  await events.emit(tx, 'customer.upserted', id, c.version, {
    customer: { id: c.id, code: c.code, legacyCode: c.legacyCode, displayName: c.displayName, status: c.status, approval: c.approval, customerType: c.customerType.code, priceLevel: c.priceLevel.code, taxId: c.party.taxId, branchNo: c.party.branchNo, addresses: c.party.addresses, contacts: c.party.contacts },
  });
  await queueCustomerCoreSync(tx, id); // ลูกค้าที่เดียว: ทุกการแก้ → ส่ง core (ส่งจริงเมื่อเปิด CUSTOMER_CORE_SYNC_ENABLED)
  return c;
}

@Controller()
export class PartiesController {
  constructor(private prisma: PrismaService, private events: Events) {}

  private async refId(tx: Tx, model: string, v: unknown, what: string): Promise<string | null> {
    if (v === undefined || v === null || v === '') return null;
    const row = isUuid(v) ? await (tx as any)[model].findUnique({ where: { id: v } }) : await (tx as any)[model].findUnique({ where: { code: String(v).toUpperCase() } });
    return found(row, what).id;
  }

  // ใช้ party เดิมถ้าเลขภาษี+สาขาตรงกัน (เช่น ผู้ขายที่เป็นลูกค้าด้วย) — แต่ต้องยังไม่มีบทบาทเดียวกันอยู่
  private async partyFor(tx: Tx, b: any, role: 'customer' | 'supplier') {
    const data = partyFields(b);
    if (data.taxId) {
      const existing = await tx.party.findFirst({ where: { taxId: data.taxId, branchNo: data.branchNo }, include: { customer: true, supplier: true } });
      if (existing) {
        const dup = existing[role];
        need(!dup, `เลขภาษี ${data.taxId} สาขา ${data.branchNo} มี${role === 'customer' ? 'ลูกค้า' : 'ผู้ขาย'} ${dup?.code} อยู่แล้ว`);
        return existing.id;
      }
    }
    return (await tx.party.create({ data })).id;
  }

  private async addChildren(tx: Tx, partyId: string, b: any) {
    for (const x of Array.isArray(b.addresses) ? b.addresses : []) await tx.partyAddress.create({ data: { partyId, ...addressFields(x, false), geoVerifiedAt: x.lat != null ? new Date() : null } });
    for (const x of Array.isArray(b.contacts) ? b.contacts : []) await tx.partyContact.create({ data: { partyId, ...contactFields(x, false) } });
  }

  // ---------- ลูกค้า ----------
  // q: รหัส / รหัส Membersoft / ชื่อ / เลขภาษี / เบอร์โทร
  @Get('customers')
  async customers(@Query('q') q?: string, @Query('take') take?: string, @Query('skip') skip?: string) {
    const t = (q || '').trim();
    const where: any = { deletedAt: null };
    if (t)
      where.OR = [
        { code: { equals: t.toUpperCase() } },
        { legacyCode: t },
        { displayName: { contains: t, mode: 'insensitive' } },
        { party: { legalName: { contains: t, mode: 'insensitive' } } },
        { party: { taxId: t } },
        { party: { contacts: { some: { phone: { contains: t } } } } },
      ];
    const [rows, total] = await Promise.all([
      this.prisma.customer.findMany({ where, include: { customerType: true, priceLevel: true }, orderBy: { code: 'asc' }, take: Math.min(200, Number(take) || 50), skip: Number(skip) || 0 }),
      this.prisma.customer.count({ where }),
    ]);
    return { total, rows };
  }

  @Get('customers/:id')
  async customer(@Param('id') id: string) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    return found(await this.prisma.customer.findUnique({ where: { id }, include: CUSTOMER_INCLUDE }), 'ลูกค้า');
  }

  // { kind, legalName, taxId?, branchNo?, displayName?, customerType: 'PHARMACY', priceLevel: 'P3', defaultChannel?, salesRepUser?, legacyCode?, note?, addresses?: [...], contacts?: [...], groups?: [ids] }
  @Post('customers')
  @Can('customer.manage')
  async createCustomer(@Body() b: any, @CurrentActor() a: Actor) {
    need(b && typeof b === 'object', 'ข้อมูลไม่ครบ');
    return this.prisma.$transaction(async (tx) => {
      const partyId = await this.partyFor(tx, b, 'customer');
      const data = await this.customerFields(tx, b, false);
      const code = await nextCode(tx, 'CUSTOMER');
      const c = await tx.customer.create({ data: { ...data, partyId, code, displayName: data.displayName ?? str(b.legalName, 'ชื่อลูกค้า', 250) } as any });
      await this.addChildren(tx, partyId, b);
      if (Array.isArray(b.groups)) await this.saveGroups(tx, c.id, b.groups);
      await audit(tx, a.username, 'CUSTOMER', c.id, `สร้างลูกค้า ${code}`, b);
      return this.emitCustomer(tx, c.id);
    });
  }

  private async customerFields(tx: Tx, b: any, partial: boolean) {
    const d: any = {};
    if (b.displayName !== undefined) d.displayName = str(b.displayName, 'ชื่อที่แสดง', 250);
    if (b.legacyCode !== undefined) d.legacyCode = optStr(b.legacyCode, 30);
    if (b.salesRepUser !== undefined) d.salesRepUser = optStr(b.salesRepUser, 100);
    if (b.note !== undefined) d.note = optStr(b.note, 2000);
    if (!partial || b.customerType !== undefined) d.customerTypeId = found(await this.refId(tx, 'customerType', b.customerType ?? 'RETAIL', 'ประเภทลูกค้า'), 'ประเภทลูกค้า');
    if (!partial || b.priceLevel !== undefined) d.priceLevelId = found(await this.refId(tx, 'priceLevel', b.priceLevel ?? 'P1', 'ระดับราคา'), 'ระดับราคา');
    if (b.defaultChannel !== undefined) d.defaultChannelId = await this.refId(tx, 'salesChannel', b.defaultChannel, 'ช่องทาง');
    if (b.status !== undefined) {
      need(STATUSES.includes(b.status), 'สถานะไม่ถูกต้อง');
      d.status = b.status;
    }
    return d;
  }

  private async emitCustomer(tx: Tx, id: string) {
    return emitCustomer(tx, this.events, id);
  }

  // แก้ข้อมูลลูกค้า (รวมชื่อตามกฎหมาย/เลขภาษีที่ party) — ส่ง version ที่อ่านไปด้วย
  @Patch('customers/:id')
  @Can('customer.manage')
  async updateCustomer(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      const c = found(await tx.customer.findUnique({ where: { id }, include: { party: true } }), 'ลูกค้า');
      sameVersion(c.version, b.version);
      const before: any = await tx.customer.findUnique({ where: { id }, include: { ...PROFILE_INCLUDE, defaultChannel: true } });
      const data = await this.customerFields(tx, b, true);
      if (b.legalName !== undefined || b.taxId !== undefined || b.branchNo !== undefined || b.kind !== undefined)
        await tx.party.update({ where: { id: c.partyId }, data: partyFields({ kind: c.party.kind, legalName: c.party.legalName, taxId: c.party.taxId, branchNo: c.party.branchNo, ...b }) });
      await tx.customer.update({ where: { id }, data: { ...data, version: { increment: 1 } } });
      const after: any = await tx.customer.findUnique({ where: { id }, include: { ...PROFILE_INCLUDE, defaultChannel: true } });
      await audit(tx, a.username, 'CUSTOMER', id, 'แก้ลูกค้า', { request: b, changes: customerChanges(before, after) });
      return this.emitCustomer(tx, id);
    });
  }

  // กลุ่มลูกค้า (หลายกลุ่มได้) — ส่งทั้งชุด; กลุ่มที่หลุดออกปิดด้วย effective_to (เก็บประวัติ)
  @Put('customers/:id/groups')
  @Can('customer.manage')
  async groups(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      found(await tx.customer.findUnique({ where: { id } }), 'ลูกค้า');
      await this.saveGroups(tx, id, b?.groups);
      await tx.customer.update({ where: { id }, data: { version: { increment: 1 } } });
      await audit(tx, a.username, 'CUSTOMER', id, 'ตั้งกลุ่มลูกค้า', b?.groups);
      return this.emitCustomer(tx, id);
    });
  }

  private async saveGroups(tx: Tx, customerId: string, list: any) {
    need(Array.isArray(list) && list.length <= 50, 'groups ต้องเป็นรายการ');
    const ids: string[] = [];
    for (const g of list) ids.push((await this.refId(tx, 'customerGroup', g, `กลุ่มลูกค้า ${g}`))!);
    const now = new Date();
    const cur = await tx.customerGroupMember.findMany({ where: { customerId, effectiveTo: null } });
    for (const m of cur) if (!ids.includes(m.groupId)) await tx.customerGroupMember.update({ where: { customerId_groupId_effectiveFrom: { customerId, groupId: m.groupId, effectiveFrom: m.effectiveFrom } }, data: { effectiveTo: now } });
    for (const g of ids) if (!cur.some((m) => m.groupId === g)) await tx.customerGroupMember.create({ data: { customerId, groupId: g, effectiveFrom: now } });
  }

  // เครดิต (โครงไว้ ใส่ข้อมูลจริงทีหลัง) — ยอดหนี้คงค้างมาจากระบบลูกหนี้ ไม่เก็บที่นี่
  @Put('customers/:id/credit')
  @Can('customer_credit.manage')
  async credit(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(['cash', 'credit', 'prepaid'].includes(b?.paymentTerm), 'paymentTerm ต้องเป็น cash / credit / prepaid');
    const creditLimit = optNum(b.creditLimit);
    const creditDays = optNum(b.creditDays);
    need(creditLimit === null || creditLimit >= 0, 'วงเงินต้องไม่ติดลบ');
    need(creditDays === null || (Number.isInteger(creditDays) && creditDays >= 0 && creditDays <= 365), 'จำนวนวันเครดิต 0–365');
    need(b.billingCycle === undefined || ['per_bill', 'monthly'].includes(b.billingCycle), 'billingCycle ต้องเป็น per_bill / monthly');
    const billingDay = optNum(b.billingDay);
    need(billingDay === null || (Number.isInteger(billingDay) && billingDay >= 1 && billingDay <= 31), 'วันวางบิล 1–31');
    const data = { paymentTerm: b.paymentTerm, creditLimit, creditDays, billingCycle: b.billingCycle ?? 'per_bill', billingDay, deliveryVat: b.deliveryVat === undefined ? undefined : bool(b.deliveryVat, true), onHold: bool(b.onHold, false), holdReason: optStr(b.holdReason, 200), updatedBy: a.username };
    return this.prisma.$transaction(async (tx) => {
      found(await tx.customer.findUnique({ where: { id } }), 'ลูกค้า');
      const row = await tx.customerCredit.upsert({ where: { customerId: id }, create: { customerId: id, ...data }, update: data });
      await audit(tx, a.username, 'CUSTOMER', id, 'แก้เครดิต', data);
      return row;
    });
  }

  // ---------- ที่อยู่ / ผู้ติดต่อ (ของลูกค้าหรือผู้ขาย) ----------
  private async partyOf(tx: Tx, owner: 'customers' | 'suppliers', id: string, a: Actor) {
    const perm = owner === 'customers' ? 'customer.manage' : 'supplier.manage';
    if (!can(a, perm)) throw new ForbiddenException('ไม่มีสิทธิ์แก้ข้อมูลนี้');
    const row = owner === 'customers' ? await tx.customer.findUnique({ where: { id } }) : await tx.supplier.findUnique({ where: { id } });
    return found(row, owner === 'customers' ? 'ลูกค้า' : 'ผู้ขาย').partyId;
  }

  private async afterPartyChange(tx: Tx, partyId: string) {
    const c = await tx.customer.findUnique({ where: { partyId } });
    if (c) {
      await tx.customer.update({ where: { id: c.id }, data: { version: { increment: 1 } } });
      await this.emitCustomer(tx, c.id);
    }
    const s = await tx.supplier.findUnique({ where: { partyId } });
    if (s) {
      await tx.supplier.update({ where: { id: s.id }, data: { version: { increment: 1 } } });
      await this.emitSupplier(tx, s.id);
    }
  }

  private async clearDefault(tx: Tx, partyId: string, kind: string, exceptId?: string) {
    await tx.partyAddress.updateMany({ where: { partyId, kind: kind as any, isDefault: true, ...(exceptId ? { id: { not: exceptId } } : {}) }, data: { isDefault: false } });
  }

  // POST /customers/:id/addresses หรือ /suppliers/:id/addresses — lat/lng + geoSource (pin/gps/geocode/manual)
  @Post(':owner(customers|suppliers)/:id/addresses')
  async addAddress(@Param('owner') owner: any, @Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      const partyId = await this.partyOf(tx, owner, id, a);
      const data = addressFields(b || {}, false);
      if (data.isDefault) await this.clearDefault(tx, partyId, data.kind);
      const row = await tx.partyAddress.create({ data: { partyId, ...data, ...(data.lat != null ? { geoVerifiedAt: new Date(), geoVerifiedBy: a.username } : {}) } });
      await audit(tx, a.username, 'ADDRESS', row.id, 'เพิ่มที่อยู่', data, scopeOf(owner, id));
      await this.afterPartyChange(tx, partyId);
      return row;
    });
  }

  @Patch(':owner(customers|suppliers)/:id/addresses/:addressId')
  async updateAddress(@Param('owner') owner: any, @Param('id') id: string, @Param('addressId') addressId: string, @Body() b: any, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      const partyId = await this.partyOf(tx, owner, id, a);
      const addr = found(await tx.partyAddress.findFirst({ where: { id: addressId, partyId } }), 'ที่อยู่');
      const data = addressFields(b || {}, true);
      if (b?.active !== undefined) data.active = bool(b.active, true);
      need(Object.keys(data).length, 'ไม่มีอะไรเปลี่ยน');
      if (data.isDefault) await this.clearDefault(tx, partyId, data.kind ?? addr.kind, addressId);
      if (data.lat !== undefined) Object.assign(data, data.lat === null ? { geoVerifiedAt: null, geoVerifiedBy: null } : { geoVerifiedAt: new Date(), geoVerifiedBy: a.username });
      const row = await tx.partyAddress.update({ where: { id: addressId }, data });
      await audit(tx, a.username, 'ADDRESS', addressId, 'แก้ที่อยู่', { before: addr, after: data }, scopeOf(owner, id));
      await this.afterPartyChange(tx, partyId);
      return row;
    });
  }

  // ปักหมุดอย่างเดียว (ขนส่ง/คนดูแลลูกค้า) — ไม่ต้องมีสิทธิ์แก้ข้อมูลลูกค้าทั้งหมด: { lat, lng, geoSource: pin|gps|geocode|manual, pinNote? }
  @Put('customers/:id/addresses/:addressId/location')
  @Can('customer.manage', 'customer_location.manage')
  async pinAddress(@Param('id') id: string, @Param('addressId') addressId: string, @Body() b: any, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      const c = found(await tx.customer.findUnique({ where: { id } }), 'ลูกค้า');
      const addr = found(await tx.partyAddress.findFirst({ where: { id: addressId, partyId: c.partyId } }), 'ที่อยู่');
      need(b && b.lat !== undefined && b.lng !== undefined, 'ส่ง lat และ lng');
      const data = addressFields({ lat: b.lat, lng: b.lng, geoSource: b.geoSource, ...(b.pinNote !== undefined ? { pinNote: b.pinNote } : {}) }, true);
      Object.assign(data, data.lat === null ? { geoVerifiedAt: null, geoVerifiedBy: null } : { geoVerifiedAt: new Date(), geoVerifiedBy: a.username });
      const row = await tx.partyAddress.update({ where: { id: addressId }, data });
      await audit(tx, a.username, 'ADDRESS', addressId, data.lat === null ? 'ลบหมุด' : 'ปักหมุด', { before: { lat: addr.lat, lng: addr.lng, geoSource: addr.geoSource }, after: data }, ['CUSTOMER', id]);
      await this.afterPartyChange(tx, c.partyId);
      return row;
    });
  }

  // รายการที่อยู่ลูกค้า (จัดส่ง/สำนักงาน) — missing=true เฉพาะที่ยังไม่มีพิกัด (งานปักหมุดของขนส่ง)
  @Get('customer-pins')
  async customerPins(@Query('missing') missing?: string, @Query('q') q?: string, @Query('take') take?: string, @Query('skip') skip?: string) {
    const t = q?.trim();
    const where: any = {
      active: true,
      kind: { in: ['shipping', 'office'] },
      party: { customer: { isNot: null } },
      ...(missing === 'false' ? {} : { lat: null }),
      ...(t ? { OR: [{ line1: { contains: t, mode: 'insensitive' } }, { district: { contains: t, mode: 'insensitive' } }, { transportLineRef: { contains: t, mode: 'insensitive' } }, { party: { customer: { OR: [{ code: { contains: t, mode: 'insensitive' } }, { displayName: { contains: t, mode: 'insensitive' } }, { legacyCode: { contains: t, mode: 'insensitive' } }] } } }] } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.partyAddress.count({ where }),
      this.prisma.partyAddress.findMany({
        where,
        include: { party: { select: { customer: { select: { id: true, code: true, legacyCode: true, displayName: true } }, contacts: { where: { active: true }, select: { name: true, phone: true }, take: 2 } } } },
        orderBy: [{ transportLineRef: 'asc' }, { province: 'asc' }, { district: 'asc' }],
        take: Math.min(Number(take) || 50, 200),
        skip: Number(skip) || 0,
      }),
    ]);
    return { total, rows };
  }

  @Post(':owner(customers|suppliers)/:id/contacts')
  async addContact(@Param('owner') owner: any, @Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      const partyId = await this.partyOf(tx, owner, id, a);
      const row = await tx.partyContact.create({ data: { partyId, ...contactFields(b || {}, false) } });
      await audit(tx, a.username, 'CONTACT', row.id, 'เพิ่มผู้ติดต่อ', b, scopeOf(owner, id));
      await this.afterPartyChange(tx, partyId);
      return row;
    });
  }

  @Patch(':owner(customers|suppliers)/:id/contacts/:contactId')
  async updateContact(@Param('owner') owner: any, @Param('id') id: string, @Param('contactId') contactId: string, @Body() b: any, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      const partyId = await this.partyOf(tx, owner, id, a);
      found(await tx.partyContact.findFirst({ where: { id: contactId, partyId } }), 'ผู้ติดต่อ');
      const data = contactFields(b || {}, true);
      need(Object.keys(data).length, 'ไม่มีอะไรเปลี่ยน');
      const row = await tx.partyContact.update({ where: { id: contactId }, data });
      await audit(tx, a.username, 'CONTACT', contactId, 'แก้ผู้ติดต่อ', data, scopeOf(owner, id));
      await this.afterPartyChange(tx, partyId);
      return row;
    });
  }

  // ---------- ผู้ขาย ----------
  @Get('suppliers')
  async suppliers(@Query('q') q?: string, @Query('take') take?: string, @Query('skip') skip?: string) {
    const t = (q || '').trim();
    const where: any = { deletedAt: null };
    if (t) where.OR = [{ code: t.toUpperCase() }, { legacyCode: t }, { displayName: { contains: t, mode: 'insensitive' } }, { party: { legalName: { contains: t, mode: 'insensitive' } } }, { party: { taxId: t } }];
    const [rows, total] = await Promise.all([
      this.prisma.supplier.findMany({ where, orderBy: { code: 'asc' }, take: Math.min(200, Number(take) || 50), skip: Number(skip) || 0 }),
      this.prisma.supplier.count({ where }),
    ]);
    return { total, rows };
  }

  @Get('suppliers/:id')
  async supplier(@Param('id') id: string) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    const s = found(await this.prisma.supplier.findUnique({ where: { id }, include: SUPPLIER_INCLUDE }), 'ผู้ขาย');
    const products = await this.prisma.supplierProduct.findMany({ where: { supplierId: id }, include: { product: { select: { id: true, code: true, legacyCode: true, nameTh: true } }, purchaseUnit: { include: { uom: true } } } });
    return { ...s, bankAccounts: s.bankAccounts.map(maskAccount), products };
  }

  private async supplierFields(tx: Tx, b: any) {
    const d: any = {};
    if (b.displayName !== undefined) d.displayName = str(b.displayName, 'ชื่อที่แสดง', 250);
    if (b.legacyCode !== undefined) d.legacyCode = optStr(b.legacyCode, 30);
    if (b.vatRegistered !== undefined) d.vatRegistered = bool(b.vatRegistered, true);
    if (b.defaultPurchaseTax !== undefined) d.defaultPurchaseTax = await this.refId(tx, 'taxCode', b.defaultPurchaseTax, 'รหัสภาษีซื้อ');
    for (const k of ['paymentTermDays', 'leadTimeDays']) if (b[k] !== undefined) {
      const v = optNum(b[k]);
      need(v === null || (Number.isInteger(v) && v >= 0 && v <= 365), `${k} 0–365 วัน`);
      d[k] = v;
    }
    if (b.minOrderAmount !== undefined) {
      const v = optNum(b.minOrderAmount);
      need(v === null || v >= 0, 'ยอดสั่งขั้นต่ำต้องไม่ติดลบ');
      d.minOrderAmount = v;
    }
    if (b.status !== undefined) {
      need(STATUSES.includes(b.status), 'สถานะไม่ถูกต้อง');
      d.status = b.status;
    }
    return d;
  }

  private async emitSupplier(tx: Tx, id: string) {
    const s: any = await tx.supplier.findUnique({ where: { id }, include: SUPPLIER_INCLUDE });
    await this.events.emit(tx, 'supplier.upserted', id, s.version, {
      supplier: { id: s.id, code: s.code, legacyCode: s.legacyCode, displayName: s.displayName, status: s.status, vatRegistered: s.vatRegistered, taxId: s.party.taxId, branchNo: s.party.branchNo, paymentTermDays: s.paymentTermDays, leadTimeDays: s.leadTimeDays },
    });
    return { ...s, bankAccounts: s.bankAccounts.map(maskAccount) };
  }

  @Post('suppliers')
  @Can('supplier.manage')
  async createSupplier(@Body() b: any, @CurrentActor() a: Actor) {
    need(b && typeof b === 'object', 'ข้อมูลไม่ครบ');
    return this.prisma.$transaction(async (tx) => {
      const partyId = await this.partyFor(tx, b, 'supplier');
      const data = await this.supplierFields(tx, b);
      const code = await nextCode(tx, 'SUPPLIER');
      const s = await tx.supplier.create({ data: { vatRegistered: true, ...data, partyId, code, displayName: data.displayName ?? str(b.legalName, 'ชื่อผู้ขาย', 250) } as any });
      await this.addChildren(tx, partyId, b);
      await audit(tx, a.username, 'SUPPLIER', s.id, `สร้างผู้ขาย ${code}`, b);
      return this.emitSupplier(tx, s.id);
    });
  }

  @Patch('suppliers/:id')
  @Can('supplier.manage')
  async updateSupplier(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      const s = found(await tx.supplier.findUnique({ where: { id }, include: { party: true } }), 'ผู้ขาย');
      sameVersion(s.version, b.version);
      const data = await this.supplierFields(tx, b);
      if (b.legalName !== undefined || b.taxId !== undefined || b.branchNo !== undefined || b.kind !== undefined)
        await tx.party.update({ where: { id: s.partyId }, data: partyFields({ kind: s.party.kind, legalName: s.party.legalName, taxId: s.party.taxId, branchNo: s.party.branchNo, ...b }) });
      await tx.supplier.update({ where: { id }, data: { ...data, version: { increment: 1 } } });
      await audit(tx, a.username, 'SUPPLIER', id, 'แก้ผู้ขาย', b);
      return this.emitSupplier(tx, id);
    });
  }

  // บัญชีธนาคาร: ขอ → รออนุมัติ (คนอนุมัติต้องไม่ใช่คนขอ) — กันเปลี่ยนบัญชีรับเงินโดยไม่มีคนตรวจ
  @Post('suppliers/:id/bank-accounts')
  @Can('supplier_bank.request')
  async requestBank(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      found(await tx.supplier.findUnique({ where: { id } }), 'ผู้ขาย');
      const accountNo = str(b?.accountNo, 'เลขบัญชี', 30).replace(/[\s-]/g, '');
      need(/^\d{6,20}$/.test(accountNo), 'เลขบัญชีต้องเป็นตัวเลข 6–20 หลัก');
      const row = await tx.supplierBankAccount.create({
        data: { supplierId: id, bankCode: str(b.bankCode, 'ธนาคาร', 10).toUpperCase(), accountNo, accountName: str(b.accountName, 'ชื่อบัญชี', 200), isDefault: bool(b.isDefault, true), requestedBy: a.username },
      });
      await audit(tx, a.username, 'SUPPLIER_BANK', row.id, 'ขอเพิ่มบัญชีธนาคาร', { supplierId: id, bankCode: row.bankCode, accountNo: mask(accountNo) }, ['SUPPLIER', id]);
      return maskAccount(row);
    });
  }

  @Post('bank-accounts/:accountId/approve')
  @Can('supplier_bank.approve')
  async approveBank(@Param('accountId') accountId: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(typeof b?.approve === 'boolean', 'ส่ง approve: true หรือ false');
    return this.prisma.$transaction(async (tx) => {
      const row = found(await tx.supplierBankAccount.findUnique({ where: { id: accountId } }), 'บัญชีธนาคาร');
      need(row.status === 'pending', 'บัญชีนี้พิจารณาไปแล้ว');
      if (row.requestedBy === a.username) throw new ForbiddenException('ผู้ขอเพิ่มบัญชีอนุมัติบัญชีของตัวเองไม่ได้');
      if (b.approve && row.isDefault) await tx.supplierBankAccount.updateMany({ where: { supplierId: row.supplierId, isDefault: true, status: 'approved' }, data: { isDefault: false } });
      const out = await tx.supplierBankAccount.update({ where: { id: accountId }, data: { status: b.approve ? 'approved' : 'rejected', approvedBy: a.username, approvedAt: new Date(), active: !!b.approve } });
      await audit(tx, a.username, 'SUPPLIER_BANK', accountId, b.approve ? 'อนุมัติบัญชีธนาคาร' : 'ไม่อนุมัติบัญชีธนาคาร', { reason: optStr(b.reason, 300) }, ['SUPPLIER', row.supplierId]);
      return maskAccount(out);
    });
  }

  // สินค้าของผู้ขาย (upsert ทีละคู่) — ไม่สร้างสินค้าซ้ำตามผู้ขาย
  @Put('suppliers/:id/products/:productId')
  @Can('supplier.manage')
  async supplierProduct(@Param('id') id: string, @Param('productId') productId: string, @Body() b: any, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      found(await tx.supplier.findUnique({ where: { id } }), 'ผู้ขาย');
      found(await tx.product.findUnique({ where: { id: productId } }), 'สินค้า');
      const d: any = { supplierSku: optStr(b?.supplierSku, 60), supplierName: optStr(b?.supplierName, 250), isPreferred: bool(b?.isPreferred, false) };
      if (b?.purchaseUnitId) {
        const u = found(await tx.productUnit.findUnique({ where: { id: b.purchaseUnitId } }), 'หน่วยซื้อ');
        need(u.productId === productId, 'หน่วยซื้อไม่ใช่ของสินค้านี้');
        d.purchaseUnitId = u.id;
      } else d.purchaseUnitId = null;
      for (const k of ['moq', 'orderMultiple']) {
        const v = optNum(b?.[k]);
        need(v === null || v > 0, `${k} ต้องมากกว่า 0`);
        d[k] = v;
      }
      for (const k of ['leadTimeDays', 'minShelfLifeDays']) {
        const v = optNum(b?.[k]);
        need(v === null || (Number.isInteger(v) && v >= 0 && v <= 3650), `${k} ไม่ถูกต้อง`);
        d[k] = v;
      }
      if (b?.status !== undefined) {
        need(STATUSES.includes(b.status), 'สถานะไม่ถูกต้อง');
        d.status = b.status;
      }
      if (d.isPreferred) await tx.supplierProduct.updateMany({ where: { productId, isPreferred: true, supplierId: { not: id } }, data: { isPreferred: false } });
      const row = await tx.supplierProduct.upsert({ where: { supplierId_productId: { supplierId: id, productId } }, create: { supplierId: id, productId, ...d }, update: d });
      await audit(tx, a.username, 'SUPPLIER_PRODUCT', row.id, 'ตั้งสินค้าของผู้ขาย', { productId, ...d }, ['SUPPLIER', id]);
      await this.events.emit(tx, 'supplier_product.upserted', row.id, Math.floor(Date.now() / 1000), { row });
      return row;
    });
  }
}

const mask = (no: string) => (no.length <= 4 ? no : '•'.repeat(no.length - 4) + no.slice(-4));
// เลขบัญชีเต็มไม่ส่งออกทาง API ทั่วไป (ระบบจ่ายเงินดึงผ่านช่อง internal)
function maskAccount(r: any) {
  return { ...r, accountNo: mask(r.accountNo) };
}
