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
    const rows: any[] = await this.prisma.$queryRaw`
      SELECT d.pro_id AS "proId",
             to_char(date_trunc('month', COALESCE(b.bill_date, b.create_at) AT TIME ZONE 'Asia/Bangkok'), 'YYYY-MM') AS month,
             SUM(d.pro_num * COALESCE(u.unit_num, 1))::float8 AS "qtyBase",
             SUM(COALESCE(NULLIF(regexp_replace(d.pro_price_total, '[^0-9.\-]', '', 'g'), '')::numeric, 0))::float8 AS amount
      FROM bill_detail d
      JOIN bill b ON b.bill_id = d.bill_id
      LEFT JOIN LATERAL (
        SELECT pu.unit_num FROM product_unit pu WHERE pu.pro_id = d.pro_id AND pu.unit_name = d.pro_unit ORDER BY pu.id LIMIT 1
      ) u ON true
      WHERE COALESCE(b.bill_date, b.create_at) >= ${start}::date
        AND COALESCE(b.bill_date, b.create_at) < (${endMonth}::date + interval '1 month')
        AND COALESCE(b.bill_date, b.create_at) <= now()
        AND COALESCE(b.bill_status, '') NOT ILIKE '%cancel%'
        AND COALESCE(b.bill_status, '') NOT LIKE '%ยกเลิก%'
        AND d.pro_id IS NOT NULL
      GROUP BY 1, 2
      ORDER BY 1, 2`;
    return rows.map((r) => ({ proId: r.proId, month: r.month, qtyBase: Number(r.qtyBase) || 0, amount: Math.round((Number(r.amount) || 0) * 100) / 100 }));
  }
}
