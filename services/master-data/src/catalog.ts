// งานร่วมของสินค้า: อ่านแบบเต็ม, ออกบาร์โค้ด, ตรวจ/สร้างหน่วย — ใช้จาก products/barcodes/internal controller
import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { need } from './common/http';
import { Tx } from './common/prisma.service';
import { Events } from './outbox';
import { queueCoreSync } from './core-sync';
import { barcodeKind, internalEan13, isValidGs1, normBarcode } from './rules';
import { found, setting } from './support';

export const UNIT_INCLUDE = {
  uom: true,
  barcodes: { where: { active: true }, orderBy: [{ isPrimary: 'desc' as const }, { createdAt: 'asc' as const }] },
  channels: { include: { salesChannel: { select: { code: true, name: true } } } },
};

export const PRODUCT_INCLUDE = {
  productType: true,
  brand: true,
  manufacturer: true,
  salesTaxCode: { include: { rates: { orderBy: { effectiveFrom: 'desc' as const } } } },
  units: { include: UNIT_INCLUDE, orderBy: { factorToBase: 'asc' as const } },
  aliases: true,
  images: { orderBy: { sort: 'asc' as const } },
  categories: { include: { category: { include: { categoryType: { select: { code: true, nameTh: true } } } } } },
  drug: { include: { dosageForm: true, legalClass: true } },
  ingredients: { include: { ingredient: true }, orderBy: { sort: 'asc' as const } },
  routes: { include: { route: true } },
  drugClasses: { include: { drugClass: true } },
  shelfLocation: true,
};

// บาร์โค้ดที่คนกรอก: ตัดช่องว่าง/แป้นไทย; ถ้าเป็นตัวเลขความยาว EAN/UPC ต้อง check digit ถูก
export function cleanBarcode(raw: unknown): string {
  need(typeof raw === 'string' && raw.trim(), 'บาร์โค้ดต้องกรอก');
  const code = normBarcode(raw as string);
  need(code.length >= 4 && code.length <= 64, 'บาร์โค้ดยาว 4–64 ตัวอักษร');
  if (/^\d{8}$|^\d{12,14}$/.test(code)) need(isValidGs1(code), `บาร์โค้ด ${code} เลขตรวจสอบ (หลักสุดท้าย) ไม่ถูกต้อง — ยิงใหม่หรือตรวจตัวเลข`);
  return code;
}

@Injectable()
export class Catalog {
  constructor(private events: Events) {}

  async full(tx: Tx, id: string) {
    return found(await (tx as any).product.findUnique({ where: { id }, include: PRODUCT_INCLUDE }), 'สินค้า');
  }

  // บาร์โค้ดซ้ำกับตัวที่ active อยู่ → บอกว่าเป็นของสินค้าไหน (ไม่ใช่ error DB ดิบ)
  async assertFreeBarcode(tx: Tx, code: string) {
    const dup = await (tx as any).barcode.findFirst({ where: { code, active: true }, include: { productUnit: { include: { product: true, uom: true } } } });
    if (dup) throw new ConflictException(`บาร์โค้ด ${code} ใช้อยู่แล้วกับ ${dup.productUnit.product.code} ${dup.productUnit.product.nameTh} (${dup.productUnit.uom.nameTh})`);
  }

  async addBarcode(tx: Tx, unitId: string, raw: string | null, by: string, opts: { primary?: boolean; source?: string } = {}) {
    const unit = found(await (tx as any).productUnit.findUnique({ where: { id: unitId }, include: { product: true, barcodes: { where: { active: true } } } }), 'หน่วย');
    let code: string;
    let kind: string;
    let source = opts.source || 'manual';
    if (raw) {
      code = cleanBarcode(raw);
      kind = barcodeKind(code);
    } else {
      const prefix = await setting<string>(tx, 'internal_barcode_prefix', '20');
      code = internalEan13(prefix, unit.product.code, unit.unitSeq);
      kind = 'internal';
      source = 'generated';
    }
    await this.assertFreeBarcode(tx, code);
    const primary = opts.primary ?? !unit.barcodes.some((b: any) => b.isPrimary);
    if (primary) await (tx as any).barcode.updateMany({ where: { productUnitId: unitId, isPrimary: true }, data: { isPrimary: false } });
    return (tx as any).barcode.create({ data: { code, productUnitId: unitId, kind, source, isPrimary: primary, createdBy: by } });
  }

  // หน่วยที่ยังไม่มีบาร์โค้ด active → ออกบาร์โค้ดภายในให้ (ตามค่าตั้ง auto_barcode_on_create)
  async autoBarcodes(tx: Tx, productId: string, by: string) {
    if (!(await setting<boolean>(tx, 'auto_barcode_on_create', true))) return;
    const units = await (tx as any).productUnit.findMany({ where: { productId, status: 'active' }, include: { barcodes: { where: { active: true } } } });
    for (const u of units) if (!u.barcodes.length) await this.addBarcode(tx, u.id, null, by);
  }

  // บันทึกสินค้าเปลี่ยน → version+1 + เหตุการณ์พร้อมข้อมูลเต็ม (ปลายทางเก็บ projection)
  async touch(tx: Tx, productId: string, by: string) {
    const p = await (tx as any).product.update({ where: { id: productId }, data: { version: { increment: 1 }, updatedBy: by } });
    const full = await this.full(tx, productId);
    await this.events.emit(tx, 'product.upserted', productId, p.version, { product: summarize(full) });
    await queueCoreSync(tx, productId); // VAL-0011: ส่งกลับตารางเดิมของ core
    return full;
  }
}

// รูปที่ระบบอื่นใช้ (projection / เอกสาร snapshot)
export function summarize(p: any) {
  return {
    id: p.id,
    code: p.code,
    legacyCode: p.legacyCode,
    coreProId: p.coreProId,
    nameTh: p.nameTh,
    nameEn: p.nameEn,
    status: p.status,
    productType: p.productType?.code,
    salesTaxCode: p.salesTaxCode?.code,
    trackLot: p.trackLot,
    trackExpiry: p.trackExpiry,
    saleMode: p.saleMode,
    version: p.version,
    brand: p.brand?.code ?? null,
    brandName: p.brand?.nameTh ?? null,
    categoryIds: (p.categories || []).map((c: any) => c.categoryId),
    // หมวดพร้อมชื่อ/ประเภท (ใช้ทำรายงานตามหมวด) — primary = หมวดหลักของประเภทนั้น
    categories: (p.categories || []).map((c: any) => ({ id: c.categoryId, name: c.category?.nameTh ?? null, type: c.category?.categoryType?.code ?? null, typeName: c.category?.categoryType?.nameTh ?? null, primary: !!c.isPrimary })),
    ingredients: (p.ingredients || []).map((x: any) => ({ id: x.ingredientId, genericName: x.ingredient?.genericName, nameTh: x.ingredient?.nameTh ?? null })),
    // จุดวางขายหน้าร้าน (VAL-0011 P-05) — แสดงใน POS / เรียงใบหยิบ
    shelf: p.shelfLocation ? { code: p.shelfLocation.code, name: p.shelfLocation.name, sortOrder: p.shelfLocation.sortOrder, slot: p.shelfSlot ?? null } : null,
    legalClass: p.drug?.legalClass?.code ?? null,
    // ข้อมูลยาสำหรับฉลาก/ยาควบคุมที่หน้าขาย (null = ไม่ใช่ยา)
    drug: p.drug
      ? {
          legalClass: p.drug.legalClass?.code ?? null,
          legalClassName: p.drug.legalClass?.nameTh ?? null,
          dosageForm: p.drug.dosageForm?.nameTh ?? null,
          needsPharmacist: p.drug.needsPharmacist,
          indication: p.drug.indication ?? null,
          usage: p.drug.usage ?? null,
          caution: p.drug.caution ?? null,
          storageCondition: p.drug.storageCondition ?? null,
          strength: (p.ingredients || []).map((x: any) => `${x.ingredient?.genericName ?? ''} ${Number(x.strength)} ${x.strengthUnit}`.trim()).join(' + ') || null,
        }
      : null,
    units: (p.units || []).map((u: any) => ({
      id: u.id,
      uom: u.uom?.code,
      name: u.label || u.uom?.nameTh,
      uomName: u.uom?.nameTh,
      label: u.label ?? null,
      factorToBase: Number(u.factorToBase),
      isBase: u.isBase,
      status: u.status,
      canPurchase: u.canPurchase,
      canReceive: u.canReceive,
      canSell: u.canSell,
      grossWeightG: u.grossWeightG === null ? null : Number(u.grossWeightG),
      barcodes: (u.barcodes || []).map((b: any) => b.code),
      channels: (u.channels || []).map((c: any) => ({ channel: c.salesChannel?.code, canSell: c.canSell, visible: c.visible })),
    })),
  };
}

export function badRequest(e: unknown): never {
  throw new BadRequestException((e as Error).message);
}
