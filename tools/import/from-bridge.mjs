#!/usr/bin/env node
// แปลงข้อมูลที่ MemberSoft ส่งเข้า REST API v1 (bridge.inbound_record) เป็น CSV ให้ตัวนำเข้าเดิมตรวจ (dry-run) แล้วนำเข้า
//
//   node tools/import/from-bridge.mjs <suppliers|departments|last-purchases|deals|customer-credit-openings> <ไฟล์ออก.csv>
//
// อ่านอย่างเดียว · ต้องมี BRIDGE_DATABASE_URL (?schema=bridge)
// ต่อด้วย: import-purchasing.mjs <ชุด> <ไฟล์> [--apply]  หรือ import-opening-credits.mjs <ไฟล์> [--apply]
import { createRequire } from 'module';
import { writeFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

// [หัวคอลัมน์ที่ตัวนำเข้ารับ, ค่า]
const COLUMNS = {
  suppliers: [['code', 'code'], ['name', 'name'], ['tax_id', 'taxId'], ['credit_days', 'creditDays'], ['pay_mode', 'payMode'], ['vat', 'vat']],
  departments: [['dept_code', 'code'], ['supplier_code', 'supplierCode'], ['dept_name', 'name'], ['rep_name', 'repName'], ['phone', 'phone'], ['line_id', 'lineId']],
  'last-purchases': [['pro_id', 'productId'], ['supplier_code', 'supplierCode'], ['dept_code', 'departmentCode'], ['purchased_at', 'purchasedAt'], ['unit', 'unit'], ['unit_num', 'unitFactor'], ['price', 'unitPrice']],
  deals: [['pro_id', 'productId'], ['supplier_code', 'supplierCode'], ['deal_name', 'name'], ['min_qty', 'minQty'], ['unit', 'unit'], ['unit_num', 'unitFactor'], ['list_price', 'listPrice'],
    ['frees', (d) => (d.freeItems || []).map((f) => [f.productId, f.qty, f.unit, f.unitFactor].filter((x) => x !== undefined).join(':')).join(';')],
    ['discounts', (d) => (d.discountPercents || []).join(';')], ['cash_disc_pct', 'cashDiscountPercent'], ['valid_from', 'validFrom'], ['valid_to', 'validTo']],
  'customer-credit-openings': [['cus_id', 'customerCode'], ['cn_no', 'creditNo'], ['date', 'date'], ['amount', 'remaining'], ['note', 'note'], ['name', 'customerName']],
};

const [, , dataset, out] = process.argv;
if (!COLUMNS[dataset] || !out) { console.error(`ใช้: node tools/import/from-bridge.mjs <${Object.keys(COLUMNS).join('|')}> <ไฟล์ออก.csv>`); process.exit(2); }
if (!process.env.BRIDGE_DATABASE_URL) { console.error('ตั้ง BRIDGE_DATABASE_URL ก่อน'); process.exit(2); }

const require = createRequire(resolve(dirname(fileURLToPath(import.meta.url)), '../../services/membersoft-bridge/package.json'));
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient({ datasources: { db: { url: process.env.BRIDGE_DATABASE_URL } } });

const cell = (v) => { const s = v === undefined || v === null ? '' : String(v); return /[",;\t\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
try {
  const rows = await prisma.inboundRecord.findMany({ where: { dataset }, orderBy: { key: 'asc' } });
  if (!rows.length) { console.error(`ยังไม่มีข้อมูล ${dataset} จาก MemberSoft`); process.exitCode = 1; }
  else {
    const cols = COLUMNS[dataset];
    const lines = [cols.map(([h]) => h).join(','), ...rows.map((r) => cols.map(([, f]) => cell(typeof f === 'function' ? f(r.data) : r.data[f])).join(','))];
    writeFileSync(out, lines.join('\n') + '\n', { mode: 0o600 });
    const last = rows.reduce((m, r) => (r.updatedAt > m ? r.updatedAt : m), rows[0].updatedAt);
    console.log(`เขียน ${out}: ${rows.length} แถว (ข้อมูลล่าสุดรับเมื่อ ${last.toISOString()})`);
  }
} finally { await prisma.$disconnect(); }
