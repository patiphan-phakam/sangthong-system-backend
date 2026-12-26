// รายงานขายหน้าร้าน: ยอดตามวัน/เดือน/ชั่วโมง/พนักงาน/เครื่อง/กะ/ช่องทางชำระ/สินค้า — สิทธิ์ pos.report
// วันที่ = วันที่ชำระ ตามเวลาไทย · บิลที่ยกเลิกแล้วไม่รวมในยอด แต่แสดงจำนวน/ยอดแยก (นับตามวันที่ชำระเดิม)
// ใบรับคืนบางรายการ: totals.returns นับตามวันที่ออกใบคืน + totalAfterReturns / profitAfterReturns
import { Controller, Get, Query } from '@nestjs/common';
import { Prisma } from '../generated/prisma';
import { Can } from './common/auth';
import { need } from './common/http';
import { PrismaService } from './common/prisma.service';
import { r2 } from './rules';
import { isUuid, MasterClient } from './support';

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
  constructor(private prisma: PrismaService, private master: MasterClient) {}

  @Get('sales')
  @Can('pos.report')
  async sales(@Query() q: any) {
    const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
    const from = q.from ? ymd(q.from, 'from') : today;
    const to = q.to ? ymd(q.to, 'to') : today;
    need(from <= to, 'วันที่เริ่มต้องไม่หลังวันที่สิ้นสุด');
    need(Date.parse(to) - Date.parse(from) <= 400 * 864e5, 'ช่วงวันที่ยาวสุด 400 วัน');
    const res: any = await this.build(q, from, to);
    // เทียบช่วงก่อนหน้า (ยาวเท่ากัน ติดกันก่อน from) — ส่งแค่ยอดรวม
    if (q.compare === 'prev') {
      const days = Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1;
      const d = (ms: number) => new Date(ms).toISOString().slice(0, 10);
      const pTo = d(Date.parse(from) - 864e5);
      const pFrom = d(Date.parse(from) - days * 864e5);
      // มุมมองรายสินค้า/หมวด/ยี่ห้อ ใช้ยอดแบบเดียวกัน (ก่อนส่วนลดท้ายบิล) — อื่น ๆ ใช้ยอดรายบิล
      const lineBased = ['product', 'category', 'brand'].includes(String(q.groupBy));
      const prev: any = await this.build({ ...q, groupBy: lineBased ? q.groupBy : 'day' }, pFrom, pTo);
      res.previous = { from: pFrom, to: pTo, totals: prev.totals };
    }
    return res;
  }

  private async build(q: any, from: string, to: string) {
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
      rows = rows.map((r) => ({ key: r.key, label: r.label, bills: num(r.bills), total: r2(num(r.total)), voided: num(r.voided), voidedTotal: r2(num(r.voided_total)), fix: 0, totalAtSale: r2(num(r.total)) }));
      // แก้ประเภทการชำระของบิลชำระแล้วในช่วง (นับตามบิล ไม่ใช่วันที่แก้): ช่องทางเดิม − / ใหม่ + → total = ยอดหลังแก้, totalAtSale = ตอนชำระ, fix = ส่วนต่าง
      const fixes = await this.prisma.$queryRaw<any[]>`
        SELECT f."from_method", f."from_name", f."to_method", f."to_name", f."amount", f."sale_id"::text AS sale_id
        FROM "sale" s JOIN "sale_payment_fix" f ON f."sale_id" = s."id"
        WHERE ${where} AND s."status" = 'paid'`;
      const byKey = new Map<string, any>(rows.map((r) => [r.key, r]));
      const perSale = new Map<string, Map<string, number>>(); // ช่องทาง → บิล → ส่วนต่างสุทธิ
      const bump = (key: string, label: string, amt: number, saleId: string) => {
        let r = byKey.get(key);
        if (!r) { r = { key, label, bills: 0, total: 0, voided: 0, voidedTotal: 0, fix: 0, totalAtSale: 0 }; byKey.set(key, r); rows.push(r); }
        r.fix = r2(r.fix + amt);
        r.total = r2(r.total + amt);
        const m = perSale.get(key) || perSale.set(key, new Map()).get(key)!;
        m.set(saleId, r2((m.get(saleId) || 0) + amt));
      };
      for (const f of fixes) { bump(f.from_method, f.from_name, -num(f.amount), f.sale_id); bump(f.to_method, f.to_name, num(f.amount), f.sale_id); }
      // ช่องทางที่ไม่มีตอนชำระ: จำนวนบิล = บิลที่ย้ายยอดเข้ามาสุทธิ > 0
      for (const [k, m] of perSale) { const r = byKey.get(k); if (!r.totalAtSale) r.bills = [...m.values()].filter((v) => v > 0.005).length; }
      rows = rows.filter((r) => r.totalAtSale || r.total || r.voided);
      rows.sort((a, b) => b.total - a.total);
    } else if (groupBy === 'product' || groupBy === 'category' || groupBy === 'brand') {
      // ยอดรายสินค้า = ยอดหลังลดรายแถว (ก่อนส่วนลดท้ายบิล/แต้ม) — ต้นทุน = ทุนเฉลี่ย ณ ตอนขาย
      rows = await this.prisma.$queryRaw<any[]>`
        SELECT l."product_id"::text AS key, max(l."product_code") AS code, max(l."name") AS label,
          count(DISTINCT s."id") AS bills, sum(l."qty_base") AS qty_base,
          sum(l."line_total") AS total, sum(l."discount_per_unit" * l."qty") AS discount,
          sum(coalesce(l."avg_cost_per_base", 0) * l."qty_base") AS cost,
          coalesce(sum(coalesce(l."avg_cost_per_base", 0) * l."qty_base") FILTER (WHERE l."line_type" = 'free_gift'), 0) AS free_cost,
          bool_or(l."avg_cost_per_base" IS NULL) AS cost_missing,
          ${groupBy === 'product' ? Prisma.sql`NULL` : Prisma.sql`array_agg(DISTINCT s."id")`} AS sale_ids,
          sum(l."line_total" * 100 / (100 + l."vat_rate")) FILTER (WHERE s."vat_mode" = 'inclusive') AS inc_net,
          sum(l."line_total") FILTER (WHERE s."vat_mode" <> 'inclusive') AS exc_net
        FROM "sale" s JOIN "sale_line" l ON l."sale_id" = s."id"
        WHERE ${where} AND s."status" = 'paid'
        GROUP BY l."product_id" ORDER BY total DESC ${groupBy === 'product' ? Prisma.sql`LIMIT 1000` : Prisma.empty}`;
      rows = rows.map((r) => {
        const net = r2(num(r.inc_net) + num(r.exc_net));
        const cost = r2(num(r.cost));
        return { key: r.key, code: r.code, label: r.label, bills: num(r.bills), qtyBase: num(r.qty_base), total: r2(num(r.total)), discount: r2(num(r.discount)), net, cost, freeCost: r2(num(r.free_cost)), profit: r2(net - cost), costMissing: !!r.cost_missing, saleIds: r.sale_ids as string[] | null };
      });
      if (groupBy === 'product') rows.forEach((r) => delete r.saleIds);
      else rows = await this.byAttr(rows, groupBy as 'category' | 'brand', String(q.categoryType || 'THERAPEUTIC'));
    } else {
      const g = SALE_GROUPS[groupBy];
      need(g, 'groupBy ไม่รองรับ');
      rows = await this.prisma.$queryRaw<any[]>`
        WITH x AS (
          SELECT s.*,
            (SELECT coalesce(sum(l."discount_per_unit" * l."qty"), 0) FROM "sale_line" l WHERE l."sale_id" = s."id") AS line_disc,
            (SELECT coalesce(sum(coalesce(l."avg_cost_per_base", 0) * l."qty_base"), 0) FROM "sale_line" l WHERE l."sale_id" = s."id") AS cost,
            (SELECT bool_or(l."avg_cost_per_base" IS NULL) FROM "sale_line" l WHERE l."sale_id" = s."id") AS cost_missing,
            (SELECT coalesce(sum(coalesce(l."avg_cost_per_base", 0) * l."qty_base"), 0) FROM "sale_line" l WHERE l."sale_id" = s."id" AND l."line_type" = 'free_gift') AS free_cost
          FROM "sale" s WHERE ${where}
        )
        SELECT ${g.key} AS key, ${g.label} AS label,
          count(*) FILTER (WHERE s."status" = 'paid') AS bills,
          coalesce(sum(s."total") FILTER (WHERE s."status" = 'paid'), 0) AS total,
          coalesce(sum(s."vat_amount") FILTER (WHERE s."status" = 'paid'), 0) AS vat,
          coalesce(sum(s."line_disc" + s."bill_discount" + s."promo_discount") FILTER (WHERE s."status" = 'paid'), 0) AS discount,
          coalesce(sum(s."points_discount") FILTER (WHERE s."status" = 'paid'), 0) AS points_discount,
          coalesce(sum(s."rounding") FILTER (WHERE s."status" = 'paid'), 0) AS rounding,
          coalesce(sum(s."cost") FILTER (WHERE s."status" = 'paid'), 0) AS cost,
          coalesce(sum(s."free_cost") FILTER (WHERE s."status" = 'paid'), 0) AS free_cost,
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
        return { key: r.key, label: r.label ?? r.key, bills, total, vat, net: r2(total - vat), discount: r2(num(r.discount)), pointsDiscount: r2(num(r.points_discount)), rounding: r2(num(r.rounding)), cost, freeCost: r2(num(r.free_cost)), profit: r2(total - vat - cost), avgBill: bills ? r2(total / bills) : 0, costMissing: !!r.cost_missing, voided: num(r.voided), voidedTotal: r2(num(r.voided_total)) };
      });
    }
    const sum = (k: string) => r2(rows.reduce((s, r) => s + (Number(r[k]) || 0), 0));
    const totals: any = {};
    for (const k of ['bills', 'total', 'vat', 'net', 'discount', 'pointsDiscount', 'rounding', 'cost', 'freeCost', 'profit', 'voided', 'voidedTotal', 'qtyBase']) if (rows.some((r) => k in r)) totals[k] = sum(k);
    // จำนวนบิลรวมของรายช่องทาง/รายสินค้านับซ้ำได้ (1 บิลหลายช่องทาง/หลายสินค้า) → นับใหม่จากบิลจริง
    const lineBased = groupBy === 'product' || groupBy === 'category' || groupBy === 'brand';
    if (groupBy === 'method' || lineBased) {
      const c: any[] = await this.prisma.$queryRaw<any[]>`SELECT count(*) FILTER (WHERE s."status" = 'paid') AS bills, count(*) FILTER (WHERE s."status" = 'voided') AS voided FROM "sale" s WHERE ${where}`;
      totals.bills = num(c[0].bills);
      if (groupBy === 'method') totals.voided = num(c[0].voided);
    }
    if (totals.bills && totals.total !== undefined && !lineBased) totals.avgBill = r2(totals.total / totals.bills);
    totals.costMissing = rows.some((r) => r.costMissing);
    // รับคืนบางรายการ: นับตามวันที่ออกใบคืน (ไม่ใช่วันที่ขาย) — แยกยอด ไม่หักในแถว; ยอดสุทธิหลังคืนอยู่ที่ totals
    const rf: Prisma.Sql[] = [Prisma.sql`(r."created_at" AT TIME ZONE ${TZ})::date BETWEEN ${from}::date AND ${to}::date`];
    if (isUuid(q.terminalId)) rf.push(Prisma.sql`r."terminal_id" = ${q.terminalId}::uuid`);
    if (isUuid(q.shiftId)) rf.push(Prisma.sql`r."shift_id" = ${q.shiftId}::uuid`);
    if (q.seller) rf.push(Prisma.sql`s."seller" = ${String(q.seller)}`);
    const rr: any[] = await this.prisma.$queryRaw<any[]>`
      SELECT count(*) AS n, coalesce(sum(r."total"), 0) AS total, coalesce(sum(r."vat_amount"), 0) AS vat,
        coalesce(sum((SELECT sum(coalesce(sl."avg_cost_per_base", 0) * rl."qty_base") FROM "sale_return_line" rl JOIN "sale_line" sl ON sl."id" = rl."sale_line_id" WHERE rl."return_id" = r."id")), 0) AS cost
      FROM "sale_return" r JOIN "sale" s ON s."id" = r."sale_id" WHERE ${Prisma.join(rf, ' AND ')} AND NOT EXISTS (SELECT 1 FROM "sale_return_void" v WHERE v."return_id" = r."id")`;
    const ret = { count: num(rr[0].n), total: r2(num(rr[0].total)), vat: r2(num(rr[0].vat)), cost: r2(num(rr[0].cost)) };
    totals.returns = ret;
    if (totals.total !== undefined) totals.totalAfterReturns = r2(totals.total - ret.total);
    if (totals.profit !== undefined && !lineBased) totals.profitAfterReturns = r2(totals.profit - (ret.total - ret.vat - ret.cost));
    return { from, to, groupBy, rows, totals };
  }

  // รวมยอดรายสินค้าเป็นรายยี่ห้อ / รายหมวด (หมวดหลักของประเภทที่เลือก; ไม่มีหลักใช้หมวดแรก) — ข้อมูลจาก master-data ณ ตอนดูรายงาน
  private async byAttr(rows: any[], by: 'category' | 'brand', categoryType: string) {
    const info = new Map<string, any>();
    const ids = rows.map((r) => r.key);
    for (let i = 0; i < ids.length; i += 5000) for (const p of await this.master.products(ids.slice(i, i + 5000))) info.set(p.id, p);
    const groups = new Map<string, any>();
    for (const r of rows) {
      const p = info.get(r.key);
      let key = '-';
      let label = by === 'brand' ? 'ไม่ระบุยี่ห้อ' : 'ไม่มีหมวด';
      if (by === 'brand' && p?.brand) [key, label] = [p.brand, p.brandName || p.brand];
      if (by === 'category') {
        const cs = (p?.categories || []).filter((c: any) => c.type === categoryType);
        const c = cs.find((x: any) => x.primary) || cs[0];
        if (c) [key, label] = [c.id, c.name || c.id];
      }
      const g = groups.get(key) || { key, label, products: 0, bills: 0, sales: new Set<string>(), qtyBase: 0, total: 0, discount: 0, net: 0, cost: 0, freeCost: 0, profit: 0, costMissing: false };
      g.products += 1;
      for (const id of r.saleIds || []) g.sales.add(id);
      g.bills = g.sales.size;
      for (const k of ['qtyBase', 'total', 'discount', 'net', 'cost', 'freeCost', 'profit']) g[k] = r2(g[k] + r[k]);
      g.costMissing = g.costMissing || r.costMissing;
      groups.set(key, g);
    }
    return [...groups.values()].map(({ sales, ...g }) => g).sort((a, b) => b.total - a.total);
  }
}
