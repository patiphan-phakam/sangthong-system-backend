// ประวัติซื้อของลูกค้าที่หน้าขาย (SRC-0121): บิลล่าสุด + สินค้าที่เคยซื้อ — บิลระบบใหม่ (ประวัติ MemberSoft เข้าเมื่อได้ข้อมูล Q-0400)
// ทุกคนที่ขายได้ (pos.sell) เห็นประวัติของลูกค้าที่เลือก ไม่จำกัดเฉพาะบิลที่ตัวเองขาย — ใช้บริการลูกค้า
import { Body, Controller, Post } from '@nestjs/common';
import { Can } from './common/auth';
import { PrismaService } from './common/prisma.service';
import { isUuid } from './support';

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

export function shapeHistory(bills: any[], lines: any[], products: any[]) {
  const bySale = new Map<string, any[]>();
  for (const l of lines) bySale.set(l.sale_id, [...(bySale.get(l.sale_id) || []), l]);
  return {
    bills: bills.map((b) => ({
      id: b.id,
      docNo: b.doc_no,
      docKind: b.doc_kind,
      status: b.status,
      paidAt: b.paid_at,
      total: num(b.total),
      seller: b.seller,
      deliveryMethod: b.delivery_method,
      lines: (bySale.get(b.id) || []).map((l) => ({
        productId: l.product_id,
        productCode: l.product_code,
        name: l.name,
        unitId: l.unit_id,
        unitName: l.unit_name,
        factor: num(l.factor_to_base),
        qty: num(l.qty),
        price: num(l.net),
        lineTotal: num(l.line_total),
        free: l.line_type === 'free_gift',
      })),
    })),
    products: products.map((p) => ({
      productId: p.product_id,
      productCode: p.product_code,
      name: p.name,
      lastAt: p.paid_at,
      lastDocNo: p.doc_no,
      unitId: p.unit_id,
      unitName: p.unit_name,
      factor: num(p.factor_to_base),
      lastQty: num(p.qty),
      lastPrice: num(p.net),
      times: Number(p.times),
      qtyBase: num(p.qty_base),
    })),
  };
}

@Controller()
export class CustomerHistoryController {
  constructor(private prisma: PrismaService) {}

  // POST /sales/customer-history {customerId, bills? (≤ 50, ค่าเริ่ม 20), days? (สินค้าย้อนหลัง ≤ 1,095 วัน, ค่าเริ่ม 730)}
  @Post('sales/customer-history')
  @Can('pos.sell')
  async history(@Body() b: any) {
    const customerId = isUuid(b?.customerId) ? String(b.customerId) : null;
    if (!customerId) return { bills: [], products: [] };
    const take = Math.min(Math.max(Number(b?.bills) || 20, 1), 50);
    const days = Math.min(Math.max(Number(b?.days) || 730, 1), 1095);
    const bills = await this.prisma.$queryRaw<any[]>`
      SELECT s.id::text AS id, s.doc_no, s.doc_kind, s.status::text AS status, s.paid_at, s.total, s.seller, s.delivery_method
      FROM sale s WHERE s.customer_id = ${customerId}::uuid AND s.status IN ('paid', 'voided') AND s.paid_at IS NOT NULL
      ORDER BY s.paid_at DESC LIMIT ${take}`;
    const ids = bills.map((x) => x.id);
    const [lines, products] = await Promise.all([
      ids.length
        ? this.prisma.$queryRaw<any[]>`
            SELECT l.sale_id::text AS sale_id, l.product_id::text AS product_id, l.product_code, l.name, l.unit_id::text AS unit_id, l.unit_name, l.factor_to_base, l.qty,
                   (l.unit_price - l.discount_per_unit) AS net, l.line_total, l.line_type::text AS line_type
            FROM sale_line l WHERE l.sale_id = ANY(${ids}::uuid[]) ORDER BY l.sale_id, l.idx`
        : Promise.resolve([] as any[]),
      this.prisma.$queryRaw<any[]>`
        WITH x AS (
          SELECT l.product_id, l.product_code, l.name, l.unit_id, l.unit_name, l.factor_to_base, l.qty, l.qty_base, (l.unit_price - l.discount_per_unit) AS net, s.paid_at, s.doc_no, s.id AS sale_id, l.idx
          FROM sale_line l JOIN sale s ON s.id = l.sale_id
          WHERE s.customer_id = ${customerId}::uuid AND s.status = 'paid' AND l.line_type = 'normal' AND s.paid_at >= now() - make_interval(days => ${days}::int)
        ), agg AS (SELECT product_id, count(DISTINCT sale_id) AS times, sum(qty_base) AS qty_base FROM x GROUP BY product_id),
        last AS (SELECT DISTINCT ON (product_id) * FROM x ORDER BY product_id, paid_at DESC, idx DESC)
        SELECT last.product_id::text AS product_id, last.product_code, last.name, last.unit_id::text AS unit_id, last.unit_name, last.factor_to_base, last.qty, last.net, last.paid_at, last.doc_no, agg.times, agg.qty_base
        FROM last JOIN agg USING (product_id) ORDER BY last.paid_at DESC LIMIT 300`,
    ]);
    return shapeHistory(bills, lines, products);
  }
}
