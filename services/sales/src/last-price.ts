// ราคาครั้งก่อนของลูกค้า (VAL-0027 R26-S1 / Q-0404, 2026-12-25) — หน้าขายโชว์คู่ราคาระดับ ไม่ใช้เป็นค่าเริ่ม
// ลำดับ: บิลชำระแล้วล่าสุดของลูกค้าในระบบใหม่ (บรรทัดขายปกติ) → ราคาที่ยกมาจาก MemberSoft (legacy_last_price)
// ราคา = ต่อหน่วยที่ขายครั้งนั้น + ตัวคูณ — หน้าเว็บแปลงเป็นหน่วยของบรรทัด (ราคา ÷ ตัวคูณ × ตัวคูณของหน่วยบรรทัด)
import { Body, Controller, Post } from '@nestjs/common';
import { Can } from './common/auth';
import { PrismaService } from './common/prisma.service';
import { MasterClient, isUuid } from './support';

export interface LastPrice { price: number; unitName: string; factor: number; at: string | null; source: 'pos' | 'membersoft'; docNo?: string | null }

const n = (v: unknown) => Number(v);
// รหัส MemberSoft: เทียบแบบตัด 0 หน้า (ตรงกับ legacy_code ใน master-data และ index legacy_last_price_key)
export const msKey = (c: string) => c.trim().replace(/^0+/, '');
const day = (d: Date | string | null | undefined) => (d ? new Date(d).toISOString().slice(0, 10) : null);

// รวมผล: บิลในระบบใหม่ชนะเสมอ (ใหม่กว่าข้อมูลที่ยกมา)
export function pickLastPrices(
  items: { productId: string; legacyCode?: string | null }[],
  pos: { product_id: string; unit_name: string; factor_to_base: unknown; net: unknown; paid_at: Date | string | null; doc_no: string | null }[],
  legacy: { ms_product: string; unit_name: string; unit_factor: unknown; price: unknown; net_price: unknown; sold_at: Date | string | null }[],
): Record<string, LastPrice> {
  const byPos = new Map(pos.map((r) => [r.product_id, r]));
  const byCode = new Map(legacy.map((r) => [msKey(r.ms_product), r]));
  const out: Record<string, LastPrice> = {};
  for (const it of items) {
    const p = byPos.get(it.productId);
    if (p) { out[it.productId] = { price: n(p.net), unitName: p.unit_name, factor: n(p.factor_to_base), at: day(p.paid_at), source: 'pos', docNo: p.doc_no }; continue; }
    const l = it.legacyCode ? byCode.get(msKey(it.legacyCode)) : undefined;
    if (l) out[it.productId] = { price: n(l.net_price ?? l.price), unitName: l.unit_name, factor: n(l.unit_factor), at: day(l.sold_at), source: 'membersoft' };
  }
  return out;
}

@Controller()
export class LastPriceController {
  constructor(private prisma: PrismaService, private master: MasterClient) {}

  // POST /sales/last-prices {customerId, productIds: [...]} (≤ 300)
  // รหัส MemberSoft ของลูกค้า/สินค้า (legacyCode) ถาม master-data — ถามไม่ได้ = ใช้แค่บิลในระบบใหม่
  @Post('sales/last-prices')
  @Can('pos.sell')
  async lastPrices(@Body() b: any) {
    const customerId = isUuid(b?.customerId) ? String(b.customerId) : null;
    const ids: string[] = Array.from(new Set<string>((Array.isArray(b?.productIds) ? b.productIds : []).filter(isUuid).map(String))).slice(0, 300);
    if (!customerId || !ids.length) return { prices: {} };
    const [pos, legacyMap] = await Promise.all([
      this.prisma.$queryRaw<any[]>`
        SELECT DISTINCT ON (l.product_id) l.product_id::text AS product_id, l.unit_name, l.factor_to_base, (l.unit_price - l.discount_per_unit) AS net, s.paid_at, s.doc_no
        FROM sale_line l JOIN sale s ON s.id = l.sale_id
        WHERE s.customer_id = ${customerId}::uuid AND s.status = 'paid' AND l.line_type = 'normal' AND l.product_id = ANY(${ids}::uuid[])
        ORDER BY l.product_id, s.paid_at DESC, l.idx DESC`,
      this.legacyCodes(customerId, ids),
    ]);
    const items = ids.map((productId) => ({ productId, legacyCode: legacyMap.products.get(productId) ?? null }));
    const codes = items.map((x) => x.legacyCode).filter((x): x is string => !!x).map(msKey);
    const legacy = legacyMap.customer && codes.length
      ? await this.prisma.$queryRaw<any[]>`
          SELECT ms_product, unit_name, unit_factor, price, net_price, sold_at FROM legacy_last_price
          WHERE ltrim(ms_customer, '0') = ${msKey(legacyMap.customer)} AND ltrim(ms_product, '0') = ANY(${codes}::text[])`
      : [];
    return { prices: pickLastPrices(items, pos, legacy) };
  }

  private async legacyCodes(customerId: string, productIds: string[]) {
    try {
      const [cs, ps] = await Promise.all([this.master.customers([customerId]), this.master.products(productIds)]);
      const customer = (Array.isArray(cs) ? cs : []).find((c: any) => c.id === customerId)?.legacyCode || null;
      const products = new Map<string, string>((Array.isArray(ps) ? ps : []).filter((p: any) => p.legacyCode).map((p: any) => [p.id, String(p.legacyCode)]));
      return { customer: customer ? String(customer) : null, products };
    } catch {
      return { customer: null, products: new Map<string, string>() };
    }
  }
}
