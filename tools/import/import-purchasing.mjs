#!/usr/bin/env node
// นำเข้าข้อมูลตั้งต้นของระบบจัดซื้อจาก CSV ที่ MemberSoft ส่งมา (docs/MEMBERSOFT-DATA-NEEDED.md)
//
//   node tools/import/import-purchasing.mjs <suppliers|departments|last-purchases|deals> <ไฟล์.csv> [--apply]
//
// - ค่าเริ่มต้น = dry-run: ตรวจทุกแถว + นับว่าจะเพิ่ม/แก้กี่แถว ไม่เขียนอะไร · มีแถวผิดแม้แถวเดียว = ไม่เขียนทั้งไฟล์
// - ต้องมี PURCHASING_DATABASE_URL (user purchasing_app, ?schema=purchasing) — เขียนเฉพาะ schema purchasing
// - last-purchases / deals: ถ้าไฟล์ไม่มีคอลัมน์ "ตัวคูณหน่วย" จะถาม core (CORE_URL + CORE_JWT_SECRET) หาตัวคูณจากชื่อหน่วย
// - รันซ้ำได้: เจอรหัสเดิม = อัปเดต (ผู้ขาย/แผนก/เซลล์/ดีล) ยกเว้น last-purchases ที่ไม่ทับการตั้งค่าที่พี่แจ็คแก้เองหรือราคาจากใบรับจริง
// ลำดับที่แนะนำ: suppliers → departments → last-purchases → deals
import { createRequire } from 'module';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { coreUnits, day, finish, num, readTable, yes } from './lib.mjs';

const [, , cmd, file, ...flags] = process.argv;
const apply = flags.includes('--apply');
if (!cmd || !file) { console.error('ใช้: node tools/import/import-purchasing.mjs <suppliers|departments|last-purchases|deals> <ไฟล์.csv> [--apply]'); process.exit(2); }
if (!process.env.PURCHASING_DATABASE_URL) { console.error('ตั้ง PURCHASING_DATABASE_URL ก่อน'); process.exit(2); }

const require = createRequire(import.meta.url);
const { PrismaClient, Prisma } = require(resolve(dirname(fileURLToPath(import.meta.url)), '../../services/purchasing/generated/prisma'));
const prisma = new PrismaClient({ datasources: { db: { url: process.env.PURCHASING_DATABASE_URL } } });
const errs = [];
const unitNumOf = (() => {
  const lookup = process.env.CORE_JWT_SECRET ? coreUnits({ coreUrl: process.env.CORE_URL || 'http://127.0.0.1:4000', secret: process.env.CORE_JWT_SECRET }) : null;
  return async (proId, unitName, given, line, label) => {
    if (given != null) return given;
    if (!lookup) { errs.push(`บรรทัด ${line}: ไม่มี "ตัวคูณหน่วย" และไม่ได้ตั้ง CORE_JWT_SECRET จึงหาจากชื่อหน่วย "${unitName}" ไม่ได้`); return null; }
    try {
      const v = await lookup(proId, unitName);
      if (v == null) errs.push(`บรรทัด ${line}: สินค้า ${proId} ไม่มีหน่วย "${unitName}" ใน Admin (${label})`);
      return v;
    } catch (e) { errs.push(`บรรทัด ${line}: ${e.message}`); return null; }
  };
})();

const PAY = (s, line) => {
  const v = String(s).trim().toLowerCase();
  if (!v || /รายใบ|per.?invoice/.test(v)) return 'per_invoice';
  if (/รายเดือน|รวม|monthly/.test(v)) return 'monthly';
  errs.push(`บรรทัด ${line}: วิธีชำระ "${s}" ต้องเป็น รายใบ หรือ รวมจ่ายรายเดือน`); return 'per_invoice';
};

async function suppliers(tx) {
  const rows = readTable(file, {
    code: { names: ['รหัสบริษัท', 'รหัสผู้ขาย', 'code', 'supplier_code'], required: true },
    name: { names: ['ชื่อ', 'ชื่อบริษัท', 'name'], required: true },
    taxId: { names: ['เลขผู้เสียภาษี', 'tax_id', 'taxid'] },
    credit: { names: ['เครดิต (วัน)', 'เครดิต', 'credit_days'] },
    pay: { names: ['วิธีชำระ', 'การจ่าย', 'pay_mode'] },
    vat: { names: ['มี VAT', 'vat'] },
  });
  const seen = new Set(); let add = 0, upd = 0;
  for (const r of rows) {
    if (!r.code || !r.name) { errs.push(`บรรทัด ${r._line}: รหัสหรือชื่อว่าง`); continue; }
    if (seen.has(r.code)) { errs.push(`บรรทัด ${r._line}: รหัสบริษัท ${r.code} ซ้ำในไฟล์`); continue; }
    seen.add(r.code);
    const credit = r.credit === '' ? 0 : num(r.credit, 'เครดิต', errs, r._line, { min: 0, required: false });
    const data = { name: r.name.slice(0, 200), taxId: r.taxId || null, creditDays: Math.round(credit ?? 0), payMode: PAY(r.pay, r._line), vat: r.vat === '' ? true : yes(r.vat) };
    const cur = await tx.supplier.findUnique({ where: { code: r.code } });
    cur ? upd++ : add++;
    if (apply && !errs.length) await tx.supplier.upsert({ where: { code: r.code }, create: { code: r.code, ...data }, update: data });
  }
  return { 'ไฟล์': rows.length + ' แถว', 'ผู้ขายใหม่': add, 'ผู้ขายที่มีอยู่แล้ว (อัปเดตข้อมูล)': upd };
}

async function departments(tx) {
  const rows = readTable(file, {
    code: { names: ['รหัสแผนก', 'dept_code'] },
    supplier: { names: ['รหัสบริษัท', 'รหัสผู้ขาย', 'supplier_code'], required: true },
    name: { names: ['ชื่อแผนก', 'dept_name', 'department'], required: true },
    rep: { names: ['ชื่อเซลล์', 'ชื่อผู้แทน', 'rep_name'] },
    phone: { names: ['โทร', 'เบอร์โทร', 'phone'] },
    line: { names: ['LINE', 'line_id', 'ไลน์'] },
  });
  const sup = new Map((await tx.supplier.findMany()).map((s) => [s.code, s.id]));
  let dAdd = 0, dUpd = 0, rAdd = 0, rUpd = 0;
  for (const r of rows) {
    const sid = sup.get(r.supplier);
    if (!sid) { errs.push(`บรรทัด ${r._line}: ไม่พบผู้ขายรหัส ${r.supplier} (นำเข้า suppliers.csv ก่อน)`); continue; }
    if (!r.name) { errs.push(`บรรทัด ${r._line}: ไม่มีชื่อแผนก`); continue; }
    let dept = await tx.department.findUnique({ where: { supplierId_name: { supplierId: sid, name: r.name } } });
    dept ? dUpd++ : dAdd++;
    if (apply && !errs.length) dept = await tx.department.upsert({ where: { supplierId_name: { supplierId: sid, name: r.name } }, create: { supplierId: sid, name: r.name, code: r.code || null }, update: { code: r.code || undefined } });
    if (r.rep) {
      const cur = dept ? await tx.salesRep.findFirst({ where: { departmentId: dept.id, name: r.rep } }) : null;
      cur ? rUpd++ : rAdd++;
      if (apply && !errs.length) {
        if (cur) await tx.salesRep.update({ where: { id: cur.id }, data: { phone: r.phone || cur.phone, lineId: r.line || cur.lineId } });
        else await tx.salesRep.create({ data: { departmentId: dept.id, name: r.rep, phone: r.phone || null, lineId: r.line || null } });
      }
    }
  }
  return { 'ไฟล์': rows.length + ' แถว', 'แผนกใหม่ / มีอยู่แล้ว': `${dAdd} / ${dUpd}`, 'เซลล์ใหม่ / มีอยู่แล้ว': `${rAdd} / ${rUpd}` };
}

async function lastPurchases(tx) {
  const rows = readTable(file, {
    proId: { names: ['pro_id', 'รหัสสินค้า', 'proid'], required: true },
    supplier: { names: ['รหัสบริษัท', 'รหัสผู้ขาย', 'supplier_code'], required: true },
    dept: { names: ['รหัสแผนก', 'dept_code', 'ชื่อแผนก'] },
    date: { names: ['วันที่ซื้อล่าสุด', 'วันที่ซื้อ', 'purchased_at'], required: true },
    unit: { names: ['หน่วยที่ซื้อ', 'หน่วย', 'unit'], required: true },
    unitNum: { names: ['ตัวคูณหน่วย', 'unit_num'] },
    price: { names: ['ราคาต่อหน่วยนั้น', 'ราคาต่อหน่วย', 'ราคา', 'price'], required: true },
  });
  const sup = new Map((await tx.supplier.findMany({ include: { departments: true } })).map((s) => [s.code, s]));
  const seen = new Set(); let lpAdd = 0, lpUpd = 0, lpSkip = 0, stAdd = 0, stKeep = 0;
  for (const r of rows) {
    const s = sup.get(r.supplier);
    if (!s) { errs.push(`บรรทัด ${r._line}: ไม่พบผู้ขายรหัส ${r.supplier}`); continue; }
    if (!r.proId) { errs.push(`บรรทัด ${r._line}: ไม่มี pro_id`); continue; }
    if (seen.has(r.proId)) { errs.push(`บรรทัด ${r._line}: pro_id ${r.proId} ซ้ำในไฟล์ (ใช้แถวซื้อล่าสุดแถวเดียว)`); continue; }
    seen.add(r.proId);
    const dept = r.dept ? s.departments.find((d) => d.code === r.dept || d.name === r.dept) : null;
    if (r.dept && !dept) { errs.push(`บรรทัด ${r._line}: ผู้ขาย ${r.supplier} ไม่มีแผนก "${r.dept}" (นำเข้า departments.csv ก่อน)`); continue; }
    const price = num(r.price, 'ราคา', errs, r._line);
    const date = day(r.date, 'วันที่ซื้อล่าสุด', errs, r._line);
    const given = r.unitNum === '' ? null : num(r.unitNum, 'ตัวคูณหน่วย', errs, r._line, { min: 1 });
    const unitNum = await unitNumOf(r.proId, r.unit, given, r._line, 'หน่วยที่ซื้อ');
    if (price == null || !date || !unitNum) continue;
    const cur = await tx.lastPurchase.findUnique({ where: { proId: r.proId } });
    const setting = await tx.productPurchaseSetting.findUnique({ where: { proId: r.proId } });
    if (cur && (cur.source === 'grn' || cur.purchasedAt >= new Date(date))) lpSkip++; else cur ? lpUpd++ : lpAdd++;
    setting ? stKeep++ : stAdd++;
    if (apply && !errs.length) {
      if (!(cur && (cur.source === 'grn' || cur.purchasedAt >= new Date(date)))) {
        const d = { supplierId: s.id, departmentId: dept?.id ?? null, purchasedAt: new Date(date + 'T00:00:00Z'), unitName: r.unit, unitNum, unitPrice: new Prisma.Decimal(price), source: 'membersoft_import' };
        await tx.lastPurchase.upsert({ where: { proId: r.proId }, create: { proId: r.proId, ...d }, update: d });
      }
      if (!setting) await tx.productPurchaseSetting.create({ data: { proId: r.proId, supplierId: s.id, departmentId: dept?.id ?? null, purchaseUnitName: r.unit, purchaseUnitNum: unitNum, source: 'last_purchase', updatedBy: 'import' } });
    }
  }
  return { 'ไฟล์': rows.length + ' แถว', 'ราคาซื้อล่าสุด ใหม่ / อัปเดต / ข้าม (มีใบรับจริงหรือใหม่กว่า)': `${lpAdd} / ${lpUpd} / ${lpSkip}`, 'ตั้งผู้ขาย+หน่วยซื้อให้สินค้า ใหม่ / คงของเดิม': `${stAdd} / ${stKeep}` };
}

async function deals(tx) {
  const rows = readTable(file, {
    proId: { names: ['pro_id', 'รหัสสินค้า'], required: true },
    supplier: { names: ['รหัสบริษัท', 'รหัสผู้ขาย', 'supplier_code'] },
    name: { names: ['ชื่อดีล', 'deal_name'], required: true },
    minQty: { names: ['ซื้อครบ', 'min_qty'], required: true },
    unit: { names: ['หน่วย', 'unit'], required: true },
    unitNum: { names: ['ตัวคูณหน่วย', 'unit_num'] },
    listPrice: { names: ['ราคาตั้ง', 'list_price'] },
    frees: { names: ['แถม', 'ของแถม', 'frees'] }, // pro_id:จำนวน:หน่วย;pro_id:จำนวน:หน่วย
    discounts: { names: ['ส่วนลด %', 'ส่วนลด', 'discounts'] }, // 10;5  (ลดต่อกันตามลำดับ)
    cash: { names: ['ส่วนลดเงินสด %', 'ส่วนลดเงินสด', 'cash_disc_pct'] },
    from: { names: ['วันเริ่ม', 'valid_from'] },
    to: { names: ['วันสิ้นสุด', 'valid_to'] },
  });
  const seen = new Set(); let add = 0, upd = 0;
  for (const r of rows) {
    if (!r.proId || !r.name) { errs.push(`บรรทัด ${r._line}: ไม่มี pro_id หรือชื่อดีล`); continue; }
    const key = r.proId + '|' + r.name;
    if (seen.has(key)) { errs.push(`บรรทัด ${r._line}: ดีล "${r.name}" ของ ${r.proId} ซ้ำในไฟล์`); continue; }
    seen.add(key);
    const minQty = num(r.minQty, 'ซื้อครบ', errs, r._line, { min: 0.001 });
    const given = r.unitNum === '' ? null : num(r.unitNum, 'ตัวคูณหน่วย', errs, r._line, { min: 1 });
    const unitNum = await unitNumOf(r.proId, r.unit, given, r._line, 'หน่วยของดีล');
    const frees = [];
    for (const part of r.frees.split(';').map((x) => x.trim()).filter(Boolean)) {
      const [fp, fq, fu, fn] = part.split(':').map((x) => x.trim());
      const q = num(fq, 'จำนวนแถม', errs, r._line, { min: 0.001 });
      if (!fp || !fu) { errs.push(`บรรทัด ${r._line}: แถม "${part}" ต้องเป็น pro_id:จำนวน:หน่วย`); continue; }
      const n = await unitNumOf(fp, fu, fn ? num(fn, 'ตัวคูณหน่วยแถม', errs, r._line, { min: 1 }) : null, r._line, 'หน่วยของแถม');
      if (q != null && n) frees.push({ proId: fp, qty: q, unitName: fu, unitNum: n });
    }
    const discounts = r.discounts.split(';').map((x) => x.trim()).filter(Boolean).map((x) => num(x.replace('%', ''), 'ส่วนลด %', errs, r._line, { min: 0 }));
    discounts.forEach((d) => { if (d != null && d > 100) errs.push(`บรรทัด ${r._line}: ส่วนลด ${d}% เกิน 100`); });
    const cash = r.cash === '' ? 0 : num(r.cash.replace('%', ''), 'ส่วนลดเงินสด %', errs, r._line, { min: 0 });
    const listPrice = r.listPrice === '' ? null : num(r.listPrice, 'ราคาตั้ง', errs, r._line, { min: 0 });
    const from = day(r.from, 'วันเริ่ม', errs, r._line, false), to = day(r.to, 'วันสิ้นสุด', errs, r._line, false);
    if (minQty == null || !unitNum) continue;
    const cur = await tx.deal.findUnique({ where: { proId_name: { proId: r.proId, name: r.name } } });
    cur ? upd++ : add++;
    if (apply && !errs.length) {
      const data = {
        unitName: r.unit, unitNum, minQty: new Prisma.Decimal(minQty), listPrice: listPrice == null ? null : new Prisma.Decimal(listPrice), cashDiscPct: new Prisma.Decimal(cash ?? 0),
        validFrom: from ? new Date(from + 'T00:00:00Z') : null, validTo: to ? new Date(to + 'T00:00:00Z') : null, active: true,
      };
      const deal = cur ? await tx.deal.update({ where: { id: cur.id }, data }) : await tx.deal.create({ data: { proId: r.proId, name: r.name, source: 'shop', createdBy: 'import', ...data } });
      await tx.dealFree.deleteMany({ where: { dealId: deal.id } });
      await tx.dealDiscount.deleteMany({ where: { dealId: deal.id } });
      if (frees.length) await tx.dealFree.createMany({ data: frees.map((f, i) => ({ dealId: deal.id, seq: i + 1, proId: f.proId, qty: new Prisma.Decimal(f.qty), unitName: f.unitName, unitNum: f.unitNum })) });
      if (discounts.length) await tx.dealDiscount.createMany({ data: discounts.map((pct, i) => ({ dealId: deal.id, seq: i + 1, pct: new Prisma.Decimal(pct) })) });
    }
  }
  return { 'ไฟล์': rows.length + ' แถว', 'ดีลใหม่ / อัปเดต': `${add} / ${upd}` };
}

const jobs = { suppliers, departments, 'last-purchases': lastPurchases, deals };
if (!jobs[cmd]) { console.error(`ไม่รู้จัก "${cmd}" — ใช้ suppliers | departments | last-purchases | deals`); process.exit(2); }

try {
  // ทุกอย่างอยู่ใน transaction เดียว: เจอแถวผิดแถวไหนก็ยกเลิกทั้งไฟล์ (rollback) — dry-run ไม่มีการเขียนอยู่แล้ว
  let summary;
  summary = await prisma.$transaction(async (tx) => {
    const s = await jobs[cmd](tx);
    if (errs.length) throw Object.assign(new Error('validation'), { validation: true });
    return s;
  }, { timeout: 120000 }).catch((e) => { if (e.validation) return null; throw e; });
  finish(cmd, errs, summary ?? {}, apply);
} finally {
  await prisma.$disconnect();
}
