// ช่องให้ ecommerce ดึงข้อมูลสินค้าจากข้อมูลหลัก (VAL-0011 P-01 / SRC-0084: แก้ที่ระบบใหม่ที่เดียว แล้ว ecommerce/MemberSoft มาดึงไปใช้)
// SRC-0085: ecommerce ต้องได้ข้อมูลสินค้าทั้งหมด ราคา หน่วย stock ฯลฯ · รูปสินค้า ecommerce เก็บเอง (ไม่ส่ง)
//
// header `x-api-key` = ECOMMERCE_FEED_KEY (≥ 32 ตัว; ไม่ตั้ง = ปิดช่องนี้) — ผ่าน nginx: /svc/master/feed/*
//   GET /feed/products?since=ISO&limit=200&after=<code>  สินค้า (เรียงตามรหัส, หน้าละ ≤ 500, ต่อหน้าด้วย after = next)
//        since = เฉพาะที่เปลี่ยนหลังเวลานั้น (ข้อมูลสินค้า/หน่วย/บาร์โค้ด/หมวด/จุดวาง หรือราคา ตั้ง/เริ่มมีผล/หมดผล) — เก็บ serverTime ของรอบแรกไว้ใช้รอบถัดไป
//        รวมสินค้า inactive/discontinued (ให้ ecommerce ปิดการขาย) และที่ลบแล้ว (deleted: true)
//   GET /feed/stock[?proIds=a,b]   คงเหลือจากคลัง (หน่วยฐาน) ต่อรหัส core — เบา ดึงถี่ได้
//   GET /feed/price-levels         ระดับราคา (P1..)
import { Controller, ForbiddenException, Get, Injectable, NotFoundException, Query, CanActivate, ExecutionContext, UseGuards } from '@nestjs/common';
import { timingSafeEqual } from 'crypto';
import { Public } from './common/auth';
import { need } from './common/http';
import { PrismaService } from './common/prisma.service';
import { ServiceConfig } from './config';
import { PRODUCT_INCLUDE, summarize } from './catalog';

@Injectable()
export class FeedKeyGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const key = (process.env.ECOMMERCE_FEED_KEY || '').trim();
    if (key.length < 32) throw new NotFoundException();
    const got = Buffer.from(String(ctx.switchToHttp().getRequest().headers['x-api-key'] || ''));
    const want = Buffer.from(key);
    if (got.length !== want.length || !timingSafeEqual(got, want)) throw new ForbiddenException('x-api-key ไม่ถูกต้อง');
    return true;
  }
}

const num = (v: any) => (v === null || v === undefined ? null : Number(v));

// ราคาที่มีผลตอนนี้ของสินค้า: [{ unitId, unit, level, minQty, price, priceIncludesVat }]
export function currentPrices(units: any[], rows: any[]) {
  const unitName = new Map(units.map((u) => [u.id, String(u.label || u.uom?.nameTh || '').trim()]));
  return rows.map((r) => ({ unitId: r.productUnitId, unit: unitName.get(r.productUnitId) ?? null, level: r.priceLevel.code, minQty: Number(r.minQty), price: Number(r.price), priceIncludesVat: r.priceLevel.priceIncludesVat, effectiveTo: r.effectiveTo }));
}

export async function stockSummary(config: ServiceConfig, proIds?: string[]): Promise<Record<string, { sellable: number; total: number }>> {
  const base = config.peers.inventory;
  if (!base) return {};
  const res = await fetch(`${base}/api/inventory/internal/stock-summary`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-internal-key': config.internalKey },
    body: JSON.stringify(proIds ? { proIds } : {}),
  }).catch(() => null);
  return res?.ok ? res.json() : {};
}

@Public()
@UseGuards(FeedKeyGuard)
@Controller('feed')
export class FeedController {
  constructor(private prisma: PrismaService, private config: ServiceConfig) {}

  @Get('price-levels')
  levels() {
    return this.prisma.priceLevel.findMany({ where: { active: true }, orderBy: { sort: 'asc' }, select: { code: true, name: true, priceIncludesVat: true } });
  }

  @Get('stock')
  async stockOnly(@Query('proIds') ids?: string) {
    const proIds = ids ? ids.split(',').map((x) => x.trim()).filter(Boolean).slice(0, 5000) : undefined;
    return { serverTime: new Date().toISOString(), unit: 'base', stock: await stockSummary(this.config, proIds) };
  }

  @Get('products')
  products(@Query('since') since?: string, @Query('limit') limit?: string, @Query('after') after?: string) {
    return loadFeed(this.prisma, this.config, { since, limit, after });
  }
}

// ใช้ร่วมกับช่อง MemberSoft (feed-membersoft.ts)
export async function loadFeed(prisma: PrismaService, config: ServiceConfig, q: { since?: string; limit?: string; after?: string; activeOnly?: boolean }) {
const sinceRaw = q.since, limitRaw = q.limit, after = q.after;
  const serverTime = new Date();
  const limit = Math.min(500, Math.max(1, Number(limitRaw) || 200));
  const where: any = {};
  if (sinceRaw) {
    const since = new Date(sinceRaw);
    need(!isNaN(since.getTime()), 'since ต้องเป็นเวลา ISO');
    // ราคาเปลี่ยนไม่แตะ product.updated_at → รวมสินค้าที่ราคาถูกตั้ง/เริ่มมีผล/หมดผลหลัง since
    const priced: { id: string }[] = await prisma.$queryRaw`SELECT DISTINCT u.product_id AS id FROM product_price pp JOIN product_unit u ON u.id = pp.product_unit_id
      WHERE pp.created_at > ${since} OR (pp.effective_from > ${since} AND pp.effective_from <= ${serverTime}) OR (pp.effective_to > ${since} AND pp.effective_to <= ${serverTime})`;
    where.OR = [{ updatedAt: { gt: since } }, { deletedAt: { gt: since } }, ...(priced.length ? [{ id: { in: priced.map((p) => p.id) } }] : [])];
  }
  if (after) where.code = { gt: String(after) };
  if (q.activeOnly) { where.status = 'active'; where.deletedAt = null; }
  const rows = await prisma.product.findMany({ where, include: { ...PRODUCT_INCLUDE, aliases: true }, orderBy: { code: 'asc' }, take: limit });
  const unitIds = rows.flatMap((p: any) => p.units.map((u: any) => u.id));
  const prices = unitIds.length
    ? await prisma.productPrice.findMany({
        where: { productUnitId: { in: unitIds }, effectiveFrom: { lte: serverTime }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: serverTime } }] },
        include: { priceLevel: { select: { code: true, priceIncludesVat: true } } },
        orderBy: [{ minQty: 'asc' }],
      })
    : [];
  const stock = await stockSummary(config, rows.map((p: any) => p.coreProId).filter(Boolean));
  const items = rows.map((p: any) => {
    const s = summarize(p);
    const legacy = (p.categories || []).find((c: any) => c.category?.categoryType?.code === 'LEGACY_GROUP');
    const st = p.coreProId ? stock[p.coreProId] : undefined;
    return {
      ...s,
      deleted: !!p.deletedAt,
      updatedAt: p.updatedAt,
      genericName: p.genericName ?? null,
      tradeName: p.tradeName ?? null,
      description: p.description ?? null,
      productTypeName: p.productType?.nameTh ?? null,
      legacyGroup: legacy?.category?.nameTh ?? null,
      aliases: (p.aliases || []).map((a: any) => a.alias),
      manufacturer: p.manufacturer?.nameTh ?? null,
      units: (p.units || []).map((u: any) => ({
        ...s.units.find((x: any) => x.id === u.id),
        netWeightG: num(u.netWeightG),
        volumeMl: num(u.volumeMl),
        lengthCm: num(u.lengthCm),
        widthCm: num(u.widthCm),
        heightCm: num(u.heightCm),
      })),
      prices: currentPrices(p.units, prices.filter((r) => p.units.some((u: any) => u.id === r.productUnitId))),
      stock: st ? { sellableBase: st.sellable, totalBase: st.total } : null,
    };
  });
  return { serverTime: serverTime.toISOString(), count: items.length, next: items.length === limit ? items[items.length - 1].code : null, items };
}
