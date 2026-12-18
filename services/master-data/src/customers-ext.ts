// ลูกค้าที่เดียว (VAL-0014 / VAL-0015, แบบ docs/design/CUSTOMER-SINGLE-SOURCE-v1.md ใน workspace)
//
// ecommerce → ข้อมูลหลัก (header x-api-key = ECOMMERCE_FEED_KEY ชุดเดียวกับ feed สินค้า — R15-C4) ผ่าน nginx /svc/master/ext/*
//   POST /ext/customers/signup                       สมัครใหม่ → สร้างลูกค้าทันที approval=pending (C-03) + คำขอ signup
//   POST /ext/customers/:coreCusId/update-request    ลูกค้าขอแก้ข้อมูลตัวเอง → คำขอ update รอ admin (C-06) — ยังไม่แตะข้อมูลหลัก
//   POST /ext/customers/:coreCusId/coin              ยอดเหรียญล่าสุด (ecommerce เป็นเจ้าของ — R15-C2) เก็บไว้ดูอย่างเดียว
//   GET  /feed/customers?since=&limit=&after=        ข้อมูลลูกค้าล่าสุด + ผลอนุมัติ (แบบเดียวกับ feed สินค้า)
// admin (หน้าเว็บ ข้อมูลหลัก → ลูกค้า → รออนุมัติ — C-04)
//   GET  /customer-requests?status=pending           คำขอ (เก่าสุดก่อน) + ค่าปัจจุบัน + ลูกค้าเดิมที่อาจซ้ำ
//   POST /customer-requests/:id/approve              signup: {customerType?, priceLevel?, salesRepUser?} · update: {fields?: [ช่องที่อนุมัติ]}
//   POST /customer-requests/:id/reject {reason}      ต้องมีเหตุผล (DB บังคับ)
// ส่ง core (ทุก 5 วินาที เมื่อ CUSTOMER_CORE_SYNC_ENABLED=true และมี core ใน PEER_URLS) → PUT core /api/customer-sync/:cusId
//   GET /customer-core-sync · POST /customer-core-sync/preview · POST /customer-core-sync/retry · POST /customer-core-sync/link
import { Body, ConflictException, Controller, Get, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Param, Post, Query, UseGuards } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { Actor, Can, CurrentActor, Public } from './common/auth';
import { audit } from './common/audit';
import { need, optStr } from './common/http';
import { PrismaService, Tx } from './common/prisma.service';
import { ServiceConfig } from './config';
import { svcToken } from './core-sync';
import { applyProfile, customerCoreSyncOn, customerCorePayload, diffProfile, extProfile, phoneDigits, Profile, PROFILE_FIELDS, PROFILE_INCLUDE, profileOf } from './customer-profile';
import { FeedKeyGuard } from './feed.controller';
import { Events } from './outbox';
import { customerChanges, emitCustomer } from './parties.controller';
import { found, isUuid, nextCode } from './support';
import { CORE_CUSTOMER_TYPE } from './tools/core-map';

const EXT_ACTOR = 'ecommerce';

// ลูกค้าเดิมที่เบอร์โทร (ตัวเลขล้วน) หรือเลขภาษีตรงกัน — ไม่บล็อก ให้ admin ตัดสินในแท็บรออนุมัติ
async function duplicatesOf(tx: Tx, p: Profile, exceptId?: string) {
  const phone = phoneDigits(p.phone);
  const rows: any[] = [];
  if (phone.length >= 9)
    rows.push(...(await tx.$queryRaw<any[]>`SELECT DISTINCT c.id, c.code, c.display_name AS "displayName", 'phone' AS match FROM customer c JOIN party_contact k ON k.party_id = c.party_id
      WHERE k.active AND c.deleted_at IS NULL AND regexp_replace(regexp_replace(coalesce(k.phone, ''), '\\D', '', 'g'), '^66(\\d{9})$', '0\\1') = ${phone} LIMIT 10`));
  if (p.taxId) rows.push(...(await tx.$queryRaw<any[]>`SELECT c.id, c.code, c.display_name AS "displayName", 'taxId' AS match FROM customer c JOIN party t ON t.id = c.party_id WHERE t.tax_id = ${p.taxId} AND c.deleted_at IS NULL LIMIT 10`));
  return rows.filter((r) => r.id !== exceptId);
}

async function typeIdOf(tx: Tx, v: unknown): Promise<string | null> {
  const t = String(v ?? '').trim();
  if (!t) return null;
  const code = CORE_CUSTOMER_TYPE[t] || t.toUpperCase();
  const row = (await tx.customerType.findUnique({ where: { code } })) || (await tx.customerType.findFirst({ where: { name: t } }));
  return row?.active ? row.id : null;
}

@Public()
@UseGuards(FeedKeyGuard)
@Controller('ext/customers')
export class ExtCustomersController {
  constructor(private prisma: PrismaService, private events: Events) {}

  // body: ช่องแบบ core.customer (storeName/titleName/firstName/lastName, phone, email, lineId, address, address2, latitude, longitude,
  //        businessLicense, storefrontPhoto, taxId?, reference?) + username (บังคับ), customerType? (ชื่อประเภทแบบ ecommerce หรือรหัส), signedUpAt?
  // → { customerId, code, coreCusId, approval } — coreCusId ออกให้ทันที (core-sync สร้างแถวใน core ด้วย cus_id นี้)
  @Post('signup')
  async signup(@Body() b: any) {
    const p = extProfile(b);
    need(p.displayName, 'ต้องมีชื่อหรือชื่อร้าน');
    const username = optStr(b.username, 100);
    need(username, 'ต้องมี username');
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'ext-signup:' + username.toLowerCase()}))`;
      const dupUser = await tx.customerAccount.findFirst({ where: { username: { equals: username, mode: 'insensitive' } }, include: { customer: { select: { code: true, coreCusId: true, approval: true } } } });
      if (dupUser) throw new ConflictException({ message: `username ${username} มีอยู่แล้ว`, code: dupUser.customer.code, coreCusId: dupUser.customer.coreCusId, approval: dupUser.customer.approval });
      const duplicates = await duplicatesOf(tx, p);
      const level = await tx.priceLevel.findUnique({ where: { code: process.env.SIGNUP_PRICE_LEVEL || 'P4' } }); // R15-C5: ค่าเริ่ม P4 ขายปลีก
      need(level, 'ไม่มีระดับราคาเริ่มต้นของลูกค้าสมัครใหม่');
      const typeId = (await typeIdOf(tx, b.customerType)) || found(await tx.customerType.findUnique({ where: { code: 'RETAIL' } }), 'ประเภทลูกค้า RETAIL').id;
      const party = await tx.party.create({ data: { kind: (p.kind as any) || 'org', legalName: String(p.displayName) } });
      const code = await nextCode(tx, 'CUSTOMER');
      const signedUpAt = b.signedUpAt && !isNaN(new Date(b.signedUpAt).getTime()) ? new Date(b.signedUpAt) : new Date();
      const c = await tx.customer.create({
        data: { partyId: party.id, code, displayName: String(p.displayName), customerTypeId: typeId, priceLevelId: level.id, approval: 'pending', coreCusId: randomUUID(), note: 'สมัครทาง ecommerce' },
      });
      await tx.customerAccount.create({ data: { customerId: c.id, username, signedUpAt } });
      await applyProfile(tx, c.id, p, EXT_ACTOR);
      const fresh = await tx.customer.findUnique({ where: { id: c.id }, include: PROFILE_INCLUDE });
      const diff = diffProfile({}, profileOf(fresh));
      await tx.customerRequest.create({ data: { customerId: c.id, kind: 'signup', source: EXT_ACTOR, payload: { ...b, password: undefined } as any, diff: diff as any, duplicates: duplicates.length ? duplicates : undefined } });
      await audit(tx, EXT_ACTOR, 'CUSTOMER', c.id, `สมัครทาง ecommerce ${code} (รออนุมัติ)`, { username, profile: profileOf(fresh), duplicates }, ['CUSTOMER', c.id]);
      await emitCustomer(tx, this.events, c.id);
      return { customerId: c.id, code, coreCusId: c.coreCusId, approval: 'pending', possibleDuplicates: duplicates.length };
    });
  }

  private async byCore(tx: Tx, coreCusId: string) {
    const c = await tx.customer.findUnique({ where: { coreCusId }, include: PROFILE_INCLUDE });
    if (!c || c.deletedAt) throw new NotFoundException('ไม่พบลูกค้า (coreCusId)');
    return c;
  }

  // คำขอแก้ข้อมูลโดยลูกค้า — ช่องที่ส่งมาเท่านั้น · คำขอเก่าที่ยังรอ → superseded
  @Post(':coreCusId/update-request')
  async updateRequest(@Param('coreCusId') coreCusId: string, @Body() b: any) {
    const p = extProfile(b);
    need(Object.keys(p).length, 'ไม่มีช่องที่ขอแก้');
    return this.prisma.$transaction(async (tx) => {
      const c = await this.byCore(tx, coreCusId);
      const diff = diffProfile(profileOf(c), p);
      if (!diff.length) return { status: 'no-change' };
      const old = await tx.customerRequest.findFirst({ where: { customerId: c.id, kind: 'update', status: 'pending' } });
      if (old) await tx.customerRequest.update({ where: { id: old.id }, data: { status: 'superseded', decidedBy: EXT_ACTOR, decidedAt: new Date(), reason: 'มีคำขอใหม่แทน' } });
      const duplicates = await duplicatesOf(tx, p, c.id);
      const r = await tx.customerRequest.create({ data: { customerId: c.id, kind: 'update', source: EXT_ACTOR, payload: p as any, diff: diff as any, duplicates: duplicates.length ? duplicates : undefined } });
      await audit(tx, EXT_ACTOR, 'CUSTOMER_REQUEST', r.id, `ลูกค้าขอแก้ข้อมูล ${diff.length} ช่อง`, { diff, superseded: old?.id ?? null }, ['CUSTOMER', c.id]);
      return { status: 'pending', requestId: r.id, fields: diff.map((d) => d.field), superseded: old?.id ?? null };
    });
  }

  @Post(':coreCusId/coin')
  async coin(@Param('coreCusId') coreCusId: string, @Body() b: any) {
    const coin = Number(b?.coin);
    need(Number.isFinite(coin) && Math.abs(coin) < 1e12, 'coin ต้องเป็นตัวเลข');
    const at = b?.at && !isNaN(new Date(b.at).getTime()) ? new Date(b.at) : new Date();
    return this.prisma.$transaction(async (tx) => {
      const c = await this.byCore(tx, coreCusId);
      if (c.account?.coinAt && c.account.coinAt > at) return { status: 'older-ignored' }; // ยอดที่ส่งมาช้ากว่าที่มีอยู่ไม่ทับ
      await tx.customerAccount.upsert({ where: { customerId: c.id }, create: { customerId: c.id, coin, coinAt: at }, update: { coin, coinAt: at } });
      return { status: 'ok' };
    });
  }
}

@Public()
@UseGuards(FeedKeyGuard)
@Controller('feed')
export class FeedCustomersController {
  constructor(private prisma: PrismaService) {}

  // เรียงตามรหัส ต่อหน้าด้วย after = next · since = เฉพาะที่เปลี่ยนหลังเวลานั้น (ข้อมูลลูกค้า/ที่อยู่/ผู้ติดต่อ/อนุมัติ — ทุกการแก้เพิ่ม version → updated_at)
  @Get('customers')
  async customers(@Query('since') since?: string, @Query('limit') limitRaw?: string, @Query('after') after?: string) {
    const serverTime = new Date();
    const limit = Math.min(500, Math.max(1, Number(limitRaw) || 200));
    const where: any = {};
    if (since) {
      const d = new Date(since);
      need(!isNaN(d.getTime()), 'since ต้องเป็นเวลา ISO');
      where.OR = [{ updatedAt: { gt: d } }, { deletedAt: { gt: d } }, { account: { updatedAt: { gt: d } } }];
    }
    if (after) where.code = { gt: String(after) };
    const rows = await this.prisma.customer.findMany({ where, include: { ...PROFILE_INCLUDE, defaultChannel: true }, orderBy: { code: 'asc' }, take: limit });
    const items = rows.map((c: any) => ({
      code: c.code,
      legacyCode: c.legacyCode,
      coreCusId: c.coreCusId,
      approval: c.approval,
      status: c.status,
      deleted: !!c.deletedAt,
      customerType: c.customerType.code,
      customerTypeName: c.customerType.name,
      priceLevel: c.priceLevel.code,
      salesRepUser: c.salesRepUser,
      updatedAt: c.updatedAt,
      profile: profileOf(c),
      branchNo: c.party.branchNo,
      addresses: c.party.addresses.map((a: any) => ({ kind: a.kind, label: a.label, line1: a.line1, line2: a.line2, subdistrict: a.subdistrict, district: a.district, province: a.province, postcode: a.postcode, lat: a.lat === null ? null : Number(a.lat), lng: a.lng === null ? null : Number(a.lng), isDefault: a.isDefault })),
      contacts: c.party.contacts.map((k: any) => ({ name: k.name, role: k.role, phone: k.phone, email: k.email, lineId: k.lineId })),
      account: c.account ? { username: c.account.username, signedUpAt: c.account.signedUpAt } : null,
    }));
    return { serverTime: serverTime.toISOString(), count: items.length, next: items.length === limit ? items[items.length - 1].code : null, items };
  }
}

@Controller()
export class CustomerRequestsController {
  constructor(private prisma: PrismaService, private events: Events) {}

  @Get('customer-requests')
  @Can('customer.approve')
  async list(@Query('status') status = 'pending', @Query('kind') kind?: string, @Query('customerId') customerId?: string, @Query('take') take?: string) {
    need(['pending', 'approved', 'rejected', 'superseded', 'all'].includes(status), 'status ไม่ถูกต้อง');
    const where: any = { ...(status === 'all' ? {} : { status }), ...(kind ? { kind } : {}), ...(customerId && isUuid(customerId) ? { customerId } : {}) };
    const [rows, counts] = await Promise.all([
      this.prisma.customerRequest.findMany({ where, include: { customer: { include: PROFILE_INCLUDE } }, orderBy: { createdAt: status === 'pending' ? 'asc' : 'desc' }, take: Math.min(500, Number(take) || 200) }),
      this.prisma.customerRequest.groupBy({ by: ['kind'], where: { status: 'pending' }, _count: { _all: true } }),
    ]);
    return {
      pending: Object.fromEntries(counts.map((c) => [c.kind, c._count._all])),
      rows: rows.map(({ customer: c, ...r }: any) => ({
        ...r,
        customer: { id: c.id, code: c.code, legacyCode: c.legacyCode, coreCusId: c.coreCusId, displayName: c.displayName, approval: c.approval, status: c.status, customerType: c.customerType.code, customerTypeName: c.customerType.name, priceLevel: c.priceLevel.code, salesRepUser: c.salesRepUser, username: c.account?.username ?? null, signedUpAt: c.account?.signedUpAt ?? null },
        current: profileOf(c),
      })),
    };
  }

  @Post('customer-requests/:id/approve')
  @Can('customer.approve')
  approve(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    return this.prisma.$transaction(async (tx) => {
      const r = found(await tx.customerRequest.findUnique({ where: { id } }), 'คำขอ');
      need(r.status === 'pending', `คำขอนี้${r.status === 'superseded' ? 'มีคำขอใหม่แทนแล้ว' : 'ตัดสินแล้ว'}`);
      const before: any = await tx.customer.findUnique({ where: { id: r.customerId }, include: { ...PROFILE_INCLUDE, defaultChannel: true } });
      let decision: any;
      if (r.kind === 'signup') {
        const data: any = { approval: 'approved', version: { increment: 1 } };
        if (b?.customerType) data.customerTypeId = found(await tx.customerType.findUnique({ where: { code: String(b.customerType).toUpperCase() } }), 'ประเภทลูกค้า').id;
        if (b?.priceLevel) data.priceLevelId = found(await tx.priceLevel.findUnique({ where: { code: String(b.priceLevel).toUpperCase() } }), 'ระดับราคา').id;
        if (b?.salesRepUser !== undefined) data.salesRepUser = optStr(b.salesRepUser, 100);
        await tx.customer.update({ where: { id: r.customerId }, data });
        decision = { customerType: b?.customerType ?? null, priceLevel: b?.priceLevel ?? null, salesRepUser: b?.salesRepUser ?? null };
      } else {
        const asked = (r.diff as any[]).map((d) => d.field);
        const fields: string[] = Array.isArray(b?.fields) ? b.fields.map(String) : asked;
        need(fields.length && fields.every((f) => asked.includes(f)), 'เลือกช่องที่อนุมัติจากช่องที่ลูกค้าขอเท่านั้น');
        const payload = r.payload as any;
        const pick: Profile = Object.fromEntries(fields.filter((f) => (PROFILE_FIELDS as readonly string[]).includes(f)).map((f) => [f, payload[f] ?? null]));
        if ('lat' in pick || 'lng' in pick) Object.assign(pick, { lat: payload.lat ?? null, lng: payload.lng ?? null }); // พิกัดไปคู่กันเสมอ
        await applyProfile(tx, r.customerId, pick, a.username);
        decision = { fields, notApproved: asked.filter((f) => !fields.includes(f)) };
      }
      await tx.customerRequest.update({ where: { id }, data: { status: 'approved', decidedBy: a.username, decidedAt: new Date(), decision } });
      const after: any = await tx.customer.findUnique({ where: { id: r.customerId }, include: { ...PROFILE_INCLUDE, defaultChannel: true } });
      await audit(tx, a.username, 'CUSTOMER_REQUEST', id, r.kind === 'signup' ? `อนุมัติลูกค้าสมัครใหม่ ${after.code}` : `อนุมัติคำขอแก้ข้อมูล ${after.code}`, { decision, changes: customerChanges(before, after) }, ['CUSTOMER', r.customerId]);
      await emitCustomer(tx, this.events, r.customerId);
      return { status: 'approved', customerId: r.customerId, decision };
    });
  }

  @Post('customer-requests/:id/reject')
  @Can('customer.approve')
  reject(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    const reason = optStr(b?.reason, 500);
    need(reason, 'ต้องระบุเหตุผลที่ไม่อนุมัติ');
    return this.prisma.$transaction(async (tx) => {
      const r = found(await tx.customerRequest.findUnique({ where: { id } }), 'คำขอ');
      need(r.status === 'pending', 'คำขอนี้ตัดสินแล้ว');
      await tx.customerRequest.update({ where: { id }, data: { status: 'rejected', decidedBy: a.username, decidedAt: new Date(), reason } });
      if (r.kind === 'signup') await tx.customer.update({ where: { id: r.customerId }, data: { approval: 'rejected', status: 'inactive', version: { increment: 1 } } });
      await audit(tx, a.username, 'CUSTOMER_REQUEST', id, r.kind === 'signup' ? 'ไม่อนุมัติลูกค้าสมัครใหม่' : 'ไม่อนุมัติคำขอแก้ข้อมูล', { reason }, ['CUSTOMER', r.customerId]);
      if (r.kind === 'signup') await emitCustomer(tx, this.events, r.customerId);
      return { status: 'rejected' };
    });
  }
}

const SYNC_INCLUDE = { ...PROFILE_INCLUDE };

@Injectable()
export class CustomerCoreSyncDispatcher implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;
  private busy = false;
  private log = new Logger('CustomerCoreSync');
  constructor(private prisma: PrismaService, private config: ServiceConfig) {}

  onModuleInit() {
    if (!customerCoreSyncOn() || !this.config.peers.core) return;
    this.timer = setInterval(() => this.tick().catch((e) => this.log.error(e.message)), 5000);
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async core(method: string, path: string, body?: unknown) {
    if (!this.config.peers.core) throw new Error('ไม่ได้ตั้ง core ใน PEER_URLS');
    const res = await fetch(`${this.config.peers.core}/api/customer-sync${path}`, {
      method,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${svcToken(this.config.jwtSecret)}` },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`core HTTP ${res.status} ${text.slice(0, 300)}`);
    return JSON.parse(text);
  }

  // ยังไม่มี core_cus_id = ลูกค้าใหม่ใน core: ออก cus_id ให้แล้วสั่ง createIfMissing (core ปฏิเสธถ้ามี cus_id_membersoft นี้อยู่แล้ว → ต้อง link ก่อน)
  async send(c: any, dryRun: boolean) {
    const cusId = c.coreCusId || randomUUID();
    const r = await this.core('PUT', `/${encodeURIComponent(cusId)}`, { ...customerCorePayload(c), createIfMissing: true, dryRun });
    return { cusId, ...r };
  }

  async preview(where: any, limit: number) {
    const rows = await this.prisma.customer.findMany({ where, include: SYNC_INCLUDE, take: limit, orderBy: { code: 'asc' } });
    const out = { checked: rows.length, unchanged: 0, changed: 0, created: 0, failed: 0, counts: {} as Record<string, number>, samples: [] as any[] };
    for (const c of rows) {
      try {
        const r = await this.send(c, true);
        if (r.created) out.created++;
        if (!r.changes.length) out.unchanged++;
        else {
          out.changed++;
          for (const ch of r.changes) {
            const k = String(ch).split(/[:"(]/)[0].trim();
            out.counts[k] = (out.counts[k] || 0) + 1;
          }
          if (out.samples.length < 30) out.samples.push({ code: c.code, legacyCode: c.legacyCode, displayName: c.displayName, changes: r.changes });
        }
      } catch (e) {
        out.failed++;
        if (out.samples.length < 30) out.samples.push({ code: c.code, legacyCode: c.legacyCode, displayName: c.displayName, error: (e as Error).message });
      }
    }
    return out;
  }

  async tick(): Promise<number> {
    if (this.busy || !this.config.peers.core) return 0;
    this.busy = true;
    let sent = 0;
    try {
      const rows: any[] = await this.prisma.$queryRaw`SELECT customer_id AS "customerId", queued_at::text AS "queuedAt" FROM customer_core_sync
        WHERE (synced_at IS NULL OR synced_at < queued_at)
          AND (attempts = 0 OR tried_at IS NULL OR tried_at < now() - make_interval(secs => LEAST(300, power(2, attempts))::int))
        ORDER BY queued_at LIMIT 50`;
      for (const r of rows) {
        try {
          const c = await this.prisma.customer.findUnique({ where: { id: r.customerId }, include: SYNC_INCLUDE });
          if (!c) continue;
          const res = await this.send(c, false);
          if (!c.coreCusId) await this.prisma.customer.update({ where: { id: c.id }, data: { coreCusId: res.cusId } }); // ไม่เพิ่ม version (ไม่ใช่การแก้ข้อมูล)
          // queued_at เป็นข้อความ (ไมโครวินาที) — เหตุผลเดียวกับ core_sync ของสินค้า
          await this.prisma.$executeRaw`UPDATE customer_core_sync SET synced_at = ${r.queuedAt}::timestamptz, attempts = 0, last_error = NULL, tried_at = now() WHERE customer_id = ${r.customerId}::uuid`;
          sent++;
        } catch (e) {
          await this.prisma.customerCoreSync.update({ where: { customerId: r.customerId }, data: { attempts: { increment: 1 }, triedAt: new Date(), lastError: String((e as Error).message || e).slice(0, 500) } });
        }
      }
    } finally {
      this.busy = false;
    }
    return sent;
  }
}

// รหัส MemberSoft เทียบกัน: ตัดช่องว่าง + ตัวพิมพ์ใหญ่ · รหัสตัวเลขล้วนตัด 0 หน้า (แบบ ecommerce)
export const legacyKey = (s: unknown) => {
  const t = String(s ?? '').trim().toUpperCase();
  return /^\d+$/.test(t) ? t.replace(/^0+(?=\d)/, '') : t;
};

@Controller()
export class CustomerCoreSyncController {
  constructor(private prisma: PrismaService, private dispatcher: CustomerCoreSyncDispatcher) {}

  @Get('customer-core-sync')
  @Can('customer.manage')
  async status() {
    const [pending, failing, unlinked, errors]: any = await Promise.all([
      this.prisma.$queryRaw`SELECT count(*)::int AS n FROM customer_core_sync WHERE synced_at IS NULL OR synced_at < queued_at`,
      this.prisma.$queryRaw`SELECT count(*)::int AS n FROM customer_core_sync WHERE (synced_at IS NULL OR synced_at < queued_at) AND attempts > 0`,
      this.prisma.$queryRaw`SELECT count(*)::int AS n FROM customer WHERE core_cus_id IS NULL AND deleted_at IS NULL`,
      this.prisma.$queryRaw`SELECT s.customer_id AS "customerId", c.code, c.display_name AS "displayName", s.attempts, s.last_error AS "lastError", s.queued_at AS "queuedAt"
        FROM customer_core_sync s JOIN customer c ON c.id = s.customer_id WHERE s.last_error IS NOT NULL AND (s.synced_at IS NULL OR s.synced_at < s.queued_at) ORDER BY s.queued_at DESC LIMIT 50`,
    ]);
    return { enabled: customerCoreSyncOn(), pending: pending[0].n, failing: failing[0].n, unlinked: unlinked[0].n, errors };
  }

  // ลองส่งแบบไม่เขียน (core rollback) — { codes?: [รหัสใหม่/รหัส MemberSoft], limit ≤ 500 }
  @Post('customer-core-sync/preview')
  @Can('customer.manage')
  preview(@Body() b: any) {
    const codes = Array.isArray(b?.codes) ? b.codes.map(String).slice(0, 500) : null;
    const limit = Math.min(500, Math.max(1, Number(b?.limit) || 50));
    return this.dispatcher.preview({ deletedAt: null, ...(codes ? { OR: [{ code: { in: codes } }, { legacyCode: { in: codes } }] } : {}) }, limit);
  }

  @Post('customer-core-sync/retry')
  @Can('customer.manage')
  async retry(@Body() b: any, @CurrentActor() a: Actor) {
    const n = b?.all
      ? await this.prisma.$executeRaw`INSERT INTO customer_core_sync (customer_id) SELECT id FROM customer WHERE deleted_at IS NULL ON CONFLICT (customer_id) DO UPDATE SET queued_at = now(), attempts = 0`
      : await this.prisma.$executeRaw`UPDATE customer_core_sync SET attempts = 0, queued_at = now() WHERE last_error IS NOT NULL AND (synced_at IS NULL OR synced_at < queued_at)`;
    await this.prisma.$transaction((tx) => audit(tx, a.username, 'CUSTOMER_CORE_SYNC', '-', b?.all ? 'ส่งลูกค้าทั้งหมดไป core ใหม่' : 'ลองส่งลูกค้าที่ error ใหม่', { n }));
    return { queued: n };
  }

  // ผูก core_cus_id ให้ลูกค้าเดิม: cus_id_membersoft ใน core = legacy_code (ก่อนเปิดส่ง — แบบ §4.6 ข้อ 2) · { apply?: true } ไม่ส่ง = ดูผลอย่างเดียว
  @Post('customer-core-sync/link')
  @Can('customer.manage')
  async link(@Body() b: any, @CurrentActor() a: Actor) {
    const core: { cusId: string; cusIdMembersoft: string | null }[] = await this.dispatcher.core('GET', '/index');
    const byKey = new Map<string, string[]>();
    for (const r of core) if (r.cusIdMembersoft) byKey.set(legacyKey(r.cusIdMembersoft), [...(byKey.get(legacyKey(r.cusIdMembersoft)) || []), r.cusId]);
    const used = new Set((await this.prisma.customer.findMany({ where: { coreCusId: { not: null } }, select: { coreCusId: true } })).map((c) => c.coreCusId));
    const todo = await this.prisma.customer.findMany({ where: { coreCusId: null, deletedAt: null }, select: { id: true, code: true, legacyCode: true, displayName: true } });
    const out = { coreRows: core.length, linked: 0, ambiguous: [] as any[], notInCore: 0, coreOnly: [] as any[] };
    const pairs: [string, string][] = [];
    for (const c of todo) {
      const ids = (byKey.get(legacyKey(c.legacyCode || c.code)) || []).filter((x) => !used.has(x));
      if (ids.length === 1) {
        pairs.push([c.id, ids[0]]);
        used.add(ids[0]);
      } else if (ids.length > 1) out.ambiguous.push({ code: c.code, legacyCode: c.legacyCode, coreCusIds: ids });
      else out.notInCore++;
    }
    const masterKeys = new Set((await this.prisma.customer.findMany({ where: { deletedAt: null }, select: { legacyCode: true, code: true } })).map((c) => legacyKey(c.legacyCode || c.code)));
    out.coreOnly = core.filter((r) => !r.cusIdMembersoft || !masterKeys.has(legacyKey(r.cusIdMembersoft))).slice(0, 200);
    if (b?.apply) {
      for (const [id, cusId] of pairs) await this.prisma.customer.update({ where: { id }, data: { coreCusId: cusId } });
      await this.prisma.$transaction((tx) => audit(tx, a.username, 'CUSTOMER_CORE_SYNC', '-', 'ผูกลูกค้ากับแถวใน core', { linked: pairs.length, ambiguous: out.ambiguous.length }));
    }
    out.linked = pairs.length;
    return { applied: !!b?.apply, ...out, ambiguous: out.ambiguous.slice(0, 200) };
  }
}
