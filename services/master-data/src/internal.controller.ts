// ช่องสำหรับ service อื่น (x-internal-key) — ไม่ผ่าน token ผู้ใช้
import { Body, ConflictException, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { InternalKeyGuard, Public } from './common/auth';
import { audit } from './common/audit';
import { need } from './common/http';
import { PrismaService } from './common/prisma.service';
import { Catalog, PRODUCT_INCLUDE, cleanBarcode, summarize } from './catalog';
import { normBarcode } from './rules';
import { Pricing } from './pricing';
import { resolveAndRecord } from './prices.controller';
import { isUuid } from './support';

@Public()
@UseGuards(InternalKeyGuard)
@Controller('internal')
export class InternalController {
  constructor(private prisma: PrismaService, private pricing: Pricing, private catalog: Catalog) {}

  // ---- บาร์โค้ดที่เดียว (VAL-0011 P-04) — ให้ inventory ใช้แทนตารางของตัวเอง (สินค้าอ้างด้วยรหัส core) ----
  @Get('barcodes/:code')
  async barcode(@Param('code') raw: string) {
    const bc: any = await this.prisma.barcode.findFirst({ where: { code: normBarcode(raw), active: true }, include: { productUnit: { include: { uom: true, product: true } } } });
    if (!bc) return { found: false };
    const u = bc.productUnit;
    return { found: true, code: bc.code, proId: u.product.coreProId, productId: u.productId, code7: u.product.code, nameTh: u.product.nameTh, unitName: String(u.label || u.uom.nameTh).trim() };
  }

  // เพิ่มบาร์โค้ดจากหน้าคลัง/ร้าน (สแกนไม่เจอ → เพิ่มทันที): { code, proId (รหัส core), unitName, by }
  @Post('barcodes')
  async addBarcode(@Body() b: any) {
    const code = cleanBarcode(b?.code);
    need(typeof b?.proId === 'string' && b.proId, 'proId ต้องมี');
    need(typeof b?.unitName === 'string' && b.unitName.trim(), 'unitName ต้องมี');
    const by = String(b?.by || 'inventory').slice(0, 100);
    return this.prisma.$transaction(async (tx) => {
      const p = await tx.product.findUnique({ where: { coreProId: b.proId }, include: { units: { where: { status: 'active' }, include: { uom: true } } } });
      need(p, `ไม่พบสินค้า ${b.proId} ในข้อมูลหลัก`);
      const unit = p!.units.find((u: any) => String(u.label || u.uom.nameTh).trim() === b.unitName.trim());
      need(unit, `สินค้า ${b.proId} ไม่มีหน่วย "${b.unitName}" ในข้อมูลหลัก`);
      const same = await tx.barcode.findFirst({ where: { code, active: true } });
      if (same) {
        if (same.productUnitId === unit!.id) return { ok: true, existed: true };
        throw new ConflictException(`บาร์โค้ด ${code} เป็นของสินค้า/หน่วยอื่นในข้อมูลหลักอยู่แล้ว — ลบอันเดิมก่อน`);
      }
      const row = await this.catalog.addBarcode(tx, unit!.id, code, by, { source: 'manual' });
      await audit(tx, by, 'BARCODE', row.code, 'เพิ่มบาร์โค้ด (จากคลัง)', { unitId: unit!.id }, ['PRODUCT', p!.id]);
      await this.catalog.touch(tx, p!.id, by);
      return { ok: true, existed: false };
    });
  }

  // ปิดบาร์โค้ด (ลบจากหน้าคลัง — ผู้มีสิทธิ์ลบ + เหตุผล): { code, reason, by }
  @Post('barcodes/deactivate')
  async deactivate(@Body() b: any) {
    const code = normBarcode(String(b?.code || ''));
    need(typeof b?.reason === 'string' && b.reason.trim(), 'ต้องมีเหตุผล');
    const by = String(b?.by || 'inventory').slice(0, 100);
    return this.prisma.$transaction(async (tx) => {
      const rows: any[] = await tx.barcode.findMany({ where: { code, active: true }, include: { productUnit: true } });
      for (const bc of rows) {
        await tx.barcode.update({ where: { id: bc.id }, data: { active: false, isPrimary: false } });
        if (bc.isPrimary) {
          const next = await tx.barcode.findFirst({ where: { productUnitId: bc.productUnitId, active: true }, orderBy: { createdAt: 'asc' } });
          if (next) await tx.barcode.update({ where: { id: next.id }, data: { isPrimary: true } });
        }
        await audit(tx, by, 'BARCODE', code, 'ปิดบาร์โค้ด (จากคลัง)', { reason: b.reason }, ['PRODUCT', bc.productUnit.productId]);
        await this.catalog.touch(tx, bc.productUnit.productId, by);
      }
      return { ok: true, closed: rows.length };
    });
  }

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

  // ระบบขายบันทึกแจ้งเตือนเองด้วยราคาที่ขายจริง (เช่น หน้าร้านแก้ราคา/ให้ส่วนลด) — ไม่ใช่ราคาที่ระบบหาได้
  // { refType, refId, customerId?, lines: [{ productUnitId, priceSource, pricePerBase, costPerBase }] } (ราคาต่อหน่วยฐาน ก่อน VAT)
  @Post('price-alerts')
  async priceAlerts(@Body() b: any) {
    need(/^[A-Z][A-Z0-9_]{1,29}$/.test(String(b?.refType || '')), 'refType ใช้ A-Z 0-9 _');
    need(Array.isArray(b.lines) && b.lines.length > 0 && b.lines.length <= 300, 'lines ต้องมี 1–300 รายการ');
    const customerId = isUuid(b.customerId) ? b.customerId : null;
    const refId = b.refId ? String(b.refId).slice(0, 60) : null;
    return this.prisma.$transaction(async (tx) => {
      let created = 0;
      for (const l of b.lines) {
        need(isUuid(l.productUnitId), 'productUnitId ไม่ถูกต้อง');
        const price = Number(l.pricePerBase);
        const cost = Number(l.costPerBase);
        need(Number.isFinite(price) && Number.isFinite(cost), 'pricePerBase / costPerBase ต้องเป็นตัวเลข');
        if (!(price < cost)) continue;
        await tx.priceAlert.create({ data: { kind: 'below_cost', productUnitId: l.productUnitId, customerId, priceSource: String(l.priceSource || 'MANUAL').slice(0, 30), pricePerBase: price, costPerBase: cost, refType: b.refType, refId } as any });
        created++;
      }
      return { created };
    });
  }

  // บัญชีธนาคารที่อนุมัติแล้วของผู้ขาย (เลขเต็ม) — ให้ระบบจ่ายเงินเท่านั้น
  @Post('supplier-bank-accounts')
  async bank(@Body() b: any) {
    need(isUuid(b?.supplierId), 'supplierId ไม่ถูกต้อง');
    return this.prisma.supplierBankAccount.findMany({ where: { supplierId: b.supplierId, status: 'approved', active: true }, orderBy: { isDefault: 'desc' } });
  }
}
