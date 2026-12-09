// ช่องสำหรับ service อื่น (x-internal-key) — ไม่ผ่าน token ผู้ใช้
import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { InternalKeyGuard, Public } from './common/auth';
import { audit } from './common/audit';
import { need } from './common/http';
import { PrismaService } from './common/prisma.service';
import { PRODUCT_INCLUDE, summarize } from './catalog';
import { Pricing } from './pricing';
import { resolveAndRecord } from './prices.controller';
import { isUuid } from './support';

@Public()
@UseGuards(InternalKeyGuard)
@Controller('internal')
export class InternalController {
  constructor(private prisma: PrismaService, private pricing: Pricing) {}

  // สินค้าแบบสรุป (ใช้สร้าง/ซ่อม projection): { ids? , coreProIds?, codes?, legacyCodes? }
  @Post('products')
  async products(@Body() b: any) {
    const pick = (k: string) => (Array.isArray(b?.[k]) ? b[k].map(String).slice(0, 5000) : null);
    const [ids, core, codes, legacy] = ['ids', 'coreProIds', 'codes', 'legacyCodes'].map(pick);
    need(ids || core || codes || legacy, 'ระบุ ids / coreProIds / codes / legacyCodes');
    const OR: any[] = [];
    if (ids) OR.push({ id: { in: ids.filter(isUuid) } });
    if (core) OR.push({ coreProId: { in: core } });
    if (codes) OR.push({ code: { in: codes } });
    if (legacy) OR.push({ legacyCode: { in: legacy } });
    const rows = await this.prisma.product.findMany({ where: { OR }, include: PRODUCT_INCLUDE });
    return rows.map(summarize);
  }

  // เอกสารที่ใช้หน่วยแล้ว → ล็อกหน่วย (ห้ามแก้ตัวคูณย้อนหลัง): { unitIds, by }
  @Post('units/lock')
  async lockUnits(@Body() b: any) {
    const ids: string[] = Array.isArray(b?.unitIds) ? b.unitIds.filter(isUuid).slice(0, 1000) : [];
    need(ids.length, 'unitIds ต้องมี');
    return this.prisma.$transaction(async (tx) => {
      const fresh = await tx.productUnit.findMany({ where: { id: { in: ids }, locked: false }, select: { id: true, productId: true } });
      if (!fresh.length) return { locked: 0 };
      await tx.productUnit.updateMany({ where: { id: { in: fresh.map((u) => u.id) } }, data: { locked: true } });
      const by = String(b.by || 'service').slice(0, 100);
      for (const pid of new Set(fresh.map((u) => u.productId))) {
        const units = fresh.filter((u) => u.productId === pid).map((u) => u.id);
        await audit(tx, by, 'UNIT', units[0], `ล็อกหน่วย ${units.length} รายการ (ถูกใช้ในเอกสาร)`, { unitIds: units }, ['PRODUCT', pid]);
      }
      return { locked: fresh.length };
    });
  }

  // หาราคาให้ service อื่น (เช่น บิล/ออเดอร์) — รูปแบบเดียวกับ POST /prices/resolve
  @Post('prices/resolve')
  resolve(@Body() b: any) {
    return resolveAndRecord(this.prisma, this.pricing, b);
  }

  // บัญชีธนาคารที่อนุมัติแล้วของผู้ขาย (เลขเต็ม) — ให้ระบบจ่ายเงินเท่านั้น
  @Post('supplier-bank-accounts')
  async bank(@Body() b: any) {
    need(isUuid(b?.supplierId), 'supplierId ไม่ถูกต้อง');
    return this.prisma.supplierBankAccount.findMany({ where: { supplierId: b.supplierId, status: 'approved', active: true }, orderBy: { isDefault: 'desc' } });
  }
}
