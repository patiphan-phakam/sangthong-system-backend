// หาราคาขายจุดเดียวของทุกช่องทาง (POS / ecommerce / เซลล์ / บิล) — กฎอยู่ใน rules.resolvePrice
import { Injectable, Logger } from '@nestjs/common';
import { need } from './common/http';
import { Tx } from './common/prisma.service';
import { ServiceConfig } from './config';
import { belowCost, resolvePrice, round4 } from './rules';
import { found, setting } from './support';

export interface ResolveLine { productUnitId: string; qty: number }

// ต้นทุนเฉลี่ยต่อหน่วยฐาน (ก่อน VAT) จาก inventory ซึ่งยังอ้างสินค้าด้วย pro_id ของ core
// ติดต่อไม่ได้ = ไม่รู้ต้นทุน → ไม่เตือน (ไม่ทำให้ขายไม่ได้)
@Injectable()
export class CostClient {
  private log = new Logger('CostClient');
  constructor(private config: ServiceConfig) {}

  async avgCosts(proIds: string[]): Promise<Record<string, number>> {
    const base = this.config.peers.inventory;
    const ids = Array.from(new Set(proIds.filter(Boolean)));
    if (!base || !ids.length) return {};
    try {
      const res = await fetch(`${base}/api/inventory/internal/avg-costs`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-internal-key': this.config.internalKey },
        body: JSON.stringify({ proIds: ids }),
        signal: AbortSignal.timeout(3000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    } catch (e) {
      this.log.warn(`อ่านต้นทุนจาก inventory ไม่ได้: ${(e as Error).message}`);
      return {};
    }
  }
}

@Injectable()
export class Pricing {
  constructor(private costs: CostClient) {}

  // priceLevel (code) = เลือกระดับราคาเอง เช่น หน้าขายเลือก "ขายส่ง" — ราคาพิเศษลูกค้ายังมาก่อนเสมอ
  async resolve(db: Tx, input: { customerId?: string | null; channel?: string | null; priceLevel?: string | null; at?: Date; lines: ResolveLine[] }) {
    const at = input.at || new Date();
    need(Array.isArray(input.lines) && input.lines.length > 0 && input.lines.length <= 500, 'lines ต้องมี 1–500 รายการ');
    const customer = input.customerId ? found(await (db as any).customer.findUnique({ where: { id: input.customerId } }), 'ลูกค้า') : null;
    const channel = input.channel
      ? found(await (db as any).salesChannel.findUnique({ where: { code: String(input.channel).toUpperCase() } }), `ช่องทาง ${input.channel}`)
      : customer?.defaultChannelId
        ? await (db as any).salesChannel.findUnique({ where: { id: customer.defaultChannelId } })
        : null;
    const picked = input.priceLevel ? found(await (db as any).priceLevel.findUnique({ where: { code: String(input.priceLevel).toUpperCase() } }), `ระดับราคา ${input.priceLevel}`) : null;
    const levelId: string | null = picked?.id ?? customer?.priceLevelId ?? channel?.defaultPriceLevel ?? null;
    need(levelId, 'ไม่รู้ระดับราคา — ระบุลูกค้า หรือช่องทางที่ตั้งระดับราคาเริ่มต้นไว้');
    const level = await (db as any).priceLevel.findUnique({ where: { id: levelId } });
    const fallback = await setting<boolean>(db, 'price_fallback_compute', true);

    const unitIds = Array.from(new Set(input.lines.map((l) => l.productUnitId)));
    const lineUnits = await (db as any).productUnit.findMany({ where: { id: { in: unitIds } }, include: { uom: true, channels: true } });
    const productIds = Array.from(new Set(lineUnits.map((u: any) => u.productId))) as string[];
    const [products, allUnits, levelRows, specials] = await Promise.all([
      (db as any).product.findMany({ where: { id: { in: productIds } }, include: { salesTaxCode: { include: { rates: true } } } }),
      (db as any).productUnit.findMany({ where: { productId: { in: productIds }, status: 'active' } }),
      (db as any).productPrice.findMany({
        where: { priceLevelId: levelId, productUnit: { productId: { in: productIds } }, effectiveFrom: { lte: at }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: at } }] },
        include: { productUnit: { select: { productId: true } } },
      }),
      customer
        ? (db as any).customerPrice.findMany({ where: { customerId: customer.id, productId: { in: productIds }, endedAt: null, effectiveFrom: { lte: at } } })
        : Promise.resolve([]),
    ]);
    const costs = await this.costs.avgCosts(products.map((p: any) => p.coreProId));

    const lines = input.lines.map((l, idx) => {
      const unit = lineUnits.find((u: any) => u.id === l.productUnitId);
      if (!unit) return { idx, productUnitId: l.productUnitId, error: 'ไม่พบหน่วยสินค้า' };
      const p = products.find((x: any) => x.id === unit.productId);
      const qty = Number(l.qty);
      if (!(qty > 0)) return { idx, productUnitId: unit.id, error: 'จำนวนต้องมากกว่า 0' };
      const warnings: string[] = [];
      if (p.status !== 'active') warnings.push('สินค้าไม่ได้เปิดขาย');
      if (unit.status !== 'active' || !unit.canSell) warnings.push(`หน่วย ${unit.label || unit.uom.nameTh} ไม่ได้เปิดขาย`);
      const ch = channel && unit.channels.find((c: any) => c.salesChannelId === channel.id);
      if (ch && !ch.canSell) warnings.push(`หน่วย ${unit.label || unit.uom.nameTh} ไม่ขายในช่องทาง ${channel.name}`);
      if (ch && qty < Number(ch.minQty)) warnings.push(`ขั้นต่ำ ${Number(ch.minQty)} ${unit.label || unit.uom.nameTh}`);
      const units = allUnits.filter((u: any) => u.productId === p.id).map((u: any) => ({ id: u.id, factor: Number(u.factorToBase) }));
      if (!units.some((u: any) => u.id === unit.id)) units.push({ id: unit.id, factor: Number(unit.factorToBase) });
      const r = resolvePrice({
        units,
        unitId: unit.id,
        qty,
        levelRows: levelRows.filter((x: any) => x.productUnit.productId === p.id).map((x: any) => ({ id: x.id, unitId: x.productUnitId, minQty: Number(x.minQty), price: Number(x.price) })),
        specials: specials.filter((x: any) => x.productId === p.id).map((x: any) => ({ id: x.id, priceUnitId: x.priceUnitId, price: Number(x.price), conditionUnitId: x.conditionUnitId, minQty: Number(x.minQty) })),
        fallbackCompute: fallback,
      });
      const rate = currentRate(p.salesTaxCode.rates, at);
      const base = { idx, productId: p.id, productCode: p.code, productUnitId: unit.id, unit: unit.label || unit.uom.nameTh, factorToBase: Number(unit.factorToBase), qty, taxCode: p.salesTaxCode.code, vatRate: rate, priceIncludesVat: level.priceIncludesVat, priceLevel: level.code, warnings };
      const avgCostPerBase = p.coreProId && costs[p.coreProId] !== undefined ? Number(costs[p.coreProId]) : null;
      // ไม่มีราคายังคืนต้นทุน — ของแถม (ราคา 0) ใช้ทำรายงานต้นทุนของแถม
      if (!r) return { ...base, avgCostPerBase, error: `ยังไม่ได้ตั้งราคา ${level.name} ของสินค้านี้` };
      return {
        ...base,
        price: r.price,
        amount: Math.round(r.price * qty * 100) / 100,
        source: r.source,
        priceRowId: r.rowId,
        fromUnitId: r.fromUnitId,
        levelPrice: r.levelPrice,
        pricePerBase: r.pricePerBase,
        avgCostPerBase,
        belowCost: avgCostPerBase === null ? null : belowCost(r.pricePerBase, level.priceIncludesVat, rate, avgCostPerBase),
        specialAboveLevel: r.source === 'CUSTOMER_SPECIAL' && r.levelPrice !== null && r.price > r.levelPrice,
      };
    });
    return { at, customerId: customer?.id ?? null, channel: channel?.code ?? null, priceLevel: level.code, lines };
  }

  // บันทึกแจ้งเตือน (ขายต่ำกว่าทุน / ราคาพิเศษแพงกว่าราคาปกติ) — ใช้ตอนออกเอกสารจริง และตอนตั้งราคา
  async recordAlerts(tx: Tx, customerId: string | null, lines: any[], ref: { refType: string; refId?: string | null }) {
    for (const l of lines) {
      if (l.error) continue;
      const base = { productUnitId: l.productUnitId, customerId, priceSource: l.source, pricePerBase: l.pricePerBase, costPerBase: l.avgCostPerBase, refType: ref.refType, refId: ref.refId ?? null };
      if (l.belowCost) await (tx as any).priceAlert.create({ data: { kind: 'below_cost', ...base } });
      if (l.specialAboveLevel) await (tx as any).priceAlert.create({ data: { kind: 'special_above_level', ...base } });
    }
  }

  // เช็กราคาที่กำลังตั้งเทียบต้นทุน (ใช้ตอนตั้งราคาระดับ/ราคาพิเศษ) — คืนต้นทุนต่อหน่วยฐาน หรือ null
  async costFor(db: Tx, productId: string): Promise<number | null> {
    const p = await (db as any).product.findUnique({ where: { id: productId } });
    if (!p?.coreProId) return null;
    const c = await this.costs.avgCosts([p.coreProId]);
    return c[p.coreProId] !== undefined ? round4(Number(c[p.coreProId])) : null;
  }
}

export function currentRate(rates: { rate: unknown; effectiveFrom: Date; effectiveTo: Date | null }[], at: Date): number {
  const r = rates
    .filter((x) => x.effectiveFrom <= at && (!x.effectiveTo || x.effectiveTo > at))
    .sort((a, b) => b.effectiveFrom.getTime() - a.effectiveFrom.getTime())[0];
  return r ? Number(r.rate) : 0;
}
