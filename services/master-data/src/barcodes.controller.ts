// บาร์โค้ด: ยิงแล้วได้สินค้า + ทุกหน่วย, เพิ่ม/ปิด, ออกบาร์โค้ดภายใน, ข้อมูลพิมพ์ป้าย
import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { Actor, Can, CurrentActor } from './common/auth';
import { audit } from './common/audit';
import { need } from './common/http';
import { PrismaService } from './common/prisma.service';
import { Catalog, UNIT_INCLUDE, summarize } from './catalog';
import { gtinCandidates, normBarcode, parseGs1 } from './rules';
import { found, isUuid } from './support';

@Controller()
export class BarcodesController {
  constructor(private prisma: PrismaService, private catalog: Catalog) {}

  // รับได้ทั้งบาร์โค้ดธรรมดา และ GS1 DataMatrix/GS1-128 (ได้ lot/วันหมดอายุมาด้วย — ใช้กรอกหน้ารับของ)
  // (ส่งเป็น path param — ค่าดิบที่มี GS/วงเล็บให้ encodeURIComponent)
  @Get('barcodes/:code')
  async lookup(@Param('code') raw: string) {
    const gs1 = parseGs1(raw);
    const codes = gs1 ? gtinCandidates(gs1.gtin!) : [normBarcode(raw)];
    const bc = await this.prisma.barcode.findFirst({ where: { code: { in: codes }, active: true } });
    if (!bc) return { found: false, code: codes[0], gs1 };
    const unit = await this.prisma.productUnit.findUnique({ where: { id: bc.productUnitId } });
    const product: any = await this.prisma.product.findUnique({
      where: { id: unit!.productId },
      include: { units: { include: UNIT_INCLUDE, orderBy: { factorToBase: 'asc' } }, productType: true, salesTaxCode: true },
    });
    return { found: true, code: bc.code, scannedUnitId: bc.productUnitId, gs1, product: { ...summarize(product), units: product.units } };
  }

  // เพิ่มบาร์โค้ดให้หน่วย: { code } = ของจริงจากสินค้า; ไม่ส่ง code = ออกบาร์โค้ดภายใน (EAN-13 prefix 20) ให้
  @Post('units/:unitId/barcodes')
  @Can('barcode.manage')
  async add(@Param('unitId') unitId: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(unitId), 'หน่วยไม่ถูกต้อง');
    return this.prisma.$transaction(async (tx) => {
      const unit = found(await tx.productUnit.findUnique({ where: { id: unitId } }), 'หน่วย');
      const row = await this.catalog.addBarcode(tx, unitId, b?.code ? String(b.code) : null, a.username, { primary: b?.isPrimary === true ? true : undefined, source: b?.code ? 'manual' : undefined });
      await audit(tx, a.username, 'BARCODE', row.code, b?.code ? 'เพิ่มบาร์โค้ด' : 'ออกบาร์โค้ดภายใน', { unitId }, ['PRODUCT', unit.productId]);
      await this.catalog.touch(tx, unit.productId, a.username);
      return row;
    });
  }

  // { isPrimary: true } ตั้งเป็นตัวหลัก · { active: false, reason } ปิด (ไม่ลบ — เอกสารเก่ายังอ้าง)
  @Patch('barcodes/:id')
  @Can('barcode.manage')
  async update(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      const bc = found(await tx.barcode.findUnique({ where: { id }, include: { productUnit: true } }), 'บาร์โค้ด');
      if (b?.active === false) {
        need(typeof b.reason === 'string' && b.reason.trim(), 'ปิดบาร์โค้ดต้องใส่เหตุผล');
        await tx.barcode.update({ where: { id }, data: { active: false, isPrimary: false } });
        if (bc.isPrimary) {
          const next = await tx.barcode.findFirst({ where: { productUnitId: bc.productUnitId, active: true }, orderBy: { createdAt: 'asc' } });
          if (next) await tx.barcode.update({ where: { id: next.id }, data: { isPrimary: true } });
        }
        await audit(tx, a.username, 'BARCODE', bc.code, 'ปิดบาร์โค้ด', { reason: b.reason }, ['PRODUCT', bc.productUnit.productId]);
      } else if (b?.active === true) {
        need(!bc.active, 'บาร์โค้ดนี้ใช้งานอยู่แล้ว');
        await this.catalog.assertFreeBarcode(tx, bc.code);
        await tx.barcode.update({ where: { id }, data: { active: true } });
        await audit(tx, a.username, 'BARCODE', bc.code, 'เปิดใช้บาร์โค้ดอีกครั้ง', undefined, ['PRODUCT', bc.productUnit.productId]);
      } else if (b?.isPrimary === true) {
        need(bc.active, 'บาร์โค้ดที่ปิดแล้วตั้งเป็นตัวหลักไม่ได้');
        await tx.barcode.updateMany({ where: { productUnitId: bc.productUnitId, isPrimary: true }, data: { isPrimary: false } });
        await tx.barcode.update({ where: { id }, data: { isPrimary: true } });
        await audit(tx, a.username, 'BARCODE', bc.code, 'ตั้งเป็นบาร์โค้ดหลัก', undefined, ['PRODUCT', bc.productUnit.productId]);
      } else need(false, 'ส่ง active หรือ isPrimary');
      await this.catalog.touch(tx, bc.productUnit.productId, a.username);
      return tx.barcode.findUnique({ where: { id } });
    });
  }

  // ข้อมูลสำหรับพิมพ์ป้ายบาร์โค้ด: [{ unitId, copies }] → ใช้บาร์โค้ดหลักของหน่วย (ไม่มี → ออกบาร์โค้ดภายในให้ก่อน)
  // บันทึก last_printed_at; หน้าบ้านเป็นคนวาด/สั่งพิมพ์
  @Post('barcodes/labels')
  @Can('barcode.manage')
  async labels(@Body() b: any, @CurrentActor() a: Actor) {
    const items = b?.items;
    need(Array.isArray(items) && items.length > 0 && items.length <= 500, 'items ต้องมี 1–500 รายการ');
    return this.prisma.$transaction(async (tx) => {
      const out = [];
      for (const it of items) {
        const copies = Math.min(1000, Math.max(1, Number(it.copies) || 1));
        const unit = found(await tx.productUnit.findUnique({ where: { id: it.unitId }, include: { uom: true, product: true, barcodes: { where: { active: true, isPrimary: true } } } }), 'หน่วย');
        let bc = unit.barcodes[0];
        if (!bc) {
          bc = await this.catalog.addBarcode(tx, unit.id, null, a.username, { primary: true });
          await this.catalog.touch(tx, unit.productId, a.username);
        }
        await tx.barcode.update({ where: { id: bc.id }, data: { lastPrintedAt: new Date() } });
        out.push({ unitId: unit.id, barcode: bc.code, kind: bc.kind, productCode: unit.product.code, legacyCode: unit.product.legacyCode, nameTh: unit.product.nameTh, unit: unit.uom.nameTh, copies });
      }
      await audit(tx, a.username, 'BARCODE', 'labels', 'พิมพ์ป้าย', out.map((x) => ({ barcode: x.barcode, copies: x.copies })));
      return out;
    });
  }
}
