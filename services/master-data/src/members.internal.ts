// ช่องให้ service อื่นใช้ข้อมูลลูกค้า (x-internal-key) — sales/POS สมัครสมาชิกหน้าร้าน + อ่านลูกค้าแบบสรุป
import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { InternalKeyGuard, Public } from './common/auth';
import { audit } from './common/audit';
import { need, str } from './common/http';
import { PrismaService } from './common/prisma.service';
import { Events } from './outbox';
import { emitCustomer } from './parties.controller';
import { isUuid, nextCode } from './support';

// เบอร์โทร: เก็บเฉพาะตัวเลข (+66 → 0) — ใช้ตรวจซ้ำ
export function normPhone(v: unknown): string {
  let d = String(v ?? '').replace(/\D/g, '');
  if (d.startsWith('66') && d.length === 11) d = '0' + d.slice(2);
  return d;
}

const summary = (c: any) => ({
  id: c.id, code: c.code, displayName: c.displayName, status: c.status,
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

  // สมัครสมาชิกหน้าร้าน: { name, phone, by } — บังคับแค่ชื่อ + เบอร์; เบอร์ซ้ำกับลูกค้าที่มีอยู่ = ไม่สร้าง ตอบลูกค้าเดิม (409 + existing)
  @Post('customers/member')
  async member(@Body() b: any) {
    const name = str(b?.name, 'ชื่อ', 250);
    const phone = normPhone(b?.phone);
    need(/^0\d{8,9}$/.test(phone), 'เบอร์โทรต้องเป็นตัวเลข 9–10 หลัก ขึ้นต้นด้วย 0');
    const by = String(b?.by || 'sales').slice(0, 100);
    return this.prisma.$transaction(async (tx) => {
      // ล็อกตามเบอร์ กันสมัครซ้ำพร้อมกันสองเครื่อง
      await tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock(hashtext($1))', `member:${phone}`);
      const dup: any[] = await tx.$queryRawUnsafe(
        `SELECT c.id FROM customer c JOIN party_contact pc ON pc.party_id = c.party_id
          WHERE c.deleted_at IS NULL AND pc.active AND regexp_replace(pc.phone, '\\D', '', 'g') = $1 LIMIT 1`, phone);
      if (dup.length) {
        const c = await tx.customer.findUnique({ where: { id: dup[0].id }, include: INCLUDE });
        return { created: false, customer: summary(c) };
      }
      const type = await tx.customerType.findUnique({ where: { code: 'POS_MEMBER' } });
      need(type, 'ยังไม่มีประเภทลูกค้า POS_MEMBER — migrate master-data');
      const channel = await tx.salesChannel.findUnique({ where: { code: String(b?.channel || 'POS') } });
      const level = channel?.defaultPriceLevel ? { id: channel.defaultPriceLevel } : await tx.priceLevel.findUnique({ where: { code: 'P1' } });
      need(level, 'ไม่พบระดับราคาเริ่มต้น');
      const party = await tx.party.create({ data: { kind: 'person', legalName: name } });
      await tx.partyContact.create({ data: { partyId: party.id, name, phone, role: 'สมาชิกหน้าร้าน' } });
      const code = await nextCode(tx, 'CUSTOMER');
      const c = await tx.customer.create({ data: { partyId: party.id, code, displayName: name, customerTypeId: type!.id, priceLevelId: level!.id } });
      await audit(tx, by, 'CUSTOMER', c.id, `สมัครสมาชิกหน้าร้าน ${code}`, { name, phone }, ['CUSTOMER', c.id]);
      await emitCustomer(tx, this.events, c.id);
      return { created: true, customer: summary(await tx.customer.findUnique({ where: { id: c.id }, include: INCLUDE })) };
    });
  }
}
