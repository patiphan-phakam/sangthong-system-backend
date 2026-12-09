// ราคาขายตามระดับ, ราคาพิเศษลูกค้า (+ reset), หาราคา, แจ้งเตือนราคา
// ราคาไม่ถูกแก้ทับ: เปลี่ยนราคา = ปิดแถวเดิม + เพิ่มแถวใหม่ (DB บังคับด้วย trigger) จึงมีประวัติเสมอ
import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { Actor, Can, CurrentActor } from './common/auth';
import { audit } from './common/audit';
import { need, optStr, str } from './common/http';
import { PrismaService, Tx } from './common/prisma.service';
import { Events } from './outbox';
import { Pricing, currentRate } from './pricing';
import { belowCost, round2, round4, suggestPrice } from './rules';
import { found, isUuid, optNum } from './support';

@Controller()
export class PricesController {
  constructor(private prisma: PrismaService, private pricing: Pricing, private events: Events) {}

  // ---------- ราคาระดับ ----------
  // ประวัติราคาของสินค้า (ทุกหน่วย ทุกระดับ) — ?current=true เฉพาะที่มีผลตอนนี้
  @Get('products/:id/prices')
  history(@Param('id') id: string, @Query('current') current?: string) {
    const now = new Date();
    return this.prisma.productPrice.findMany({
      where: { productUnit: { productId: id }, ...(current === 'true' ? { effectiveFrom: { lte: now }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }] } : {}) },
      include: { priceLevel: { select: { code: true, name: true } }, productUnit: { select: { id: true, uom: { select: { code: true, nameTh: true } } } } },
      orderBy: [{ effectiveFrom: 'desc' }],
      take: 500,
    });
  }

  // ตั้งราคา (ทีละหลายแถวใน transaction เดียว): rows: [{ productUnitId, level: 'P1', minQty?: 1, price, effectiveFrom?: ISO, reason? }]
  // แถวเดิมของ หน่วย×ระดับ×ขั้นจำนวน เดียวกันที่ยังมีผล → ปิดที่เวลาเริ่มของราคาใหม่
  @Post('prices')
  @Can('price.manage')
  async setPrices(@Body() b: any, @CurrentActor() a: Actor) {
    const rows = b?.rows;
    need(Array.isArray(rows) && rows.length > 0 && rows.length <= 500, 'rows ต้องมี 1–500 รายการ');
    return this.prisma.$transaction(async (tx) => {
      const levels = await tx.priceLevel.findMany();
      const out = [];
      const touched = new Set<string>();
      for (const r of rows) {
        const unit = found(await tx.productUnit.findUnique({ where: { id: r.productUnitId }, include: { uom: true, product: { include: { salesTaxCode: { include: { rates: true } } } } } }), 'หน่วย');
        const level = levels.find((l) => l.code === String(r.level || '').toUpperCase() || l.id === r.level);
        need(level, `ไม่รู้จักระดับราคา ${r.level}`);
        const price = Number(r.price);
        need(Number.isFinite(price) && price >= 0, 'ราคาต้องเป็นตัวเลขไม่ติดลบ');
        const minQty = optNum(r.minQty) ?? 1;
        need(minQty > 0, 'ขั้นจำนวนต้องมากกว่า 0');
        const from = r.effectiveFrom ? new Date(r.effectiveFrom) : new Date();
        need(!isNaN(from.getTime()), 'วันที่มีผลไม่ถูกต้อง');
        const open = await tx.productPrice.findMany({ where: { productUnitId: unit.id, priceLevelId: level!.id, minQty, OR: [{ effectiveTo: null }, { effectiveTo: { gt: from } }] } });
        for (const o of open) {
          need(o.effectiveFrom < from, `มีราคาที่ตั้งล่วงหน้าไว้แล้ว (เริ่ม ${o.effectiveFrom.toISOString()}) — ยกเลิกแถวนั้นก่อน`);
          await tx.productPrice.update({ where: { id: o.id }, data: { effectiveTo: from } });
        }
        const row = await tx.productPrice.create({ data: { productUnitId: unit.id, priceLevelId: level!.id, minQty, price, effectiveFrom: from, reason: optStr(r.reason, 200), createdBy: a.username } });
        const cost = await this.pricing.costFor(tx, unit.productId);
        const perBase = round4(price / Number(unit.factorToBase));
        const rate = currentRate(unit.product.salesTaxCode.rates, from);
        const low = belowCost(perBase, level!.priceIncludesVat, rate, cost);
        if (low) await tx.priceAlert.create({ data: { kind: 'below_cost', productUnitId: unit.id, priceSource: 'LEVEL', pricePerBase: perBase, costPerBase: cost, refType: 'PRICE_SETUP', refId: row.id } });
        out.push({ ...row, productId: unit.productId, unit: unit.label || unit.uom.nameTh, level: level!.code, belowCost: low, avgCostPerBase: cost });
        touched.add(unit.productId);
      }
      for (const pid of touched) await audit(tx, a.username, 'PRICE', pid, 'ตั้งราคา', out.filter((o: any) => o.productId === pid).map((o: any) => ({ unit: o.unit, level: o.level, price: o.price, minQty: o.minQty, effectiveFrom: o.effectiveFrom, belowCost: o.belowCost })), ['PRODUCT', pid]);
      for (const pid of touched) await this.events.emit(tx, 'price.changed', pid, Math.floor(Date.now() / 1000), { productId: pid });
      return out;
    });
  }

  // ยกเลิกราคา (ปิดแถว) — ราคาที่ตั้งล่วงหน้าแล้วยังไม่เริ่ม ปิดที่เวลาเริ่มของมันเอง (= ไม่เคยมีผล)
  @Post('prices/:id/close')
  @Can('price.manage')
  async close(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      const row = found(await tx.productPrice.findUnique({ where: { id }, include: { productUnit: true } }), 'ราคา');
      need(!row.effectiveTo || row.effectiveTo > new Date(), 'ราคานี้ปิดไปแล้ว');
      const now = new Date();
      const end = row.effectiveFrom > now ? new Date(row.effectiveFrom.getTime() + 1) : now;
      await tx.productPrice.update({ where: { id }, data: { effectiveTo: end } });
      await audit(tx, a.username, 'PRICE', id, 'ปิดราคา', { reason: optStr(b?.reason, 200) }, ['PRODUCT', row.productUnit.productId]);
      await this.events.emit(tx, 'price.changed', row.productUnit.productId, Math.floor(Date.now() / 1000), { productId: row.productUnit.productId });
      return { ok: true };
    });
  }

  // ช่วยตั้งราคาหน่วยใหญ่ (ไม่บันทึก): ราคาหน่วยเล็ก × อัตราส่วน − ส่วนลด% ปัดตามขั้น
  @Post('prices/suggest')
  async suggest(@Body() b: any) {
    const [target, from] = await Promise.all([
      this.prisma.productUnit.findUnique({ where: { id: b?.productUnitId } }),
      this.prisma.productUnit.findUnique({ where: { id: b?.fromUnitId } }),
    ]);
    need(target && from && target.productId === from.productId, 'หน่วยไม่ถูกต้อง');
    const level = found(await this.prisma.priceLevel.findUnique({ where: { code: String(b.level || 'P1').toUpperCase() } }), 'ระดับราคา');
    const now = new Date();
    const src = await this.prisma.productPrice.findFirst({ where: { productUnitId: from!.id, priceLevelId: level.id, minQty: 1, effectiveFrom: { lte: now }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }] } });
    need(src, 'หน่วยต้นทางยังไม่มีราคาในระดับนี้');
    const ratio = Number(target!.factorToBase) / Number(from!.factorToBase);
    const plain = round2(Number(src!.price) * ratio);
    return { ratio, fromPrice: Number(src!.price), plain, suggested: suggestPrice(Number(src!.price), ratio, Number(b.discountPct) || 0, Number(b.roundTo) || 0) };
  }

  // ---------- หาราคา ----------
  // { customerId?, channel?: 'POS', at?, lines: [{ productUnitId, qty }], record?: { refType: 'BILL', refId } }
  // record = เอกสารจริง → บันทึกแจ้งเตือนต่ำกว่าทุน/ราคาพิเศษแพงกว่าปกติ; ไม่ส่ง = แค่ถามราคา
  @Post('prices/resolve')
  async resolve(@Body() b: any) {
    return resolveAndRecord(this.prisma, this.pricing, b);
  }

  // ---------- ราคาพิเศษลูกค้า ----------
  @Get('customers/:id/special-prices')
  special(@Param('id') id: string, @Query('history') history?: string) {
    return this.prisma.customerPrice.findMany({
      where: { customerId: id, ...(history === 'true' ? {} : { endedAt: null }) },
      include: {
        product: { select: { id: true, code: true, legacyCode: true, nameTh: true } },
        priceUnit: { select: { id: true, factorToBase: true, uom: { select: { nameTh: true } } } },
        conditionUnit: { select: { id: true, uom: { select: { nameTh: true } } } },
      },
      orderBy: { createdAt: 'desc' },
      take: 1000,
    });
  }

  @Get('products/:id/special-prices')
  specialByProduct(@Param('id') id: string) {
    return this.prisma.customerPrice.findMany({
      where: { productId: id, endedAt: null },
      include: { customer: { select: { id: true, code: true, displayName: true } }, priceUnit: { select: { uom: { select: { nameTh: true } } } }, conditionUnit: { select: { uom: { select: { nameTh: true } } } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  // ตั้งราคาพิเศษ (รายสินค้า): { customerId, productId, priceUnitId, price, conditionUnitId?, minQty?, note? }
  // ราคาพิเศษใช้จนกว่าจะ reset; ตั้งซ้ำเงื่อนไขเดิม = ราคาใหม่แทนราคาเดิม
  @Post('customer-prices')
  @Can('customer_price.manage')
  async setSpecial(@Body() b: any, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      const customer = found(await tx.customer.findUnique({ where: { id: b?.customerId } }), 'ลูกค้า');
      const product = found(await tx.product.findUnique({ where: { id: b?.productId }, include: { salesTaxCode: { include: { rates: true } } } }), 'สินค้า');
      const priceUnit = found(await tx.productUnit.findUnique({ where: { id: b?.priceUnitId } }), 'หน่วยของราคา');
      need(priceUnit.productId === product.id, 'หน่วยของราคาไม่ใช่ของสินค้านี้');
      let condId: string | null = null;
      if (b.conditionUnitId) {
        const cu = found(await tx.productUnit.findUnique({ where: { id: b.conditionUnitId } }), 'หน่วยเงื่อนไข');
        need(cu.productId === product.id, 'หน่วยเงื่อนไขไม่ใช่ของสินค้านี้');
        condId = cu.id;
      }
      const price = Number(b.price);
      need(Number.isFinite(price) && price >= 0, 'ราคาต้องเป็นตัวเลขไม่ติดลบ');
      const minQty = optNum(b.minQty) ?? 1;
      need(minQty > 0, 'จำนวนขั้นต่ำต้องมากกว่า 0');
      const same = await tx.customerPrice.findMany({ where: { customerId: customer.id, productId: product.id, priceUnitId: priceUnit.id, conditionUnitId: condId, minQty, endedAt: null } });
      for (const s of same) await tx.customerPrice.update({ where: { id: s.id }, data: { endedAt: new Date(), endReason: 'ตั้งราคาใหม่แทน', endedBy: a.username } });
      const row = await tx.customerPrice.create({ data: { customerId: customer.id, productId: product.id, priceUnitId: priceUnit.id, price, conditionUnitId: condId, minQty, setBy: a.username, note: optStr(b.note, 300) } });
      const level = await tx.priceLevel.findUnique({ where: { id: customer.priceLevelId } });
      const cost = await this.pricing.costFor(tx, product.id);
      const perBase = round4(price / Number(priceUnit.factorToBase));
      const rate = currentRate(product.salesTaxCode.rates, new Date());
      const low = belowCost(perBase, level!.priceIncludesVat, rate, cost);
      if (low) await tx.priceAlert.create({ data: { kind: 'below_cost', productUnitId: priceUnit.id, customerId: customer.id, priceSource: 'CUSTOMER_SPECIAL', pricePerBase: perBase, costPerBase: cost, refType: 'PRICE_SETUP', refId: row.id } });
      await audit(tx, a.username, 'CUSTOMER_PRICE', row.id, `ตั้งราคาพิเศษ ${customer.code} ${product.code}`, { price, priceUnitId: priceUnit.id, conditionUnitId: condId, minQty, replaced: same.map((s) => s.id), productId: product.id }, ['CUSTOMER', customer.id]);
      await this.events.emit(tx, 'customer_price.changed', customer.id, Math.floor(Date.now() / 1000), { customerId: customer.id, productId: product.id });
      return { ...row, belowCost: low, avgCostPerBase: cost };
    });
  }

  // reset ราคาพิเศษ → ลูกค้ากลับไปใช้ระดับราคาปกติของตัวเอง
  // { customerId } รายลูกค้า · { productId } รายสินค้า (ทุกลูกค้า) · ทั้งสอง = เฉพาะคู่นี้ · { all: true } ทั้งหมด; reason ต้องมี
  @Post('customer-prices/reset')
  @Can('customer_price.manage')
  async reset(@Body() b: any, @CurrentActor() a: Actor) {
    const customerId = b?.customerId || null;
    const productId = b?.productId || null;
    need(customerId || productId || b?.all === true, 'ระบุ customerId และ/หรือ productId หรือ all: true');
    need(!(b?.all === true && (customerId || productId)), 'all: true ใช้คู่กับ customerId/productId ไม่ได้');
    need((!customerId || isUuid(customerId)) && (!productId || isUuid(productId)), 'id ไม่ถูกต้อง');
    const reason = str(b?.reason, 'เหตุผลการ reset', 300);
    return this.prisma.$transaction(async (tx: Tx) => {
      const where = { endedAt: null, ...(customerId ? { customerId } : {}), ...(productId ? { productId } : {}) };
      const affected = await (tx as any).customerPrice.findMany({ where, select: { id: true, customerId: true } });
      const r = await (tx as any).customerPriceReset.create({ data: { customerId, productId, affected: affected.length, reason, by: a.username } });
      await (tx as any).customerPrice.updateMany({ where: { id: { in: affected.map((x: any) => x.id) } }, data: { endedAt: new Date(), endReason: `reset: ${reason}`.slice(0, 200), endedBy: a.username, resetId: r.id } });
      await audit(tx, a.username, 'CUSTOMER_PRICE', r.id, 'reset ราคาพิเศษ', { customerId, productId, all: b.all === true, affected: affected.length, reason }, customerId ? ['CUSTOMER', customerId] : productId ? ['PRODUCT', productId] : undefined);
      for (const c of Array.from(new Set(affected.map((x: any) => x.customerId))) as string[])
        await this.events.emit(tx, 'customer_price.changed', c, Math.floor(Date.now() / 1000), { customerId: c, reset: r.id });
      return r;
    });
  }

  @Get('customer-prices/resets')
  resets() {
    return this.prisma.customerPriceReset.findMany({ orderBy: { at: 'desc' }, take: 200 });
  }

  // ---------- แจ้งเตือนราคา ----------
  @Get('price-alerts')
  alerts(@Query('open') open?: string, @Query('kind') kind?: string) {
    return this.prisma.priceAlert.findMany({
      where: { ...(open === 'false' ? {} : { ackAt: null }), ...(kind ? { kind: kind as any } : {}) },
      include: { productUnit: { select: { id: true, uom: { select: { nameTh: true } }, product: { select: { id: true, code: true, legacyCode: true, nameTh: true } } } }, customer: { select: { id: true, code: true, displayName: true } } },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
  }

  @Post('price-alerts/:id/ack')
  @Can('price_alert.ack')
  async ack(@Param('id') id: string, @CurrentActor() a: Actor) {
    const row = found(await this.prisma.priceAlert.findUnique({ where: { id } }), 'แจ้งเตือน');
    need(!row.ackAt, 'รับทราบไปแล้ว');
    return this.prisma.$transaction(async (tx) => {
      const out = await tx.priceAlert.update({ where: { id }, data: { ackBy: a.username, ackAt: new Date() } });
      const unit = await tx.productUnit.findUnique({ where: { id: row.productUnitId } });
      await audit(tx, a.username, 'PRICE_ALERT', id, 'รับทราบแจ้งเตือนราคา', { kind: row.kind, customerId: row.customerId }, unit ? ['PRODUCT', unit.productId] : undefined);
      return out;
    });
  }
}

export async function resolveAndRecord(prisma: PrismaService, pricing: Pricing, b: any) {
  need(b && typeof b === 'object', 'ข้อมูลไม่ครบ');
  const at = b.at ? new Date(b.at) : new Date();
  need(!isNaN(at.getTime()), 'at ไม่ถูกต้อง');
  const result = await pricing.resolve(prisma, { customerId: b.customerId || null, channel: b.channel || null, priceLevel: b.priceLevel || null, at, lines: b.lines });
  if (b.record?.refType) {
    need(/^[A-Z][A-Z0-9_]{1,29}$/.test(b.record.refType), "refType ใช้ A-Z 0-9 _ เช่น BILL, ORDER");
    await prisma.$transaction((tx) => pricing.recordAlerts(tx, result.customerId, result.lines, { refType: b.record.refType, refId: optStr(b.record.refId, 60) }));
  }
  return result;
}
