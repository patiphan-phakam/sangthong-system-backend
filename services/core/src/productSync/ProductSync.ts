import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Injectable, Module, Param, Put, Req, UseGuards } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AuthGuard } from 'src/auth/auth.guard';
import { PrismaService } from 'src/prisma/prisma.service';

// รับสินค้าจากข้อมูลหลัก (service master-data) มาเขียนลงตารางเดิม — VAL-0011 P-02: master-data เป็นต้นฉบับสินค้า (เพิ่ม 2026-12-16)
// PUT /api/product-sync/:proId  (token ของ service master-data เท่านั้น: username svc-master)
// body: { nameThai, nameEnglish?, nameKeyword?, typeName?, barcode?, units: [{unitName, unitNum}], barcodes: [{barcode, unitName}], removedBarcodes?: [barcode], shelf: {code, name, sortOrder, slot} | null, mustCreate? }
// - dryRun=true: คำนวณผลแล้ว rollback ไม่เขียนอะไร (ไว้ตรวจก่อนเปิดส่งจริง) — ผลมี changes ว่าอะไรจะเปลี่ยน
// - field ที่ไม่ส่งมา = ไม่แตะค่าเดิม · mustCreate=true (สินค้าใหม่จากข้อมูลหลัก) แต่มี proId นี้แล้ว = 409 ไม่ทับ
// - product: ไม่มี = สร้าง (image '' , pro_sold 0) · มี = แก้ชื่อ/คำค้น/บาร์โค้ดหลัก (+ ประเภทถ้าส่ง typeName — หา/สร้าง product_type ตามชื่อ)
// - product_unit: จับคู่ชื่อหน่วย (trim) → แก้ order_unit (1 = เล็กสุด) + unit_num · ไม่มี = สร้าง (unit_num_price = unit_num ตามข้อมูลส่วนใหญ่, unit_num_check 1000)
//   หน่วยใน core ที่ไม่มีในข้อมูลหลัก = ไม่ลบ (บิลเก่าอ้างชื่อหน่วย) แค่รายงานกลับ
// - product_barcode: เพิ่มบาร์โค้ดที่ core ยังไม่มี (เทียบเฉพาะเลขบาร์โค้ดของสินค้านี้ — ไม่แตะ unit_name เดิม ซึ่งข้อมูลเดิมเก็บเป็นตัวคูณ/"0")
//   ลบเฉพาะที่ข้อมูลหลักปิดแล้ว (removedBarcodes) — บาร์โค้ดใน core ที่ข้อมูลหลักไม่รู้จักไม่ลบ (หน้าตรวจบิลยังสแกนได้)
// - shelf / shelf_product: จุดวางขายหน้าร้าน (shelf_id = รหัสจุดวาง) · null = เอาออกจากจุดวาง
// ไม่แตะ product_price (ราคา core ว่างบน production — ราคาอยู่ที่ข้อมูลหลัก/ecommerce)
const str = (v: any, max: number, field: string, required = false) => {
  if (v === undefined || v === null || v === '') {
    if (required) throw new BadRequestException(`${field} ต้องมีค่า`);
    return null;
  }
  return String(v).slice(0, max);
};

class DryRun extends Error {
  constructor(public result: any) {
    super('dry-run');
  }
}

@Injectable()
export class ProductSyncService {
  constructor(public prisma: PrismaService) {}

  async apply(proId: string, b: any) {
    if (!/^[\p{L}\p{M}\p{N}._-]{1,100}$/u.test(proId)) throw new BadRequestException('proId ไม่ถูกต้อง');
    const nameThai = str(b?.nameThai, 200, 'nameThai', true);
    const units: { unitName: string; unitNum: number }[] = (Array.isArray(b?.units) ? b.units : []).map((u: any) => ({ unitName: String(u.unitName || '').trim().slice(0, 100), unitNum: Math.round(Number(u.unitNum)) }));
    if (!units.length || units.some((u) => !u.unitName || !(u.unitNum >= 1))) throw new BadRequestException('units ต้องมีอย่างน้อย 1 หน่วย ชื่อไม่ว่าง ตัวคูณ ≥ 1');
    units.sort((x, y) => x.unitNum - y.unitNum);
    const barcodes: { barcode: string; unitName: string }[] = (Array.isArray(b?.barcodes) ? b.barcodes : []).map((x: any) => ({ barcode: String(x.barcode || '').trim().slice(0, 100), unitName: String(x.unitName || '').trim().slice(0, 100) })).filter((x) => x.barcode);
    const hasShelf = !!b && 'shelf' in b;
    const shelf = b?.shelf ? { code: str(b.shelf.code, 100, 'shelf.code', true)!, name: str(b.shelf.name, 100, 'shelf.name') || String(b.shelf.code), sortOrder: Math.round(Number(b.shelf.sortOrder) || 0), slot: Math.max(1, Math.round(Number(b.shelf.slot) || 1)) } : null;

    const dry = b?.dryRun === true;
    const changes: string[] = [];
    const run = this.prisma.$transaction(async (tx) => {
      let typeNo: string | null = null;
      const typeName = str(b?.typeName, 100, 'typeName');
      if (typeName) {
        const t = (await tx.productType.findFirst({ where: { name: typeName } })) || (await tx.productType.create({ data: { name: typeName } }));
        typeNo = t.proTypeNo;
      }
      const opt = (k: string, max: number) => (b && k in b ? { [k]: str(b[k], max, k) } : {});
      const data: any = { nameThai, ...opt('nameEnglish', 200), ...opt('nameKeyword', 200), ...opt('barcode', 200) };
      const old = await tx.product.findUnique({ where: { proId } });
      if (old && b?.mustCreate) throw new ConflictException(`รหัส ${proId} มีในระบบเดิมแล้ว — ไม่ทับ (ผูกรหัสเดิมให้สินค้านี้ก่อน)`);
      if (old) {
        for (const k of Object.keys(data)) if ((old as any)[k] !== data[k]) changes.push(`${k}: ${(old as any)[k] ?? '-'} → ${data[k] ?? '-'}`);
        if (typeNo && old.typeNo !== typeNo) changes.push(`ประเภท → ${typeName}`);
        await tx.product.update({ where: { proId }, data: { ...data, ...(typeNo ? { typeNo } : {}) } });
      } else {
        changes.push('สร้างสินค้าใหม่');
        await tx.product.create({ data: { proId, ...data, typeNo: typeNo || '', image: '', proSold: 0 } });
      }

      const have = await tx.productUnit.findMany({ where: { proId } });
      const out = { created: !old, units: { created: 0, updated: 0, extra: [] as string[] }, barcodes: { created: 0, removed: 0 }, shelf: shelf?.code || null };
      for (const [i, u] of units.entries()) {
        const cur = have.find((h) => h.unitName.trim() === u.unitName);
        if (!cur) {
          await tx.productUnit.create({ data: { proId, unitName: u.unitName, unitNum: u.unitNum, orderUnit: i + 1, unitNumPrice: u.unitNum, unitNumCheck: 1000 } });
          out.units.created++;
          changes.push(`เพิ่มหน่วย ${u.unitName}×${u.unitNum}`);
        } else if (cur.orderUnit !== i + 1 || cur.unitNum !== u.unitNum) {
          await tx.productUnit.update({ where: { id: cur.id }, data: { orderUnit: i + 1, unitNum: u.unitNum } });
          out.units.updated++;
          changes.push(`หน่วย ${u.unitName}: ลำดับ ${cur.orderUnit}→${i + 1} ตัวคูณ ${cur.unitNum}→${u.unitNum}`);
        }
      }
      out.units.extra = have.filter((h) => !units.some((u) => u.unitName === h.unitName.trim())).map((h) => h.unitName);

      const bcs = await tx.productBarcode.findMany({ where: { proId } });
      const keep = new Set(barcodes.map((x) => x.barcode));
      const removed = new Set((Array.isArray(b?.removedBarcodes) ? b.removedBarcodes : []).map((x: any) => String(x).trim()).filter((x: string) => x && !keep.has(x)));
      const gone = bcs.filter((x) => removed.has(x.barcode.trim()));
      if (gone.length) await tx.productBarcode.deleteMany({ where: { id: { in: gone.map((x) => x.id) } } });
      const haveCodes = new Set(bcs.map((x) => x.barcode.trim()));
      const add = barcodes.filter((x, i) => !haveCodes.has(x.barcode) && barcodes.findIndex((y) => y.barcode === x.barcode) === i);
      if (add.length) await tx.productBarcode.createMany({ data: add.map((x) => ({ proId, barcode: x.barcode, unitName: x.unitName })) });
      out.barcodes = { created: add.length, removed: gone.length };
      gone.forEach((x) => changes.push(`ลบบาร์โค้ด ${x.barcode} (${x.unitName})`));
      add.forEach((x) => changes.push(`เพิ่มบาร์โค้ด ${x.barcode} (${x.unitName})`));

      const sp = await tx.shelfProduct.findUnique({ where: { proId } });
      if (shelf && (sp?.shelfId !== shelf.code || sp?.level !== shelf.slot)) changes.push(`จุดวาง ${sp?.shelfId ?? '-'} → ${shelf.code}/${shelf.slot}`);
      if (!shelf && hasShelf && sp) changes.push(`เอาออกจากจุดวาง ${sp.shelfId}`);
      if (shelf) {
        await tx.shelf.upsert({ where: { shelfId: shelf.code }, create: { shelfId: shelf.code, name: shelf.name, level: shelf.sortOrder }, update: { name: shelf.name, level: shelf.sortOrder } });
        await tx.shelfProduct.upsert({ where: { proId }, create: { proId, shelfId: shelf.code, level: shelf.slot }, update: { shelfId: shelf.code, level: shelf.slot } });
      } else if (hasShelf) await tx.shelfProduct.deleteMany({ where: { proId } });
      if (out.units.extra.length) changes.push(`หน่วยใน core ที่ข้อมูลหลักไม่มี (ไม่ลบ): ${out.units.extra.join(', ')}`);
      if (dry) throw new DryRun({ ...out, changes });
      return { ...out, changes };
    });
    return run.catch((e) => {
      if (e instanceof DryRun) return { dryRun: true, ...e.result };
      throw e;
    });
  }
}

@Controller('product-sync')
@UseGuards(AuthGuard)
export class ProductSyncController {
  constructor(private svc: ProductSyncService) {}

  // สภาพปัจจุบันใน core ของสินค้านี้ (ตรวจผลการส่ง) — svc-master เท่านั้น
  @Get(':proId')
  async state(@Param('proId') proId: string, @Req() req: any) {
    if (req.user?.username !== 'svc-master') throw new ForbiddenException('เฉพาะ service ข้อมูลหลัก (svc-master)');
    const [product, units, barcodes, shelfProduct] = await Promise.all([
      this.svc.prisma.product.findUnique({ where: { proId }, select: { proId: true, nameThai: true, nameEnglish: true, barcode: true, typeNo: true } }),
      this.svc.prisma.productUnit.findMany({ where: { proId }, orderBy: { orderUnit: 'asc' }, select: { unitName: true, unitNum: true, orderUnit: true } }),
      this.svc.prisma.productBarcode.findMany({ where: { proId }, select: { barcode: true, unitName: true } }),
      this.svc.prisma.shelfProduct.findUnique({ where: { proId }, select: { shelfId: true, level: true } }),
    ]);
    const shelf = shelfProduct ? await this.svc.prisma.shelf.findUnique({ where: { shelfId: shelfProduct.shelfId }, select: { shelfId: true, name: true, level: true } }) : null;
    return { product, units, barcodes, shelfProduct, shelf };
  }

  @Put(':proId')
  put(@Param('proId') proId: string, @Body() b: any, @Req() req: any) {
    if (req.user?.username !== 'svc-master') throw new ForbiddenException('เฉพาะ service ข้อมูลหลัก (svc-master)');
    return this.svc.apply(proId, b);
  }
}

@Module({ controllers: [ProductSyncController], providers: [ProductSyncService, PrismaService, JwtService] })
export class ProductSyncModule {}
