import { Injectable } from '@nestjs/common';
import { PrismaService } from 'src/prisma/prisma.service';

export interface SalesMonthRow {
  proId: string;
  month: string; // YYYY-MM
  qtyBase: number; // จำนวนหน่วยย่อย = pro_num × product_unit.unit_num
  amount: number; // ยอดขายบาท (pro_price_total)
}

@Injectable()
export class SalesMonthlyService {
  constructor(private prisma: PrismaService) {}

  // ไม่รวมบิลยกเลิก และบิลวันที่อนาคต (มีข้อมูลคีย์ผิด); หน่วยที่หาตัวคูณไม่เจอนับเป็น ×1
  async find(from?: string, to?: string): Promise<SalesMonthRow[]> {
    const now = new Date();
    const lastFull = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
    const start = from ? `${from}-01` : new Date(Date.UTC(now.getUTCFullYear() - 1, now.getUTCMonth() - 1, 1)).toISOString().slice(0, 10);
    const endMonth = to ? `${to}-01` : lastFull.toISOString().slice(0, 10);
    // รวมยอดตาม (สินค้า, หน่วย, เดือน) ก่อน แล้วค่อยหาตัวคูณหน่วยครั้งเดียวต่อกลุ่ม (hash join กับตาราง unit ที่ distinct แล้ว)
    // เดิมหาตัวคูณด้วย LATERAL ทีละบรรทัดบิล → บน DB จริง (บิล 217,000 ใบ) ใช้เวลาเป็นชั่วโมง; ผลลัพธ์เท่าเดิมทุกแถว
    const rows: any[] = await this.prisma.$queryRaw`
      WITH agg AS (
        SELECT d.pro_id, d.pro_unit,
               to_char(date_trunc('month', COALESCE(b.bill_date, b.create_at) AT TIME ZONE 'Asia/Bangkok'), 'YYYY-MM') AS month,
               SUM(d.pro_num) AS qty,
               SUM(COALESCE(NULLIF(regexp_replace(d.pro_price_total, '[^0-9.\-]', '', 'g'), '')::numeric, 0)) AS amount
        FROM bill_detail d
        JOIN bill b ON b.bill_id = d.bill_id
        WHERE COALESCE(b.bill_date, b.create_at) >= ${start}::date
          AND COALESCE(b.bill_date, b.create_at) < (${endMonth}::date + interval '1 month')
          AND COALESCE(b.bill_date, b.create_at) <= now()
          AND COALESCE(b.bill_status, '') NOT ILIKE '%cancel%'
          AND COALESCE(b.bill_status, '') NOT LIKE '%ยกเลิก%'
          AND d.pro_id IS NOT NULL
        GROUP BY 1, 2, 3
      ), unit AS (
        SELECT DISTINCT ON (pro_id, unit_name) pro_id, unit_name, unit_num FROM product_unit ORDER BY pro_id, unit_name, id
      )
      SELECT a.pro_id AS "proId", a.month,
             SUM(a.qty * COALESCE(u.unit_num, 1))::float8 AS "qtyBase",
             SUM(a.amount)::float8 AS amount
      FROM agg a
      LEFT JOIN unit u ON u.pro_id = a.pro_id AND u.unit_name = a.pro_unit
      GROUP BY 1, 2
      ORDER BY 1, 2`;
    return rows.map((r) => ({ proId: r.proId, month: r.month, qtyBase: Number(r.qtyBase) || 0, amount: Math.round((Number(r.amount) || 0) * 100) / 100 }));
  }
}

export interface CustomerPurchaseLine {
  billId: string;
  billDate: string;
  deliveryStatus: string | null;
  proId: string;
  proName: string | null;
  unitName: string | null;
  unitNum: number;
  qty: number; // ตามหน่วยในบิล
  qtyBase: number; // หน่วยย่อย
  amount: number; // ยอดบรรทัดหลังส่วนลด
  priceBase: number; // ราคาต่อหน่วยย่อย = ยอดหลังส่วนลด ÷ จำนวนหน่วยย่อย
}

@Injectable()
export class CustomerPurchasesService {
  constructor(private prisma: PrismaService) {}

  // ประวัติซื้อของลูกค้า (ใช้ตรวจของคืน — spec returns-cn 5.1/5.2) — ไม่รวมบิลยกเลิก/วันที่อนาคต
  async find(cusId: string, months: number, proId?: string): Promise<CustomerPurchaseLine[]> {
    const m = Math.min(Math.max(1, months || 6), 36);
    const rows: any[] = await this.prisma.$queryRaw`
      SELECT b.bill_id AS "billId", COALESCE(b.bill_date, b.create_at) AS "billDate", b.delivery_status AS "deliveryStatus",
             d.pro_id AS "proId", d.pro_name AS "proName", d.pro_unit AS "unitName", COALESCE(u.unit_num, 1) AS "unitNum",
             d.pro_num::float8 AS qty, (d.pro_num * COALESCE(u.unit_num, 1))::float8 AS "qtyBase",
             (COALESCE(NULLIF(regexp_replace(d.pro_price_total, '[^0-9.\-]', '', 'g'), '')::numeric, 0) - COALESCE(d.discount, 0))::float8 AS amount
      FROM bill b
      JOIN bill_detail d ON d.bill_id = b.bill_id
      LEFT JOIN LATERAL (
        SELECT pu.unit_num FROM product_unit pu WHERE pu.pro_id = d.pro_id AND pu.unit_name = d.pro_unit ORDER BY pu.id LIMIT 1
      ) u ON true
      WHERE b.cus_id = ${cusId}
        AND COALESCE(b.bill_date, b.create_at) >= now() - make_interval(months => ${m}::int)
        AND COALESCE(b.bill_date, b.create_at) <= now()
        AND COALESCE(b.bill_status, '') NOT ILIKE '%cancel%'
        AND COALESCE(b.bill_status, '') NOT LIKE '%ยกเลิก%'
        AND (${proId ?? null}::text IS NULL OR d.pro_id = ${proId ?? null}::text)
      ORDER BY 2 DESC
      LIMIT 2000`;
    return rows.map((r) => ({
      ...r,
      billDate: new Date(r.billDate).toISOString(),
      unitNum: Number(r.unitNum) || 1,
      amount: Math.round((Number(r.amount) || 0) * 100) / 100,
      priceBase: Number(r.qtyBase) > 0 ? Math.round(((Number(r.amount) || 0) / Number(r.qtyBase)) * 10000) / 10000 : 0,
    }));
  }
}
