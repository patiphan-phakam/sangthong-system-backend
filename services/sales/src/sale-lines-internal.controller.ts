// รายการขายหน้าร้าน (POS) ให้ master-data ทำ Card Data — บิลชำระแล้วเท่านั้น (ยกเลิกไม่นับ), ยอด = line_total (ยังไม่หักใบรับคืน)
// วันที่ = paid_at เวลาไทย; ลูกค้าอ้าง master customer id; สินค้าอ้าง master product id + stock_pro_id (pro_id ของ core)
import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { InternalKeyGuard, Public } from './common/auth';
import { need } from './common/http';
import { PrismaService } from './common/prisma.service';
import { isUuid } from './support';

const uuids = (v: any, max = 2000): string[] => (Array.isArray(v) ? v.map(String).filter(isUuid).slice(0, max) : []);
const strs = (v: any, max = 3000): string[] => (Array.isArray(v) ? v.map((x) => String(x).slice(0, 100)).filter(Boolean).slice(0, max) : []);
const day = (v: any) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const num = (v: any) => (v === null || v === undefined ? null : Number(v));

const DIMS: Record<string, { sel: string; grp: string }> = {
  customer: { sel: `s.customer_id::text AS "customerId", max(s.customer_name) AS "customerName"`, grp: 's.customer_id' },
  product: { sel: `l.product_id::text AS "productId", max(l.stock_pro_id) AS "proId", max(l.name) AS "productName"`, grp: 'l.product_id' },
  seller: { sel: `s.seller`, grp: 's.seller' },
  terminal: { sel: `t.code AS terminal`, grp: 't.code' },
  month: { sel: `to_char(s.paid_at AT TIME ZONE 'Asia/Bangkok', 'YYYY-MM') AS month`, grp: `to_char(s.paid_at AT TIME ZONE 'Asia/Bangkok', 'YYYY-MM')` },
  day: { sel: `to_char(s.paid_at AT TIME ZONE 'Asia/Bangkok', 'YYYY-MM-DD') AS day`, grp: `to_char(s.paid_at AT TIME ZONE 'Asia/Bangkok', 'YYYY-MM-DD')` },
};

@Controller()
export class SaleLinesInternalController {
  constructor(private prisma: PrismaService) {}

  private filter(b: any) {
    const where: string[] = [`s.status = 'paid'`];
    const args: any[] = [];
    const add = (sql: string, v: any) => { args.push(v); where.push(sql.replace('$?', `$${args.length}`)); };
    const from = day(b?.from), to = day(b?.to);
    if (from) add(`s.paid_at >= ($?::date - interval '7 hours')`, from);
    if (to) add(`s.paid_at < ($?::date + interval '1 day' - interval '7 hours')`, to);
    const customers = uuids(b?.customerIds), products = uuids(b?.productIds), sellers = strs(b?.sellers), proIds = strs(b?.proIds);
    if (customers.length) add(`s.customer_id = ANY($?::uuid[])`, customers);
    if (products.length) add(`l.product_id = ANY($?::uuid[])`, products);
    if (proIds.length) add(`l.stock_pro_id = ANY($?::text[])`, proIds);
    if (sellers.length) add(`s.seller = ANY($?::text[])`, sellers);
    return { where: where.join(' AND '), args };
  }

  // { from, to, customerIds?, productIds?, proIds?, sellers?, limit?, offset? } → { total, amount, rows }
  @Public()
  @UseGuards(InternalKeyGuard)
  @Post('internal/sale-lines')
  async lines(@Body() b: any) {
    const { where, args } = this.filter(b);
    const limit = Math.min(Math.max(Number(b?.limit) || 100, 1), 1000);
    const offset = Math.max(0, Number(b?.offset) || 0);
    const base = `FROM sale_line l JOIN sale s ON s.id = l.sale_id JOIN terminal t ON t.id = s.terminal_id WHERE ${where}`;
    const [c]: any[] = await this.prisma.$queryRawUnsafe(`SELECT count(*)::int AS n, COALESCE(sum(l.line_total), 0)::float8 AS amount ${base}`, ...args);
    const rows: any[] = await this.prisma.$queryRawUnsafe(
      `SELECT l.id::text AS "lineId", s.id::text AS "saleId", s.doc_no AS "docNo", s.paid_at AS "at", s.seller, t.code AS terminal,
              s.customer_id::text AS "customerId", s.customer_code AS "customerCode", s.customer_name AS "customerName",
              l.product_id::text AS "productId", l.stock_pro_id AS "proId", l.product_code AS "productCode", l.name AS "productName",
              l.unit_name AS "unitName", l.qty, l.qty_base AS "qtyBase", l.unit_price AS "unitPrice", l.discount_per_unit AS "discountPerUnit",
              l.line_total AS amount, l.price_level AS "priceLevel", l.price_source AS "priceSource", l.line_type AS "lineType"
         ${base} ORDER BY s.paid_at DESC, l.idx LIMIT ${limit} OFFSET ${offset}`,
      ...args,
    );
    return {
      total: c.n,
      amount: Math.round(c.amount * 100) / 100,
      rows: rows.map((r) => ({ ...r, qty: num(r.qty), qtyBase: num(r.qtyBase), unitPrice: num(r.unitPrice), discountPerUnit: num(r.discountPerUnit), amount: num(r.amount) })),
    };
  }

  // { by: ['customer'|'product'|'seller'|'terminal'|'month'|'day'] (1–2), ...ตัวกรอง, limit? } → rows {มิติ, bills, qtyBase, amount, lastAt}
  @Public()
  @UseGuards(InternalKeyGuard)
  @Post('internal/sale-lines/group')
  async group(@Body() b: any) {
    const by: string[] = Array.isArray(b?.by) ? b.by : [];
    need(by.length >= 1 && by.length <= 2 && by.every((d) => DIMS[d]) && new Set(by).size === by.length, 'by = 1–2 มิติจาก ' + Object.keys(DIMS).join(', '));
    const { where, args } = this.filter(b);
    const limit = Math.min(Math.max(Number(b?.limit) || 1000, 1), 20000);
    const rows: any[] = await this.prisma.$queryRawUnsafe(
      `SELECT ${by.map((d) => DIMS[d].sel).join(', ')}, count(DISTINCT s.id)::int AS bills, sum(l.qty_base)::float8 AS "qtyBase",
              sum(l.line_total)::float8 AS amount, max(s.paid_at) AS "lastAt"
         FROM sale_line l JOIN sale s ON s.id = l.sale_id JOIN terminal t ON t.id = s.terminal_id
        WHERE ${where} GROUP BY ${by.map((d) => DIMS[d].grp).join(', ')} ORDER BY amount DESC NULLS LAST LIMIT ${limit + 1}`,
      ...args,
    );
    return { by, truncated: rows.length > limit, rows: rows.slice(0, limit).map((r) => ({ ...r, amount: Math.round((r.amount || 0) * 100) / 100 })) };
  }
}
