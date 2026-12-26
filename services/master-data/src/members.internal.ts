// ช่องให้ service อื่นใช้ข้อมูลลูกค้า (x-internal-key) — sales/POS สมัครสมาชิกหน้าร้าน + อ่านลูกค้าแบบสรุป
import { Body, Controller, Param, Post, UseGuards } from '@nestjs/common';
import { InternalKeyGuard, Public } from './common/auth';
import { audit } from './common/audit';
import { need, optStr, str } from './common/http';
import { PrismaService } from './common/prisma.service';
import { Events } from './outbox';
import { addressFields, contactFields, emitCustomer, partyFields } from './parties.controller';
import { isUuid, nextCode } from './support';

// เบอร์โทร: เก็บเฉพาะตัวเลข (+66 → 0) — ใช้ตรวจซ้ำ
export function normPhone(v: unknown): string {
  let d = String(v ?? '').replace(/\D/g, '');
  if (d.startsWith('66') && d.length === 11) d = '0' + d.slice(2);
  return d;
}

const summary = (c: any) => ({
  id: c.id, code: c.code, legacyCode: c.legacyCode ?? null, displayName: c.displayName, status: c.status,
  customerType: c.customerType?.code, priceLevel: c.priceLevel?.code,
  phone: c.party?.contacts?.find((x: any) => x.active && x.phone)?.phone ?? null,
  groupIds: (c.groups || []).filter((g: any) => !g.effectiveTo).map((g: any) => g.groupId),
});
const INCLUDE = { customerType: true, priceLevel: true, party: { include: { contacts: true } }, groups: true };

@Public()
@UseGuards(InternalKeyGuard)
@Controller('internal')
export class MembersInternalController {
  constructor(private prisma: PrismaService, private events: Events) {}

  // { ids } → ลูกค้าแบบสรุป (กลุ่ม/ประเภท ใช้คิดแต้ม)
  @Post('customers')
  async customers(@Body() b: any) {
    const ids = (Array.isArray(b?.ids) ? b.ids : []).filter(isUuid).slice(0, 500);
    const rows = await this.prisma.customer.findMany({ where: { id: { in: ids } }, include: INCLUDE });
    return rows.map(summary);
  }

  // ลูกหนี้ (finance): { codes?, legacyCodes?, ids?, q? } → ลูกค้า + เครดิต + ผู้ดูแลร้าน
  // q = ค้นชื่อ/รหัส (≤ 30 ราย) · รหัสที่ไม่พบ ไม่อยู่ในผล
  @Post('customers/resolve')
  async resolve(@Body() b: any) {
    const list = (k: string) => (Array.isArray(b?.[k]) ? b[k].map((x: unknown) => String(x).trim()).filter(Boolean).slice(0, 2000) : []);
    const codes = list('codes'), legacy = list('legacyCodes'), ids = list('ids').filter(isUuid), coreIds = list('coreIds');
    const q = typeof b?.q === 'string' ? b.q.trim().slice(0, 60) : '';
    const or: any[] = [];
    if (codes.length) or.push({ code: { in: codes } });
    if (legacy.length) or.push({ legacyCode: { in: legacy } });
    if (ids.length) or.push({ id: { in: ids } });
    if (coreIds.length) or.push({ coreCusId: { in: coreIds } });
    if (q) or.push({ displayName: { contains: q, mode: 'insensitive' } }, { code: { startsWith: q } }, { legacyCode: { startsWith: q } });
    if (!or.length) return [];
    const rows = await this.prisma.customer.findMany({ where: { OR: or, deletedAt: null }, include: { credit: true, customerType: { select: { code: true, name: true } }, party: { select: { addresses: { where: { active: true }, orderBy: [{ isDefault: 'desc' }], select: { kind: true, district: true, province: true, transportLineRef: true } } } } }, take: q && !codes.length && !legacy.length && !ids.length && !coreIds.length ? 30 : 5000 });
    // ที่อยู่หลัก (รายงานลูกหนี้กรองเขต/สาย — VAL-0025 R23-A1): จัดส่งตัวหลักก่อน → ที่อยู่ใดก็ได้
    const area = (c: any) => {
      const a = c.party?.addresses || [];
      const x = a.find((y: any) => y.kind === 'shipping') || a[0];
      return x ? { district: x.district, province: x.province, transportLineRef: x.transportLineRef ?? a.find((y: any) => y.transportLineRef)?.transportLineRef ?? null } : null;
    };
    return rows.map((c: any) => ({
      typeCode: c.customerType?.code ?? null, typeName: c.customerType?.name ?? null, area: area(c),
      id: c.id, code: c.code, legacyCode: c.legacyCode, coreCusId: c.coreCusId, displayName: c.displayName, status: c.status, salesRepUser: c.salesRepUser,
      credit: c.credit ? { paymentTerm: c.credit.paymentTerm, creditLimit: c.credit.creditLimit === null ? null : Number(c.credit.creditLimit), creditDays: c.credit.creditDays, billingCycle: c.credit.billingCycle, billingDay: c.credit.billingDay, deliveryVat: c.credit.deliveryVat, onHold: c.credit.onHold } : null,
    }));
  }

  // ลูกหนี้ (finance) พักร้าน / ปลดพัก — เช็คคืน (VAL-0017 R17-A1) = งดรับออเดอร์ · { onHold, reason, by }
  @Post('customers/:id/hold')
  async hold(@Param('id') id: string, @Body() b: any) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    need(typeof b?.onHold === 'boolean', 'onHold ต้องเป็น true/false');
    const by = str(b?.by, 'by', 100), reason = optStr(b?.reason, 200);
    return this.prisma.$transaction(async (tx) => {
      need(await tx.customer.findUnique({ where: { id } }), 'ไม่พบลูกค้า');
      const data = { onHold: b.onHold, holdReason: b.onHold ? reason : null, updatedBy: by };
      const row = await tx.customerCredit.upsert({ where: { customerId: id }, create: { customerId: id, ...data }, update: data });
      await audit(tx, by, 'CUSTOMER', id, b.onHold ? 'พักร้าน (งดรับออเดอร์)' : 'ปลดพักร้าน', { reason, from: 'finance' });
      return { ok: true, onHold: row.onHold };
    });
  }

  // สมัครสมาชิก/เพิ่มลูกค้าหน้าร้าน: { name, phone, by, channel?,
  //   kind?: person|org, taxId?, branchNo?, contactName?, email?, lineId?, note?,
  //   address?: { line1, line2?, subdistrict?, district?, province?, postcode? } }
  // บังคับแค่ชื่อ + เบอร์ — เบอร์ซ้ำ หรือเลขภาษี+สาขาซ้ำกับลูกค้าที่มีอยู่ = ไม่สร้าง ตอบลูกค้าเดิม (created: false)
  @Post('customers/member')
  async member(@Body() b: any) {
    const name = str(b?.name, 'ชื่อ', 250);
    const phone = normPhone(b?.phone);
    need(/^0\d{8,9}$/.test(phone), 'เบอร์โทรต้องเป็นตัวเลข 9–10 หลัก ขึ้นต้นด้วย 0');
    const by = String(b?.by || 'sales').slice(0, 100);
    const kind = b?.kind === 'org' ? 'org' : 'person';
    const party = partyFields({ kind, legalName: name, taxId: optStr(b?.taxId, 13)?.replace(/\D/g, '') || null, branchNo: optStr(b?.branchNo, 5) });
    const a = b?.address && typeof b.address === 'object' ? b.address : null;
    const hasAddress = !!(a && String(a.line1 ?? '').trim());
    need(!a || hasAddress || !['line2', 'subdistrict', 'district', 'province', 'postcode'].some((k) => String(a[k] ?? '').trim()), 'กรอกที่อยู่ (บ้านเลขที่/ถนน) ก่อน');
    const address = hasAddress ? addressFields({ ...a, kind: party.taxId ? 'billing' : 'shipping', isDefault: true }, false) : null;
    const contact = contactFields({ name: optStr(b?.contactName, 150) || name, phone, email: b?.email, lineId: b?.lineId, role: 'ลูกค้าหน้าร้าน' }, false);
    need(!contact.email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email), 'อีเมลไม่ถูกต้อง');
    const note = optStr(b?.note, 500);
    return this.prisma.$transaction(async (tx) => {
      // ล็อกตามเบอร์ กันสมัครซ้ำพร้อมกันสองเครื่อง
      await tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock(hashtext($1))', `member:${phone}`);
      const dup: any[] = await tx.$queryRawUnsafe(
        `SELECT c.id FROM customer c JOIN party_contact pc ON pc.party_id = c.party_id
          WHERE c.deleted_at IS NULL AND pc.active AND regexp_replace(pc.phone, '\\D', '', 'g') = $1 LIMIT 1`, phone);
      // เลขภาษีซ้ำ: เป็นลูกค้าแล้ว = ตอบลูกค้าเดิม · เป็นผู้ขาย (party เดียวกัน) = ใช้ party นั้น
      const sameTax = party.taxId ? await tx.party.findFirst({ where: { taxId: party.taxId, branchNo: party.branchNo }, include: { customer: true } }) : null;
      const existingId = dup[0]?.id ?? sameTax?.customer?.id;
      if (existingId) {
        const c = await tx.customer.findUnique({ where: { id: existingId }, include: INCLUDE });
        return { created: false, customer: summary(c) };
      }
      const type = await tx.customerType.findUnique({ where: { code: 'POS_MEMBER' } });
      need(type, 'ยังไม่มีประเภทลูกค้า POS_MEMBER — migrate master-data');
      const channel = await tx.salesChannel.findUnique({ where: { code: String(b?.channel || 'POS') } });
      const level = channel?.defaultPriceLevel ? { id: channel.defaultPriceLevel } : await tx.priceLevel.findUnique({ where: { code: 'P1' } });
      need(level, 'ไม่พบระดับราคาเริ่มต้น');
      const partyId = sameTax?.id ?? (await tx.party.create({ data: party })).id;
      await tx.partyContact.create({ data: { partyId, ...contact } });
      if (address) await tx.partyAddress.create({ data: { partyId, ...address } });
      const code = await nextCode(tx, 'CUSTOMER');
      const c = await tx.customer.create({ data: { partyId, code, displayName: name, customerTypeId: type!.id, priceLevelId: level!.id, note } });
      await audit(tx, by, 'CUSTOMER', c.id, `เพิ่มลูกค้าหน้าร้าน ${code}`, { name, phone, kind, taxId: party.taxId, address: !!address, email: !!contact.email, lineId: !!contact.lineId }, ['CUSTOMER', c.id]);
      await emitCustomer(tx, this.events, c.id);
      return { created: true, customer: summary(await tx.customer.findUnique({ where: { id: c.id }, include: INCLUDE })) };
    });
  }
}
