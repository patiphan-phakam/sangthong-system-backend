#!/usr/bin/env node
// นำเข้ายอด CN ลูกค้าที่ยังไม่ได้หัก ณ วันเริ่มใช้ระบบ (customer_credits.csv) เป็น CN "ยอดยกมา" — หักบิลต่อในหน้า CN ลูกค้าได้ตามปกติ
//
//   node tools/import/import-opening-credits.mjs <customer_credits.csv> [--apply]
//
// คอลัมน์: รหัสลูกค้า (Admin cus_id หรือรหัส MemberSoft) · เลขที่ CN · วันที่ · ยอดคงเหลือ · หมายเหตุ/ที่มา · (ไม่บังคับ) ชื่อลูกค้า
// - dry-run เป็นค่าเริ่มต้น; แถวผิดแถวเดียว = ไม่เขียนทั้งไฟล์ · รันซ้ำได้ (เลขที่ CN เดิม = ข้าม ไม่ซ้ำ)
// - ต้องมี RETURNS_DATABASE_URL (user returns_app, ?schema=returns) · ถ้าตั้ง CORE_JWT_SECRET (+ CORE_URL) จะตรวจรหัสลูกค้ากับ Admin
//   และแปลงรหัส MemberSoft → รหัส Admin ให้ (ไม่ตั้ง = เชื่อว่าเป็นรหัส Admin และใช้ชื่อจากไฟล์)
// - ไม่ส่งเข้าคิวของ MemberSoft (bridge) — MemberSoft มียอดเหล่านี้อยู่แล้ว
import { createRequire } from 'module';
import { createHmac } from 'crypto';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { day, finish, num, readTable } from './lib.mjs';

const [, , file, ...flags] = process.argv;
const apply = flags.includes('--apply');
if (!file) { console.error('ใช้: node tools/import/import-opening-credits.mjs <customer_credits.csv> [--apply]'); process.exit(2); }
if (!process.env.RETURNS_DATABASE_URL) { console.error('ตั้ง RETURNS_DATABASE_URL ก่อน'); process.exit(2); }

const require = createRequire(import.meta.url);
const { PrismaClient, Prisma } = require(resolve(dirname(fileURLToPath(import.meta.url)), '../../services/returns/generated/prisma'));
const prisma = new PrismaClient({ datasources: { db: { url: process.env.RETURNS_DATABASE_URL } } });
const errs = [];

const secret = process.env.CORE_JWT_SECRET, coreUrl = process.env.CORE_URL || 'http://127.0.0.1:4000';
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const token = () => { const h = b64({ alg: 'HS256', typ: 'JWT' }), p = b64({ userId: 'import', username: 'import', exp: Math.floor(Date.now() / 1000) + 3600 }); return `${h}.${p}.${createHmac('sha256', secret).update(`${h}.${p}`).digest('base64url')}`; };
const core = async (path) => { const r = await fetch(`${coreUrl}/api${path}`, { headers: { authorization: 'Bearer ' + token() } }); return r.ok ? r.json() : null; };
const cache = new Map();
async function customer(code) {
  if (!secret) return { cusId: code, cusName: null };
  if (cache.has(code)) return cache.get(code);
  let c = await core(`/customer/${encodeURIComponent(code)}`); // รหัส Admin
  if (!c) { // รหัส MemberSoft — ค้นด้วย query แบบเดียวกับตัวเลือกลูกค้าในหน้าเว็บ แล้วเอาเฉพาะที่ตรงทั้งตัว
    const q = new URLSearchParams({ 'query[OR][0][cusIdMembersoft][contains]': code, 'sorter[field]': 'cusId', 'sorter[order]': 'asc' });
    const list = await core(`/customer?${q}`);
    const hit = (list?.data ?? list?.rows ?? (Array.isArray(list) ? list : [])).filter((x) => String(x.cusIdMembersoft ?? '').trim() === code);
    c = hit.length === 1 ? hit[0] : null;
  }
  const out = c ? { cusId: c.cusId, cusName: c.storeName || [c.titleName, c.firstName, c.lastName].filter(Boolean).join(' ').trim() || c.cusId } : null;
  cache.set(code, out);
  return out;
}

try {
  const rows = readTable(file, {
    cus: { names: ['รหัสลูกค้า', 'cus_id', 'cus'], required: true },
    no: { names: ['เลขที่ CN', 'เลขที่', 'cn_no'], required: true },
    date: { names: ['วันที่', 'date'], required: true },
    left: { names: ['ยอดคงเหลือ', 'ยอด', 'amount'], required: true },
    note: { names: ['หมายเหตุ/ที่มา', 'หมายเหตุ', 'ที่มา', 'note'] },
    name: { names: ['ชื่อลูกค้า', 'name'] },
  });
  const seen = new Set(); let add = 0, skip = 0, total = 0;
  const summary = await prisma.$transaction(async (tx) => {
    for (const r of rows) {
      if (!r.cus || !r.no) { errs.push(`บรรทัด ${r._line}: ไม่มีรหัสลูกค้าหรือเลขที่ CN`); continue; }
      if (seen.has(r.no)) { errs.push(`บรรทัด ${r._line}: เลขที่ CN ${r.no} ซ้ำในไฟล์`); continue; }
      seen.add(r.no);
      const amount = num(r.left, 'ยอดคงเหลือ', errs, r._line, { min: 0.01 });
      const date = day(r.date, 'วันที่', errs, r._line);
      const cus = await customer(r.cus);
      if (!cus) { errs.push(`บรรทัด ${r._line}: ไม่พบลูกค้า "${r.cus}" ใน Admin (ไม่ตรงรหัส Admin และไม่ตรงรหัส MemberSoft ตัวเดียว)`); continue; }
      if (amount == null || !date) continue;
      if (await tx.customerCredit.findUnique({ where: { no: r.no } })) { skip++; continue; }
      add++; total += amount;
      if (apply && !errs.length) {
        await tx.customerCredit.create({
          data: {
            no: r.no, draftNo: `OPEN-${r.no}`.slice(0, 30), cusId: cus.cusId, cusName: (cus.cusName || r.name || cus.cusId).slice(0, 200), topic: 'other', vatDoc: false,
            lines: [], grossAmount: new Prisma.Decimal(amount), deductPct: new Prisma.Decimal(0), amount: new Prisma.Decimal(amount), settle: 'next_bill', status: 'issued',
            approvalWhy: [], note: `ยอดยกมาจาก MemberSoft${r.note ? ': ' + r.note : ''}`, createdBy: 'import', checkedBy: 'import', approvedBy: 'import',
            issuedAt: new Date(date + 'T00:00:00Z'), history: [{ by: 'import', at: new Date().toISOString(), note: 'นำเข้ายอดยกมา', source: file.split('/').pop() }],
          },
        });
      }
    }
    if (errs.length) throw Object.assign(new Error('validation'), { validation: true });
    return { 'ไฟล์': rows.length + ' แถว', 'CN ยอดยกมาที่จะเพิ่ม': add, 'ยอดรวม (บาท)': total.toFixed(2), 'ข้าม (เลขที่ CN มีในระบบแล้ว)': skip };
  }, { timeout: 120000 }).catch((e) => { if (e.validation) return null; throw e; });
  finish('customer_credits', errs, summary ?? {}, apply);
} finally {
  await prisma.$disconnect();
}
