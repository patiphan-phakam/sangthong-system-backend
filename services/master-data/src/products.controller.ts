// สินค้า หน่วย ช่องทางขาย หมวด ข้อมูลยา ชื่อเรียกอื่น — อ่านได้ทุกคน แก้ต้องมีสิทธิ์ product.manage
import { Body, Controller, ForbiddenException, Get, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { Prisma } from '../generated/prisma';
import { Actor, Can, CurrentActor, can } from './common/auth';
import { audit } from './common/audit';
import { need, optStr, str } from './common/http';
import { PrismaService, Tx } from './common/prisma.service';
import { Catalog, PRODUCT_INCLUDE, UNIT_INCLUDE, badRequest } from './catalog';
import { breakdown, computeFactors, normBarcode } from './rules';
import { bool, found, isUuid, nextCode, optNum, sameVersion } from './support';

const STATUSES = ['active', 'inactive', 'discontinued'];
const SALE_MODES = ['normal', 'freebie_only', 'not_for_sale']; // spec sales-promo 4B
const dec = (v: unknown, f: string) => {
  const x = optNum(v);
  need(x === null || (x >= 0 && x < 1e9), `${f} ต้องเป็นตัวเลขไม่ติดลบ`);
  return x;
};

// ฟิลด์ของหน่วยที่แก้ได้ทุกเวลา (ไม่กระทบตัวคูณ)
const WEIGHT_FIELDS = ['netWeightG', 'grossWeightG', 'volumeMl', 'lengthCm', 'widthCm', 'heightCm'];

function unitExtras(u: any) {
  const out: any = {};
  for (const f of ['netWeightG', 'grossWeightG', 'volumeMl', 'lengthCm', 'widthCm', 'heightCm']) if (u[f] !== undefined) out[f] = dec(u[f], f);
  for (const f of ['canPurchase', 'canReceive', 'canSell', 'isDefaultSale', 'isDefaultPurchase']) if (u[f] !== undefined) out[f] = bool(u[f], false);
  if (u.sortOrder !== undefined) out.sortOrder = Number(u.sortOrder) || 0;
  if (u.label !== undefined) out.label = optStr(u.label, 60);
  if (u.status !== undefined) {
    need(STATUSES.includes(u.status), 'สถานะหน่วยไม่ถูกต้อง');
    out.status = u.status;
  }
  return out;
}

@Controller()
export class ProductsController {
  constructor(private prisma: PrismaService, private catalog: Catalog) {}

  private async refId(tx: Tx, model: string, v: unknown, what: string, field = 'code'): Promise<string | null> {
    if (v === undefined || v === null || v === '') return null;
    const row = isUuid(v)
      ? await (tx as any)[model].findUnique({ where: { id: v } })
      : await (tx as any)[model].findUnique({ where: { [field]: String(v).toUpperCase() } });
    return found(row, what).id;
  }

  // ---------- ค้นหา ----------
  // q: รหัสใหม่ / รหัส Membersoft / pro_id core / บาร์โค้ด (ตรงตัว) + ชื่อไทย/อังกฤษ/สามัญ/ชื่อเรียกอื่น (สะกดผิดได้)
  @Get('products')
  async search(@Query('q') q?: string, @Query('type') type?: string, @Query('status') status?: string, @Query('take') take?: string, @Query('skip') skip?: string, @Query('saleMode') saleMode?: string) {
    const limit = Math.min(200, Number(take) || 50);
    const offset = Math.max(0, Number(skip) || 0);
    const where: any = { deletedAt: null };
    if (status) where.status = status;
    else where.status = { not: 'discontinued' };
    if (type) where.productType = { code: type.toUpperCase() };
    if (saleMode && SALE_MODES.includes(saleMode)) where.saleMode = saleMode;
    const term = (q || '').trim();
    if (!term) {
      const [rows, total] = await Promise.all([
        this.prisma.product.findMany({ where, include: { units: { include: UNIT_INCLUDE, orderBy: { factorToBase: 'asc' } }, productType: true, shelfLocation: { select: { code: true, name: true } } }, orderBy: { updatedAt: 'desc' }, take: limit, skip: offset }),
        this.prisma.product.count({ where }),
      ]);
      return { total, rows };
    }
    const code = normBarcode(term);
    const exact = await this.prisma.product.findMany({
      where: { ...where, OR: [{ code }, { legacyCode: term }, { coreProId: term }, { units: { some: { barcodes: { some: { code, active: true } } } } }] },
      select: { id: true },
    });
    const like = `%${term.replace(/[%_\\]/g, (c) => '\\' + c)}%`;
    const fuzzy: { id: string; score: number }[] = await this.prisma.$queryRaw`
      SELECT p.id, GREATEST(
        public.similarity(p.name_th, ${term}), public.similarity(coalesce(p.name_en, ''), ${term}),
        public.similarity(coalesce(p.generic_name, ''), ${term}), coalesce(max(public.similarity(a.alias, ${term})), 0),
        CASE WHEN p.name_th ILIKE ${like} OR p.name_en ILIKE ${like} OR p.generic_name ILIKE ${like} OR bool_or(a.alias ILIKE ${like}) THEN 0.9 ELSE 0 END
      )::float AS score
      FROM "product" p LEFT JOIN "product_alias" a ON a.product_id = p.id
      WHERE p.deleted_at IS NULL
      GROUP BY p.id
      HAVING GREATEST(public.similarity(p.name_th, ${term}), public.similarity(coalesce(p.name_en, ''), ${term}), public.similarity(coalesce(p.generic_name, ''), ${term}), coalesce(max(public.similarity(a.alias, ${term})), 0)) > 0.25
          OR p.name_th ILIKE ${like} OR p.name_en ILIKE ${like} OR p.generic_name ILIKE ${like} OR bool_or(a.alias ILIKE ${like})
      ORDER BY score DESC LIMIT 500`;
    const ids = Array.from(new Set([...exact.map((x) => x.id), ...fuzzy.map((x) => x.id)]));
    const rows = await this.prisma.product.findMany({ where: { ...where, id: { in: ids } }, include: { units: { include: UNIT_INCLUDE, orderBy: { factorToBase: 'asc' } }, productType: true } });
    const rank = new Map(ids.map((id, i) => [id, i]));
    rows.sort((a, b) => rank.get(a.id)! - rank.get(b.id)!);
    return { total: rows.length, rows: rows.slice(offset, offset + limit), exactMatch: exact.length > 0 };
  }

  @Get('products/:id')
  async get(@Param('id') id: string) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    const p: any = await this.catalog.full(this.prisma, id);
    const now = new Date();
    const prices = await this.prisma.productPrice.findMany({
      where: { productUnit: { productId: id }, effectiveFrom: { lte: now }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }] },
      include: { priceLevel: true },
      orderBy: [{ priceLevel: { sort: 'asc' } }, { minQty: 'asc' }],
    });
    const suppliers = await this.prisma.supplierProduct.findMany({ where: { productId: id }, include: { supplier: { select: { id: true, code: true, displayName: true } } } });
    return { ...p, prices, suppliers };
  }

  // จำนวนหน่วยฐาน → แตกหน่วย (ให้หน้าจอสต๊อกแสดง "1 ลัง 23 โหล ...")
  @Get('products/:id/breakdown')
  async breakdownQty(@Param('id') id: string, @Query('qtyBase') qtyBase: string) {
    const units = await this.prisma.productUnit.findMany({ where: { productId: id, status: 'active' }, include: { uom: true } });
    need(units.length, 'ไม่พบหน่วยของสินค้า');
    return breakdown(Number(qtyBase) || 0, units.map((u) => ({ name: u.label || u.uom.nameTh, factor: Number(u.factorToBase) })));
  }

  // ---------- สร้าง ----------
  // units: [{ uom: 'BOX', contains: 'DOZ', containsQty: 24, grossWeightG, canSell, barcodes: ['885…'], channels: [{ channel: 'ECOM', canSell }] }, …, { uom: 'BTL' }]
  @Post('products')
  @Can('product.manage')
  async create(@Body() b: any, @CurrentActor() a: Actor) {
    need(Array.isArray(b?.units) && b.units.length >= 1 && b.units.length <= 20, 'ต้องมีหน่วยอย่างน้อย 1 หน่วย (ไม่เกิน 20)');
    const keys = b.units.map((u: any) => String(u.uom || '').toUpperCase());
    let factors: Record<string, number>;
    try {
      factors = computeFactors(b.units.map((u: any, i: number) => ({ key: keys[i], containsQty: u.containsQty, containsKey: u.contains ? String(u.contains).toUpperCase() : null })));
    } catch (e) {
      badRequest(e);
    }
    return this.prisma.$transaction(async (tx) => {
      const uoms = await tx.uom.findMany({ where: { code: { in: keys }, active: true } });
      for (const k of keys) need(uoms.some((u) => u.code === k), `ไม่รู้จักหน่วย ${k} — เพิ่มในข้อมูลอ้างอิง "หน่วย" ก่อน`);
      const data = await this.productFields(tx, b, false);
      const code = await nextCode(tx, 'PRODUCT');
      const product = await tx.product.create({ data: { ...data, code, createdBy: a.username, updatedBy: a.username } as any });
      // สร้างจากหน่วยเล็กไปใหญ่ → unit_seq 1 = หน่วยฐาน และหน่วยที่ถูกอ้างมีอยู่ก่อนเสมอ
      const order = keys.map((k: string, i: number) => i).sort((x: number, y: number) => factors[keys[x]] - factors[keys[y]]);
      const ids: Record<string, string> = {};
      let seq = 0;
      for (const i of order) {
        const u = b.units[i];
        const k = keys[i];
        const unit = await tx.productUnit.create({
          data: {
            productId: product.id,
            uomId: uoms.find((x) => x.code === k)!.id,
            unitSeq: ++seq,
            isBase: !u.contains,
            containsQty: u.contains ? u.containsQty : null,
            containsUnitId: u.contains ? ids[String(u.contains).toUpperCase()] : null,
            factorToBase: factors[k],
            ...unitExtras(u),
          },
        });
        ids[k] = unit.id;
        for (const code of Array.isArray(u.barcodes) ? u.barcodes : []) await this.catalog.addBarcode(tx, unit.id, code, a.username, { source: 'supplier' });
        if (Array.isArray(u.channels)) await this.saveChannels(tx, unit.id, u.channels);
      }
      await this.saveAliases(tx, product.id, b.aliases);
      await this.catalog.autoBarcodes(tx, product.id, a.username);
      await audit(tx, a.username, 'PRODUCT', product.id, `สร้างสินค้า ${code}`, { ...data, units: b.units });
      return this.catalog.touch(tx, product.id, a.username);
    });
  }

  private async productFields(tx: Tx, b: any, partial: boolean) {
    const d: any = {};
    const set = (k: string, v: unknown) => (v !== undefined ? (d[k] = v) : undefined);
    if (!partial || b.nameTh !== undefined) d.nameTh = str(b.nameTh, 'ชื่อสินค้า (ไทย)', 250);
    for (const k of ['nameEn', 'genericName', 'tradeName']) if (b[k] !== undefined) d[k] = optStr(b[k], 250);
    if (b.description !== undefined) d.description = optStr(b.description, 5000);
    if (b.legacyCode !== undefined) d.legacyCode = optStr(b.legacyCode, 30);
    if (b.coreProId !== undefined) d.coreProId = optStr(b.coreProId, 30);
    if (!partial || b.productType !== undefined) d.productTypeId = found(await this.refId(tx, 'productType', b.productType ?? 'GENERAL', 'ประเภทสินค้า'), 'ประเภทสินค้า');
    if (!partial || b.salesTaxCode !== undefined) d.salesTaxCodeId = found(await this.refId(tx, 'taxCode', b.salesTaxCode ?? 'VAT7', 'รหัสภาษีขาย'), 'รหัสภาษีขาย');
    if (b.brand !== undefined) d.brandId = await this.refId(tx, 'brand', b.brand, 'ยี่ห้อ');
    if (b.manufacturer !== undefined) d.manufacturerId = await this.refId(tx, 'manufacturer', b.manufacturer, 'ผู้ผลิต');
    set('trackLot', b.trackLot === undefined ? undefined : bool(b.trackLot, true));
    set('trackExpiry', b.trackExpiry === undefined ? undefined : bool(b.trackExpiry, true));
    if (b.saleMode !== undefined) {
      need(SALE_MODES.includes(b.saleMode), 'การขายต้องเป็น normal, freebie_only หรือ not_for_sale');
      d.saleMode = b.saleMode;
    }
    if (b.status !== undefined) {
      need(STATUSES.includes(b.status), 'สถานะไม่ถูกต้อง');
      d.status = b.status;
    }
    if (b.extra !== undefined) {
      need(b.extra === null || (typeof b.extra === 'object' && !Array.isArray(b.extra)), 'extra ต้องเป็น object');
      d.extra = b.extra ?? Prisma.DbNull;
    }
    return d;
  }

  @Patch('products/:id')
  @Can('product.manage')
  async update(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      const p = found(await tx.product.findUnique({ where: { id } }), 'สินค้า');
      sameVersion(p.version, b.version);
      const data = await this.productFields(tx, b, true);
      need(Object.keys(data).length, 'ไม่มีอะไรเปลี่ยน');
      await tx.product.update({ where: { id }, data });
      await audit(tx, a.username, 'PRODUCT', id, 'แก้สินค้า', data);
      return this.catalog.touch(tx, id, a.username);
    });
  }

  // ---------- หน่วย ----------
  // เพิ่มหน่วย: { uom: 'BOX', contains: <unitId หรือ uom code ของหน่วยที่มีอยู่>, containsQty: 24, … }
  @Post('products/:id/units')
  @Can('product.manage')
  async addUnit(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      found(await tx.product.findUnique({ where: { id } }), 'สินค้า');
      const units = await tx.productUnit.findMany({ where: { productId: id }, include: { uom: true } });
      const uom = found(await tx.uom.findUnique({ where: { code: String(b.uom || '').toUpperCase() } }), `หน่วย ${b.uom}`);
      need(!units.some((u) => u.uomId === uom.id), `สินค้านี้มีหน่วย ${uom.nameTh} อยู่แล้ว`);
      const parent = units.find((u) => u.id === b.contains || u.uom.code === String(b.contains || '').toUpperCase());
      need(parent, 'ต้องระบุว่าหน่วยใหม่บรรจุหน่วยไหน (contains)');
      const q = Number(b.containsQty);
      need(q > 0, 'จำนวนที่บรรจุต้องมากกว่า 0');
      const unit = await tx.productUnit.create({
        data: {
          productId: id,
          uomId: uom.id,
          unitSeq: Math.max(0, ...units.map((u) => u.unitSeq)) + 1,
          containsQty: q,
          containsUnitId: parent!.id,
          factorToBase: Math.round(q * Number(parent!.factorToBase) * 10000) / 10000,
          ...unitExtras(b),
        },
      });
      for (const code of Array.isArray(b.barcodes) ? b.barcodes : []) await this.catalog.addBarcode(tx, unit.id, code, a.username, { source: 'supplier' });
      if (Array.isArray(b.channels)) await this.saveChannels(tx, unit.id, b.channels);
      await this.catalog.autoBarcodes(tx, id, a.username);
      await audit(tx, a.username, 'UNIT', unit.id, `เพิ่มหน่วย ${uom.nameTh} = ${q} × ${parent!.uom.nameTh}`, undefined, ['PRODUCT', id]);
      return this.catalog.touch(tx, id, a.username);
    });
  }

  // แก้หน่วย: น้ำหนัก/ขนาด/สวิตช์ แก้ได้เสมอ; containsQty/contains แก้ได้เฉพาะหน่วยที่ยังไม่ถูกใช้ในเอกสาร (ตัวคูณหน่วยที่ซ้อนอยู่คำนวณใหม่ให้)
  // ผู้มีสิทธิ์ unit_weight.manage อย่างเดียว (เช่น คลัง) แก้ได้เฉพาะน้ำหนัก/ขนาด
  @Patch('units/:unitId')
  @Can('product.manage', 'unit_weight.manage')
  async updateUnit(@Param('unitId') unitId: string, @Body() b: any, @CurrentActor() a: Actor) {
    if (!can(a, 'product.manage')) {
      const extra = Object.keys(b || {}).filter((k) => !WEIGHT_FIELDS.includes(k) && k !== 'version');
      if (extra.length) throw new ForbiddenException(`มีสิทธิ์แก้เฉพาะน้ำหนัก/ขนาด (แก้ ${extra.join(', ')} ไม่ได้)`);
    }
    return this.prisma.$transaction(async (tx) => {
      const unit = found(await tx.productUnit.findUnique({ where: { id: unitId } }), 'หน่วย');
      sameVersion(unit.version, b.version);
      const data: any = unitExtras(b);
      const reshape = b.containsQty !== undefined || b.contains !== undefined;
      if (reshape) {
        const all = await tx.productUnit.findMany({ where: { productId: unit.productId } });
        const next = all.map((u) =>
          u.id === unitId
            ? { key: u.id, containsQty: b.containsQty ?? Number(u.containsQty), containsKey: b.contains === undefined ? u.containsUnitId : b.contains }
            : { key: u.id, containsQty: Number(u.containsQty), containsKey: u.containsUnitId },
        );
        let f: Record<string, number>;
        try {
          f = computeFactors(next);
        } catch (e) {
          badRequest(e);
        }
        for (const u of all) {
          const changed = f[u.id] !== Number(u.factorToBase);
          if (changed) need(!u.locked, `หน่วยนี้ถูกใช้ในเอกสารแล้ว เปลี่ยนตัวคูณไม่ได้ — ปิดหน่วยเดิมแล้วเพิ่มหน่วยใหม่แทน`);
          if (u.id === unitId) {
            const n = next.find((x) => x.key === u.id)!;
            Object.assign(data, { containsQty: n.containsKey ? n.containsQty : null, containsUnitId: n.containsKey, isBase: !n.containsKey, factorToBase: f[u.id] });
          } else if (changed) await tx.productUnit.update({ where: { id: u.id }, data: { factorToBase: f[u.id], version: { increment: 1 } } });
        }
      }
      need(Object.keys(data).length, 'ไม่มีอะไรเปลี่ยน');
      await tx.productUnit.update({ where: { id: unitId }, data: { ...data, version: { increment: 1 } } });
      if (Array.isArray(b.channels)) await this.saveChannels(tx, unitId, b.channels);
      await audit(tx, a.username, 'UNIT', unitId, 'แก้หน่วย', b, ['PRODUCT', unit.productId]);
      return this.catalog.touch(tx, unit.productId, a.username);
    });
  }

  // หน่วยไหนขาย/แสดงในช่องทางไหน — ส่งทั้งชุด (แทนของเดิม)
  @Put('units/:unitId/channels')
  @Can('product.manage')
  async channels(@Param('unitId') unitId: string, @Body() b: any, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      const unit = found(await tx.productUnit.findUnique({ where: { id: unitId } }), 'หน่วย');
      await this.saveChannels(tx, unitId, b?.channels);
      await audit(tx, a.username, 'UNIT', unitId, 'ตั้งช่องทางขาย', b?.channels, ['PRODUCT', unit.productId]);
      return this.catalog.touch(tx, unit.productId, a.username);
    });
  }

  private async saveChannels(tx: Tx, unitId: string, list: any) {
    need(Array.isArray(list) && list.length <= 30, 'channels ต้องเป็นรายการ');
    const chans = await tx.salesChannel.findMany();
    await tx.productUnitChannel.deleteMany({ where: { productUnitId: unitId } });
    for (const c of list) {
      const ch = chans.find((x) => x.code === String(c.channel || '').toUpperCase() || x.id === c.channel);
      need(ch, `ไม่รู้จักช่องทาง ${c.channel}`);
      const minQty = optNum(c.minQty) ?? 1;
      const stepQty = optNum(c.stepQty) ?? 1;
      need(minQty > 0 && stepQty > 0, 'จำนวนขั้นต่ำ/ทีละ ต้องมากกว่า 0');
      await tx.productUnitChannel.create({ data: { productUnitId: unitId, salesChannelId: ch!.id, canSell: bool(c.canSell, true), visible: bool(c.visible, true), minQty, stepQty } });
    }
  }

  // ---------- ชื่อเรียกอื่น / หมวด / ข้อมูลยา ----------
  private async saveAliases(tx: Tx, productId: string, list: any) {
    if (list === undefined) return;
    need(Array.isArray(list) && list.length <= 50, 'aliases ต้องเป็นรายการ (ไม่เกิน 50)');
    await tx.productAlias.deleteMany({ where: { productId } });
    const seen = new Set<string>();
    for (const x of list) {
      const alias = str(typeof x === 'string' ? x : x?.alias, 'ชื่อเรียกอื่น', 250);
      if (seen.has(alias)) continue;
      seen.add(alias);
      const kind = typeof x === 'object' && ['synonym', 'misspell', 'legacy_name'].includes(x.kind) ? x.kind : 'synonym';
      await tx.productAlias.create({ data: { productId, alias, kind } });
    }
  }

  @Put('products/:id/aliases')
  @Can('product.manage')
  async aliases(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      found(await tx.product.findUnique({ where: { id } }), 'สินค้า');
      await this.saveAliases(tx, id, b?.aliases);
      await audit(tx, a.username, 'PRODUCT', id, 'ตั้งชื่อเรียกอื่น', b?.aliases);
      return this.catalog.touch(tx, id, a.username);
    });
  }

  // [{ categoryId, isPrimary }] — ทั้งชุด; หมวดประเภทที่ต้อง verify (อาการ) จะยังไม่ verified จนกว่าเรียก verify
  @Put('products/:id/categories')
  @Can('product.manage')
  async categories(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const list = b?.categories;
    need(Array.isArray(list) && list.length <= 100, 'categories ต้องเป็นรายการ');
    return this.prisma.$transaction(async (tx) => {
      found(await tx.product.findUnique({ where: { id } }), 'สินค้า');
      const cats = await tx.category.findMany({ where: { id: { in: list.map((x: any) => x.categoryId).filter(isUuid) } }, include: { categoryType: true } });
      need(cats.length === list.length, 'มีหมวดที่ไม่พบ');
      const old = await tx.productCategory.findMany({ where: { productId: id } });
      const perType: Record<string, { count: number; primary: number }> = {};
      for (const x of list) {
        const c = cats.find((y) => y.id === x.categoryId)!;
        const t = (perType[c.categoryTypeId] = perType[c.categoryTypeId] || { count: 0, primary: 0 });
        t.count++;
        if (x.isPrimary) t.primary++;
        need(t.primary <= 1, `หมวดหลักของ "${c.categoryType.nameTh}" มีได้ 1 หมวด`);
        need(c.categoryType.allowMultiple || t.count <= 1, `"${c.categoryType.nameTh}" เลือกได้หมวดเดียว`);
      }
      await tx.productCategory.deleteMany({ where: { productId: id } });
      for (const x of list) {
        const c = cats.find((y) => y.id === x.categoryId)!;
        const prev = old.find((o) => o.categoryId === c.id); // คงผลการ verify เดิม
        await tx.productCategory.create({ data: { productId: id, categoryId: c.id, categoryTypeId: c.categoryTypeId, isPrimary: !!x.isPrimary, verifiedBy: prev?.verifiedBy ?? null, verifiedAt: prev?.verifiedAt ?? null } });
      }
      await audit(tx, a.username, 'PRODUCT', id, 'ตั้งหมวด', list);
      return this.catalog.touch(tx, id, a.username);
    });
  }

  // ยืนยันหมวดที่ต้องตรวจ (เช่น อาการ) โดยผู้มีความรู้ — บันทึกผู้ยืนยันและเวลา
  @Post('products/:id/categories/:categoryId/verify')
  @Can('product.manage')
  async verifyCategory(@Param('id') id: string, @Param('categoryId') categoryId: string, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      found(await tx.productCategory.findUnique({ where: { productId_categoryId: { productId: id, categoryId } } }), 'หมวดของสินค้านี้');
      await tx.productCategory.update({ where: { productId_categoryId: { productId: id, categoryId } }, data: { verifiedBy: a.username, verifiedAt: new Date() } });
      await audit(tx, a.username, 'PRODUCT', id, 'ยืนยันหมวด', { categoryId });
      return this.catalog.touch(tx, id, a.username);
    });
  }

  // ข้อมูลยา (โครงไว้ ใส่ข้อมูลจริงทีหลัง) — ส่งทั้งชุด
  @Put('products/:id/drug')
  @Can('product.manage')
  async drug(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(b && typeof b === 'object', 'ข้อมูลยาไม่ครบ');
    return this.prisma.$transaction(async (tx) => {
      found(await tx.product.findUnique({ where: { id } }), 'สินค้า');
      const data = {
        fdaRegNo: optStr(b.fdaRegNo, 50),
        dosageFormId: await this.refId(tx, 'dosageForm', b.dosageForm, 'รูปแบบยา'),
        legalClassId: await this.refId(tx, 'legalClass', b.legalClass, 'ประเภทยาตามกฎหมาย'),
        storageCondition: optStr(b.storageCondition, 200),
        needsPharmacist: bool(b.needsPharmacist, false),
        indication: optStr(b.indication, 500),
        usage: optStr(b.usage, 500),
        caution: optStr(b.caution, 500),
      };
      await tx.productDrug.upsert({ where: { productId: id }, create: { productId: id, ...data }, update: data });
      if (Array.isArray(b.ingredients)) {
        await tx.productIngredient.deleteMany({ where: { productId: id } });
        let sort = 0;
        for (const x of b.ingredients) {
          const name = str(x.genericName, 'ชื่อตัวยาสำคัญ', 200);
          const ing = await tx.activeIngredient.upsert({ where: { genericName: name }, create: { genericName: name, atcCode: optStr(x.atcCode, 10) }, update: {} });
          const strength = Number(x.strength);
          need(strength > 0, `ความแรงของ ${name} ต้องมากกว่า 0`);
          await tx.productIngredient.create({ data: { productId: id, ingredientId: ing.id, strength, strengthUnit: str(x.strengthUnit, 'หน่วยความแรง', 20), strengthBasis: optStr(x.strengthBasis, 60), sort: sort++ } });
        }
      }
      if (Array.isArray(b.routes)) {
        await tx.productRoute.deleteMany({ where: { productId: id } });
        for (const r of b.routes) await tx.productRoute.create({ data: { productId: id, routeId: (await this.refId(tx, 'route', r, 'วิธีบริหารยา'))! } });
      }
      if (Array.isArray(b.drugClasses)) {
        await tx.productDrugClass.deleteMany({ where: { productId: id } });
        for (const r of b.drugClasses) await tx.productDrugClass.create({ data: { productId: id, drugClassId: (await this.refId(tx, 'drugClass', r, 'กลุ่มยา'))! } });
      }
      await audit(tx, a.username, 'PRODUCT', id, 'แก้ข้อมูลยา', b);
      return this.catalog.touch(tx, id, a.username);
    });
  }

  // ---------- หมวดหมู่ (tree) ----------
  @Get('categories')
  async categoryList(@Query('type') type?: string) {
    return this.prisma.category.findMany({
      where: type ? { categoryType: { code: type.toUpperCase() } } : {},
      include: { categoryType: { select: { code: true, nameTh: true } }, _count: { select: { products: true } } },
      orderBy: [{ categoryType: { sort: 'asc' } }, { path: 'asc' }],
    });
  }

  @Post('categories')
  @Can('reference.manage')
  async createCategory(@Body() b: any, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      const type = found(await tx.categoryType.findUnique({ where: { code: String(b?.type || '').toUpperCase() } }), 'ประเภทหมวด');
      const parent = b.parentId ? found(await tx.category.findUnique({ where: { id: b.parentId } }), 'หมวดแม่') : null;
      need(!parent || parent.categoryTypeId === type.id, 'หมวดแม่ต้องเป็นประเภทเดียวกัน');
      const code = str(b.code, 'รหัสหมวด', 40).toUpperCase();
      const id = (await tx.$queryRaw<{ id: string }[]>`SELECT gen_random_uuid()::text AS id`)[0].id;
      const row = await tx.category.create({
        data: { id, categoryTypeId: type.id, parentId: parent?.id ?? null, code, nameTh: str(b.nameTh, 'ชื่อหมวด', 150), nameEn: optStr(b.nameEn, 150), path: `${parent?.path || '/'}${id}/`, depth: parent ? parent.depth + 1 : 0, sort: Number(b.sort) || 0, imageUrl: optStr(b.imageUrl, 500) },
      });
      await audit(tx, a.username, 'CATEGORY', row.id, 'เพิ่มหมวด', b);
      return row;
    });
  }

  @Patch('categories/:id')
  @Can('reference.manage')
  async updateCategory(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      found(await tx.category.findUnique({ where: { id } }), 'หมวด');
      const data: any = {};
      if (b.nameTh !== undefined) data.nameTh = str(b.nameTh, 'ชื่อหมวด', 150);
      if (b.nameEn !== undefined) data.nameEn = optStr(b.nameEn, 150);
      if (b.sort !== undefined) data.sort = Number(b.sort) || 0;
      if (b.imageUrl !== undefined) data.imageUrl = optStr(b.imageUrl, 500);
      if (b.status !== undefined) {
        need(STATUSES.includes(b.status), 'สถานะไม่ถูกต้อง');
        data.status = b.status;
      }
      need(Object.keys(data).length, 'ไม่มีอะไรเปลี่ยน (ย้ายหมวดแม่ยังไม่รองรับ)');
      const row = await tx.category.update({ where: { id }, data });
      await audit(tx, a.username, 'CATEGORY', id, 'แก้หมวด', data);
      return row;
    });
  }
}
