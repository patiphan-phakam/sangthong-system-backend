import { BadRequestException, Body, Controller, Get, HttpCode, Injectable, Post, Query, UseGuards } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuthGuard } from 'src/auth/auth.guard';
import { PrismaService } from 'src/prisma/prisma.service';

// รายการขายจากบิล (อ่านอย่างเดียว) — ให้ master-data ทำ Card Data (การ์ดลูกค้า/สินค้า/พนักงาน + ตารางไขว้)
// บิลทุกใบในตาราง bill มาจาก ecommerce (ผู้สร้าง `vender`) → ช่องทาง ECOM; ยังไม่มีผู้ขาย/ช่องทางย่อยในบิล
// ไม่รวมบิลยกเลิก และวันที่อนาคต; ลูกค้าอ้างด้วย cus_id_membersoft (= master.customer.legacy_code)

const DIMS = { customer: 'customer', product: 'product', month: 'month', day: 'day' } as const;
type Dim = keyof typeof DIMS;

interface Filter { cusMs?: string[]; proIds?: string[]; from: string; to: string }

function parseFilter(q: any): Filter {
  const d = (v: any, field: string) => {
    if (v === undefined || v === '') return undefined;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v))) throw new BadRequestException(`${field} ต้องเป็น YYYY-MM-DD`);
    return String(v);
  };
  const list = (v: any) => (v === undefined || v === '' ? undefined : (Array.isArray(v) ? v.map(String) : String(v).split(',')).map((s) => s.trim()).filter(Boolean).slice(0, 3000));
  const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
  const to = d(q.to, 'to') || today;
  const from = d(q.from, 'from') || new Date(Date.parse(to) - 89 * 864e5).toISOString().slice(0, 10);
  if (Date.parse(to) - Date.parse(from) > 3 * 366 * 864e5) throw new BadRequestException('ช่วงวันที่ไม่เกิน 3 ปี');
  return { cusMs: list(q.cusMs), proIds: list(q.proId), from, to };
}

// วันที่บิลเวลาไทย; to รวมทั้งวัน
function where(f: Filter) {
  const parts = [
    Prisma.sql`COALESCE(b.bill_date, b.create_at) >= (${f.from}::date)::timestamp AT TIME ZONE 'Asia/Bangkok'`,
    Prisma.sql`COALESCE(b.bill_date, b.create_at) < ((${f.to}::date + 1)::timestamp AT TIME ZONE 'Asia/Bangkok')`,
    Prisma.sql`COALESCE(b.bill_date, b.create_at) <= now()`,
    Prisma.sql`COALESCE(b.bill_status, '') NOT ILIKE '%cancel%'`,
    Prisma.sql`COALESCE(b.bill_status, '') NOT LIKE '%ยกเลิก%'`,
  ];
  if (f.cusMs?.length) parts.push(Prisma.sql`b.cus_id_membersoft IN (${Prisma.join(f.cusMs)})`);
  if (f.proIds?.length) parts.push(Prisma.sql`d.pro_id IN (${Prisma.join(f.proIds)})`);
  return Prisma.join(parts, ' AND ');
}

const AMOUNT = Prisma.sql`(COALESCE(NULLIF(regexp_replace(d.pro_price_total, '[^0-9.\\-]', '', 'g'), '')::numeric, 0) - COALESCE(d.discount, 0))`;
// หน่วยของบรรทัดบิล → ตัวคูณ: join แบบ hash (product_unit ไม่มี index ที่ pro_id — LATERAL ต่อบรรทัดช้ามาก ~60 วิ/90 วัน)
const UNIT = Prisma.sql`LEFT JOIN (SELECT DISTINCT ON (pro_id, unit_name) pro_id, unit_name, unit_num FROM product_unit ORDER BY pro_id, unit_name, id) u ON u.pro_id = d.pro_id AND u.unit_name = d.pro_unit`;
const BKK = Prisma.sql`(COALESCE(b.bill_date, b.create_at) AT TIME ZONE 'Asia/Bangkok')`;

@Injectable()
export class SalesLinesService {
  constructor(private prisma: PrismaService) {}

  async lines(q: any) {
    const f = parseFilter(q);
    const limit = Math.min(Math.max(1, Number(q.limit) || 100), 1000);
    const offset = Math.max(0, Number(q.offset) || 0);
    const [count]: any[] = await this.prisma.$queryRaw`SELECT count(*)::int AS n, COALESCE(sum(${AMOUNT}), 0)::float8 AS amount FROM bill b JOIN bill_detail d ON d.bill_id = b.bill_id WHERE ${where(f)}`;
    const rows: any[] = await this.prisma.$queryRaw`
      SELECT b.bill_id AS "billId", COALESCE(b.bill_date, b.create_at) AS "at", b.cus_id_membersoft AS "cusMs", b.cus_id AS "cusId",
             COALESCE(b.cus_name, b.store_name) AS "customerName", b.bill_status AS "billStatus", b.delivery_status AS "deliveryStatus", b.payment_type AS "paymentType",
             d.pro_id AS "proId", d.pro_name AS "productName", d.pro_unit AS "unitName", d.pro_num::float8 AS qty,
             (d.pro_num * COALESCE(u.unit_num, 1))::float8 AS "qtyBase", ${AMOUNT}::float8 AS amount, COALESCE(d.discount, 0)::float8 AS discount
      FROM bill b JOIN bill_detail d ON d.bill_id = b.bill_id ${UNIT}
      WHERE ${where(f)}
      ORDER BY 2 DESC, d.id
      LIMIT ${limit} OFFSET ${offset}`;
    return { from: f.from, to: f.to, total: count.n, amount: Math.round(count.amount * 100) / 100, rows: rows.map((r) => ({ ...r, amount: Math.round(r.amount * 100) / 100 })) };
  }

  // จัดกลุ่ม 1–2 มิติ: customer | product | month | day — คืน bills (ใบไม่ซ้ำ) qtyBase amount lastAt
  async group(q: any) {
    const f = parseFilter(q);
    const by = String(q.by || '').split(',').filter(Boolean) as Dim[];
    if (!by.length || by.length > 2 || by.some((x) => !DIMS[x]) || new Set(by).size !== by.length) throw new BadRequestException('by = 1–2 มิติจาก customer, product, month, day');
    const limit = Math.min(Math.max(1, Number(q.limit) || 1000), 20000);
    const sel: Prisma.Sql[] = [];
    const grp: Prisma.Sql[] = [];
    for (const d of by) {
      if (d === 'customer') { sel.push(Prisma.sql`b.cus_id_membersoft AS "cusMs", max(COALESCE(b.cus_name, b.store_name)) AS "customerName"`); grp.push(Prisma.sql`b.cus_id_membersoft`); }
      if (d === 'product') { sel.push(Prisma.sql`d.pro_id AS "proId", max(d.pro_name) AS "productName"`); grp.push(Prisma.sql`d.pro_id`); }
      if (d === 'month') { sel.push(Prisma.sql`to_char(${BKK}, 'YYYY-MM') AS month`); grp.push(Prisma.sql`to_char(${BKK}, 'YYYY-MM')`); }
      if (d === 'day') { sel.push(Prisma.sql`to_char(${BKK}, 'YYYY-MM-DD') AS day`); grp.push(Prisma.sql`to_char(${BKK}, 'YYYY-MM-DD')`); }
    }
    const rows: any[] = await this.prisma.$queryRaw`
      SELECT ${Prisma.join(sel)}, count(DISTINCT b.bill_id)::int AS bills, sum(d.pro_num * COALESCE(u.unit_num, 1))::float8 AS "qtyBase",
             sum(${AMOUNT})::float8 AS amount, max(COALESCE(b.bill_date, b.create_at)) AS "lastAt"
      FROM bill b JOIN bill_detail d ON d.bill_id = b.bill_id ${UNIT}
      WHERE ${where(f)}
      GROUP BY ${Prisma.join(grp)}
      ORDER BY amount DESC NULLS LAST
      LIMIT ${limit + 1}`;
    return { from: f.from, to: f.to, by, truncated: rows.length > limit, rows: rows.slice(0, limit).map((r) => ({ ...r, amount: Math.round((r.amount || 0) * 100) / 100 })) };
  }
}

@Controller('report/sales-lines')
@UseGuards(AuthGuard)
export class SalesLinesController {
  constructor(private readonly service: SalesLinesService) {}

  // ?cusMs=a,b&proId=x,y&from=YYYY-MM-DD&to=YYYY-MM-DD&limit&offset (ค่าเริ่ม 90 วันล่าสุด)
  @Get()
  lines(@Query() q: any) {
    return this.service.lines(q);
  }

  // ?by=customer,product|month|day + ตัวกรองเดียวกัน
  @Get('group')
  group(@Query() q: any) {
    return this.service.group(q);
  }

  // แบบ POST (body เดียวกับ query) — ใช้เมื่อรายการสินค้ายาว (กรองตามบริษัทยา) จน URL ยาวเกิน
  @Post('query')
  @HttpCode(200)
  linesPost(@Body() b: any) {
    return this.service.lines(b || {});
  }

  @Post('group')
  @HttpCode(200)
  groupPost(@Body() b: any) {
    return this.service.group(b || {});
  }
}
