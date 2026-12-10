// ข้อมูลของแถมที่แจกไปจริง ให้ purchasing ทำรายงานของแถม / ใบเบิกของแถมคืน (CL) / วิเคราะห์โปร (spec sales-promo ข้อ 5, 7)
// นับเฉพาะบิลที่ชำระแล้ว (บิลยกเลิกไม่นับ) — คืนของแถมแล้ว (ใบรับคืนที่ไม่ถูกยกเลิก) หักออกเป็น returnedBase
import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { InternalKeyGuard, Public } from './common/auth';
import { PrismaService } from './common/prisma.service';
import { isUuid } from './support';

const n = (v: any) => (v === null || v === undefined ? null : Number(v));
const uuids = (v: any, max = 5000): string[] => (Array.isArray(v) ? v.map(String).filter(isUuid).slice(0, max) : []);
const day = (v: any) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

@Controller()
export class PromoInternalController {
  constructor(private prisma: PrismaService) {}

  // บรรทัดของแถม: กรองวันที่ชำระ (เวลาไทย) / โปร / บรรทัด / นอกโปร
  @Public()
  @UseGuards(InternalKeyGuard)
  @Post('internal/free-gifts')
  async freeGifts(@Body() b: any) {
    const where: string[] = [`l.line_type = 'free_gift'`, `s.status = 'paid'`];
    const args: any[] = [];
    const add = (sql: string, v: any) => { args.push(v); where.push(sql.replace('$?', `$${args.length}`)); };
    const from = day(b?.from), to = day(b?.to);
    if (from) add(`s.paid_at >= ($?::date - interval '7 hours')`, from);
    if (to) add(`s.paid_at < ($?::date + interval '1 day' - interval '7 hours')`, to);
    const promos = uuids(b?.promotionIds), lines = uuids(b?.saleLineIds);
    if (promos.length) add(`l.promotion_id = ANY($?::uuid[])`, promos);
    if (lines.length) add(`l.id = ANY($?::uuid[])`, lines);
    if (b?.outOfPromo === true) where.push('l.promotion_id IS NULL');
    if (b?.outOfPromo === false) where.push('l.promotion_id IS NOT NULL');
    const limit = Math.min(Math.max(Number(b?.limit) || 5000, 1), 20000);
    const rows: any[] = await this.prisma.$queryRawUnsafe(
      `SELECT l.id::text AS "saleLineId", s.id::text AS "saleId", s.doc_no AS "docNo", s.paid_at AS "paidAt", br.code AS "branchCode",
              s.customer_id::text AS "customerId", s.customer_code AS "customerCode", s.customer_name AS "customerName",
              l.promotion_id::text AS "promotionId", sp.promo_no AS "promoNo", sp.name AS "promoName", sp.sets,
              l.stock_pro_id AS "proId", l.product_code AS "productCode", l.name, l.unit_name AS "unitName", l.qty, l.qty_base AS "qtyBase",
              l.avg_cost_per_base AS "costPerBase", l.list_price AS "listPrice", l.free_reason AS "freeReason", s.seller,
              COALESCE((SELECT SUM(rl.qty_base) FROM sale_return_line rl JOIN sale_return r ON r.id = rl.return_id
                         WHERE rl.sale_line_id = l.id AND NOT EXISTS (SELECT 1 FROM sale_return_void v WHERE v.return_id = r.id)), 0) AS "returnedBase"
         FROM sale_line l JOIN sale s ON s.id = l.sale_id JOIN branch br ON br.id = s.branch_id
         LEFT JOIN sale_promotion sp ON sp.sale_id = s.id AND sp.promotion_id = l.promotion_id
        WHERE ${where.join(' AND ')}
        ORDER BY s.paid_at, l.idx LIMIT ${limit}`,
      ...args,
    );
    return {
      rows: rows.map((r) => ({ ...r, sets: n(r.sets), qty: n(r.qty), qtyBase: n(r.qtyBase), costPerBase: n(r.costPerBase), listPrice: n(r.listPrice), returnedBase: n(r.returnedBase) })),
      truncated: rows.length === limit,
    };
  }

  // สรุปต่อโปร: ชุดที่ให้ บิล ส่วนลด ของแถม (หน่วยเล็กสุด/ทุน, หักที่คืนแล้ว) ยอดขายในบิลที่ได้โปร (สินค้าในโปร) หักมูลค่าของแถมตอนรับคืน
  @Public()
  @UseGuards(InternalKeyGuard)
  @Post('internal/promo-usage')
  async usage(@Body() b: any) {
    const ids = uuids(b?.promotionIds, 500);
    if (!ids.length) return { promos: {} };
    const head: any[] = await this.prisma.$queryRawUnsafe(
      `SELECT sp.promotion_id::text AS id, COUNT(DISTINCT sp.sale_id)::int AS bills, SUM(sp.sets)::int AS sets, SUM(sp.discount) AS discount,
              MIN(s.paid_at) AS "firstAt", MAX(s.paid_at) AS "lastAt"
         FROM sale_promotion sp JOIN sale s ON s.id = sp.sale_id
        WHERE s.status = 'paid' AND sp.promotion_id = ANY($1::uuid[]) GROUP BY sp.promotion_id`,
      ids,
    );
    const free: any[] = await this.prisma.$queryRawUnsafe(
      `SELECT l.promotion_id::text AS id, l.stock_pro_id AS "proId", SUM(l.qty_base) AS "qtyBase",
              SUM(l.qty_base * COALESCE(l.avg_cost_per_base, 0)) AS cost,
              SUM(COALESCE((SELECT SUM(rl.qty_base) FROM sale_return_line rl JOIN sale_return r ON r.id = rl.return_id
                             WHERE rl.sale_line_id = l.id AND NOT EXISTS (SELECT 1 FROM sale_return_void v WHERE v.return_id = r.id)), 0)) AS "returnedBase",
              SUM(COALESCE((SELECT SUM(rl.qty_base) FROM sale_return_line rl JOIN sale_return r ON r.id = rl.return_id
                             WHERE rl.sale_line_id = l.id AND NOT EXISTS (SELECT 1 FROM sale_return_void v WHERE v.return_id = r.id)), 0) * COALESCE(l.avg_cost_per_base, 0)) AS "returnedCost"
         FROM sale_line l JOIN sale s ON s.id = l.sale_id
        WHERE s.status = 'paid' AND l.line_type = 'free_gift' AND l.promotion_id = ANY($1::uuid[]) GROUP BY l.promotion_id, l.stock_pro_id`,
      ids,
    );
    // ยอดขายสินค้าในโปร ในบิลที่ได้โปร (ตาม rule.products ของบิลนั้น) — หลังลดรายแถว ก่อนส่วนลดท้ายบิล, หักที่ลูกค้าคืน
    const sales: any[] = await this.prisma.$queryRawUnsafe(
      `SELECT sp.promotion_id::text AS id, SUM(l.line_total - COALESCE(rt.amt, 0)) AS amount, SUM((l.qty_base - COALESCE(rt.qb, 0)) * COALESCE(l.avg_cost_per_base, 0)) AS cost
         FROM sale_promotion sp JOIN sale s ON s.id = sp.sale_id JOIN sale_line l ON l.sale_id = s.id
         LEFT JOIN LATERAL (SELECT SUM(rl.line_total) AS amt, SUM(rl.qty_base) AS qb FROM sale_return_line rl JOIN sale_return r ON r.id = rl.return_id
                             WHERE rl.sale_line_id = l.id AND NOT EXISTS (SELECT 1 FROM sale_return_void v WHERE v.return_id = r.id)) rt ON true
        WHERE s.status = 'paid' AND sp.promotion_id = ANY($1::uuid[]) AND l.line_type = 'normal'
          AND (sp.rule IS NULL OR (sp.rule->'products') ? l.stock_pro_id)
        GROUP BY sp.promotion_id`,
      ids,
    );
    const deduct: any[] = await this.prisma.$queryRawUnsafe(
      `SELECT d->>'promotionId' AS id, SUM((d->>'value')::numeric) AS value
         FROM sale_return r CROSS JOIN LATERAL jsonb_array_elements(r.free_deduct_detail) d
        WHERE NOT EXISTS (SELECT 1 FROM sale_return_void v WHERE v.return_id = r.id) AND d->>'promotionId' = ANY($1::text[])
        GROUP BY d->>'promotionId'`,
      ids,
    );
    const out: Record<string, any> = {};
    for (const id of ids) {
      const h = head.find((x) => x.id === id);
      const f = free.filter((x) => x.id === id);
      const s = sales.find((x) => x.id === id);
      out[id] = {
        bills: h?.bills || 0, sets: h?.sets || 0, discount: n(h?.discount) || 0, firstAt: h?.firstAt || null, lastAt: h?.lastAt || null,
        free: f.map((x) => ({ proId: x.proId, qtyBase: n(x.qtyBase), returnedBase: n(x.returnedBase), cost: n(x.cost), returnedCost: n(x.returnedCost) })),
        freeCost: Math.round(f.reduce((t, x) => t + Number(x.cost) - Number(x.returnedCost), 0) * 100) / 100,
        salesAmount: n(s?.amount) || 0, salesCost: n(s?.cost) || 0,
        deducted: n(deduct.find((x) => x.id === id)?.value) || 0,
      };
    }
    return { promos: out };
  }
}
