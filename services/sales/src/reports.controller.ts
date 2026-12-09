// รายงานขายหน้าร้าน: ยอดตามวัน/เดือน/ชั่วโมง/พนักงาน/เครื่อง/กะ/ช่องทางชำระ/สินค้า — สิทธิ์ pos.report
// วันที่ = วันที่ชำระ ตามเวลาไทย · บิลที่ยกเลิกแล้วไม่รวมในยอด แต่แสดงจำนวน/ยอดแยก (นับตามวันที่ชำระเดิม)
import { Controller, Get, Query } from '@nestjs/common';
import { Prisma } from '../generated/prisma';
import { Can } from './common/auth';
import { need } from './common/http';
import { PrismaService } from './common/prisma.service';
import { r2 } from './rules';
import { isUuid } from './support';

const TZ = 'Asia/Bangkok';
const LOCAL = Prisma.raw(`(s."paid_at" AT TIME ZONE '${TZ}')`);
// กลุ่มระดับบิล: key + label (label ว่าง = ใช้ key)
const SALE_GROUPS: Record<string, { key: Prisma.Sql; label: Prisma.Sql; order: string }> = {
  day: { key: Prisma.sql`to_char(${LOCAL}, 'YYYY-MM-DD')`, label: Prisma.sql`NULL`, order: 'key' },
  month: { key: Prisma.sql`to_char(${LOCAL}, 'YYYY-MM')`, label: Prisma.sql`NULL`, order: 'key' },
  hour: { key: Prisma.sql`lpad(extract(hour from ${LOCAL})::int::text, 2, '0')`, label: Prisma.sql`NULL`, order: 'key' },
  weekday: { key: Prisma.sql`extract(isodow from ${LOCAL})::int::text`, label: Prisma.sql`NULL`, order: 'key' },
  seller: { key: Prisma.sql`s."seller"`, label: Prisma.sql`NULL`, order: 'total desc' },
  terminal: { key: Prisma.sql`s."terminal_id"::text`, label: Prisma.sql`max(t."code" || ' ' || t."name")`, order: 'label' },
  shift: { key: Prisma.sql`coalesce(s."shift_id"::text, '-')`, label: Prisma.sql`max(t."code" || ' · ' || coalesce(sh."opened_by", '-') || ' · ' || coalesce(to_char(sh."opened_at" AT TIME ZONE '${Prisma.raw(TZ)}', 'DD/MM HH24:MI'), ''))`, order: 'min_paid desc' },
  customer: { key: Prisma.sql`coalesce(s."customer_id"::text, '-')`, label: Prisma.sql`max(coalesce(s."customer_code" || ' ' || s."customer_name", 'ลูกค้าทั่วไป'))`, order: 'total desc' },
};

const num = (v: any) => (v === null || v === undefined ? 0 : Number(v));
const ymd = (v: unknown, field: string) => {
  need(typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v), `${field} ต้องเป็น YYYY-MM-DD`);
  return v as string;
};

@Controller('reports')
export class ReportsController {
  constructor(private prisma: PrismaService) {}

  @Get('sales')
  @Can('pos.report')
  async sales(@Query() q: any) {
    const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
    const from = q.from ? ymd(q.from, 'from') : today;
    const to = q.to ? ymd(q.to, 'to') : today;
    need(from <= to, 'วันที่เริ่มต้องไม่หลังวันที่สิ้นสุด');
    need(Date.parse(to) - Date.parse(from) <= 400 * 864e5, 'ช่วงวันที่ยาวสุด 400 วัน');
    const groupBy = String(q.groupBy || 'day');
    const filters: Prisma.Sql[] = [
      Prisma.sql`s."status" IN ('paid', 'voided')`,
      Prisma.sql`s."paid_at" IS NOT NULL`,
      Prisma.sql`${LOCAL}::date BETWEEN ${from}::date AND ${to}::date`,
    ];
    if (isUuid(q.terminalId)) filters.push(Prisma.sql`s."terminal_id" = ${q.terminalId}::uuid`);
    if (isUuid(q.shiftId)) filters.push(Prisma.sql`s."shift_id" = ${q.shiftId}::uuid`);
    if (q.seller) filters.push(Prisma.sql`s."seller" = ${String(q.seller)}`);
    const where = Prisma.join(filters, ' AND ');

    let rows: any[];
    if (groupBy === 'method') {
      rows = await this.prisma.$queryRaw<any[]>`
        SELECT p."method_code" AS key, max(p."method_name") AS label,
          count(DISTINCT s."id") FILTER (WHERE s."status" = 'paid') AS bills,
          coalesce(sum(p."amount") FILTER (WHERE s."status" = 'paid'), 0) AS total,
          count(DISTINCT s."id") FILTER (WHERE s."status" = 'voided') AS voided,
          coalesce(sum(p."amount") FILTER (WHERE s."status" = 'voided'), 0) AS voided_total
        FROM "sale" s JOIN "sale_payment" p ON p."sale_id" = s."id"
        WHERE ${where} GROUP BY p."method_code" ORDER BY total DESC`;
      rows = rows.map((r) => ({ key: r.key, label: r.label, bills: num(r.bills), total: r2(num(r.total)), voided: num(r.voided), voidedTotal: r2(num(r.voided_total)) }));
    } else if (groupBy === 'product') {
      // ยอดรายสินค้า = ยอดหลังลดรายแถว (ก่อนส่วนลดท้ายบิล/แต้ม) — ต้นทุน = ทุนเฉลี่ย ณ ตอนขาย
      rows = await this.prisma.$queryRaw<any[]>`
        SELECT l."product_id"::text AS key, max(l."product_code") AS code, max(l."name") AS label,
          count(DISTINCT s."id") AS bills, sum(l."qty_base") AS qty_base,
          sum(l."line_total") AS total, sum(l."discount_per_unit" * l."qty") AS discount,
          sum(coalesce(l."avg_cost_per_base", 0) * l."qty_base") AS cost,
          bool_or(l."avg_cost_per_base" IS NULL) AS cost_missing,
          sum(l."line_total" * 100 / (100 + l."vat_rate")) FILTER (WHERE s."vat_mode" = 'inclusive') AS inc_net,
          sum(l."line_total") FILTER (WHERE s."vat_mode" <> 'inclusive') AS exc_net
        FROM "sale" s JOIN "sale_line" l ON l."sale_id" = s."id"
        WHERE ${where} AND s."status" = 'paid'
        GROUP BY l."product_id" ORDER BY total DESC LIMIT 1000`;
      rows = rows.map((r) => {
        const net = r2(num(r.inc_net) + num(r.exc_net));
        const cost = r2(num(r.cost));
        return { key: r.key, code: r.code, label: r.label, bills: num(r.bills), qtyBase: num(r.qty_base), total: r2(num(r.total)), discount: r2(num(r.discount)), net, cost, profit: r2(net - cost), costMissing: !!r.cost_missing };
      });
    } else {
      const g = SALE_GROUPS[groupBy];
      need(g, 'groupBy ไม่รองรับ');
      rows = await this.prisma.$queryRaw<any[]>`
        WITH x AS (
          SELECT s.*,
            (SELECT coalesce(sum(l."discount_per_unit" * l."qty"), 0) FROM "sale_line" l WHERE l."sale_id" = s."id") AS line_disc,
            (SELECT coalesce(sum(coalesce(l."avg_cost_per_base", 0) * l."qty_base"), 0) FROM "sale_line" l WHERE l."sale_id" = s."id") AS cost,
            (SELECT bool_or(l."avg_cost_per_base" IS NULL) FROM "sale_line" l WHERE l."sale_id" = s."id") AS cost_missing
          FROM "sale" s WHERE ${where}
        )
        SELECT ${g.key} AS key, ${g.label} AS label,
          count(*) FILTER (WHERE s."status" = 'paid') AS bills,
          coalesce(sum(s."total") FILTER (WHERE s."status" = 'paid'), 0) AS total,
          coalesce(sum(s."vat_amount") FILTER (WHERE s."status" = 'paid'), 0) AS vat,
          coalesce(sum(s."line_disc" + s."bill_discount") FILTER (WHERE s."status" = 'paid'), 0) AS discount,
          coalesce(sum(s."points_discount") FILTER (WHERE s."status" = 'paid'), 0) AS points_discount,
          coalesce(sum(s."cost") FILTER (WHERE s."status" = 'paid'), 0) AS cost,
          coalesce(bool_or(s."cost_missing") FILTER (WHERE s."status" = 'paid'), false) AS cost_missing,
          count(*) FILTER (WHERE s."status" = 'voided') AS voided,
          coalesce(sum(s."total") FILTER (WHERE s."status" = 'voided'), 0) AS voided_total,
          min(s."paid_at") AS min_paid
        FROM x s LEFT JOIN "terminal" t ON t."id" = s."terminal_id" LEFT JOIN "shift" sh ON sh."id" = s."shift_id"
        GROUP BY 1 ORDER BY ${Prisma.raw(g.order)}`;
      rows = rows.map((r) => {
        const total = r2(num(r.total));
        const vat = r2(num(r.vat));
        const cost = r2(num(r.cost));
        const bills = num(r.bills);
        return { key: r.key, label: r.label ?? r.key, bills, total, vat, net: r2(total - vat), discount: r2(num(r.discount)), pointsDiscount: r2(num(r.points_discount)), cost, profit: r2(total - vat - cost), avgBill: bills ? r2(total / bills) : 0, costMissing: !!r.cost_missing, voided: num(r.voided), voidedTotal: r2(num(r.voided_total)) };
      });
    }
    const sum = (k: string) => r2(rows.reduce((s, r) => s + (Number(r[k]) || 0), 0));
    const totals: any = {};
    for (const k of ['bills', 'total', 'vat', 'net', 'discount', 'pointsDiscount', 'cost', 'profit', 'voided', 'voidedTotal', 'qtyBase']) if (rows.some((r) => k in r)) totals[k] = sum(k);
    // จำนวนบิลรวมของรายช่องทาง/รายสินค้านับซ้ำได้ (1 บิลหลายช่องทาง/หลายสินค้า) → นับใหม่จากบิลจริง
    if (groupBy === 'method' || groupBy === 'product') {
      const c: any[] = await this.prisma.$queryRaw<any[]>`SELECT count(*) FILTER (WHERE s."status" = 'paid') AS bills, count(*) FILTER (WHERE s."status" = 'voided') AS voided FROM "sale" s WHERE ${where}`;
      totals.bills = num(c[0].bills);
      if (groupBy === 'method') totals.voided = num(c[0].voided);
    }
    if (totals.bills && totals.total !== undefined && groupBy !== 'product') totals.avgBill = r2(totals.total / totals.bills);
    totals.costMissing = rows.some((r) => r.costMissing);
    return { from, to, groupBy, rows, totals };
  }
}
