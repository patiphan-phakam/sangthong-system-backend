// ยอดคงเหลือตั้งต้น → คลัง (movement "opening" ลงล็อต UNKNOWN ที่จุดวาง UNASSIGNED ของคลังหลัก)
//
//   node dist/tools/import-opening.js [--apply] [--schema=ecom] [--ref=ECOM-OPENING] [--only=pro_id,…] [--limit=n] [--report=ไฟล์.csv]
//   node dist/tools/import-opening.js --csv=stock-opening.csv [--as-of=YYYY-MM-DD] [--ref=MS-OPENING] [--apply] …   ← MemberSoft (VAL-0026 R24-M2)
//
// env: INVENTORY_DATABASE_URL (user inventory_app ?schema=inventory — เขียน)
//      SOURCE_DATABASE_URL    (DB ที่มีตาราง <schema>.product_num(pro_id, num) — อ่านใน transaction READ ONLY)
//      ecommerce: คัดลอก MySQL product_num มาไว้ schema "ecom" ก่อน (UAT: /opt/uat-import/ecom-stage.sh)
// --csv = ไฟล์ stock-opening.csv จากเครื่องมือ import-membersoft ของ master-data (ไม่ต้องใช้ SOURCE_DATABASE_URL):
//   คอลัมน์ "pro_id (core)", "จำนวน (หน่วยเล็ก)", "ทุน/หน่วยเล็ก", "ล็อต", "หมดอายุ", "วันที่รับ" · 1 แถว = 1 ล็อต
//   ล็อต/วันหมดอายุว่าง = UNKNOWN / 2099-12-31 · ลงต้นทุน: movement unitCost + cost_layer + ต้นทุนเฉลี่ย (ถ่วงตามจำนวน)
// กติกา:
//   - num = จำนวนในหน่วยเล็กสุด (หน่วยฐาน) ของสินค้า — dry-run แสดงตัวอย่างให้คนตรวจก่อน --apply
//   - รันซ้ำได้: สินค้าที่มี movement "opening" แล้ว = ข้าม (ไม่บวกซ้ำ) · num ≤ 0 = ไม่ลง
//   - ล็อต UNKNOWN (หมดอายุ 2099-12-31) เดียวกับที่ตัดขายตอนสต๊อกไม่พอ → ถ้าขายไปก่อนแล้ว (ติดลบ) ยอดตั้งต้นจะหักลบให้เอง
//   - ไม่มีต้นทุน (ต้นทุนเฉลี่ยเริ่มนับจากการรับเข้าครั้งแรก) · บันทึก audit_log ผู้ทำ "import:opening" ทีละชุด 200 สินค้า
import { readFileSync, writeFileSync } from 'fs';
import { PrismaClient } from '../../generated/prisma';
import { audit } from '../common/audit';

const ACTOR = 'import:opening';
const argv = process.argv.slice(2);
const opt = (k: string, d = '') => (argv.find((a) => a.startsWith(`--${k}=`)) || '').split('=').slice(1).join('=') || d;
const APPLY = argv.includes('--apply');
const SCHEMA = opt('schema', 'ecom');
const REF = opt('ref', 'ECOM-OPENING').slice(0, 60);
const ONLY = new Set(opt('only').split(',').map((s) => s.trim()).filter(Boolean));
const LIMIT = Number(opt('limit')) || 0;
const UNKNOWN_EXP = new Date('2099-12-31T00:00:00Z');
const BATCH = 200;
const CSV = opt('csv');
const AS_OF = opt('as-of');
if (AS_OF && !/^\d{4}-\d{2}-\d{2}$/.test(AS_OF)) throw new Error('--as-of ต้องเป็น YYYY-MM-DD');
type Line = { lotNo: string; exp: Date; qty: number; cost: number | null; at: Date | null };
type Item = { proId: string; qty: number; lines: Line[] };

// CSV แบบ RFC 4180 (มีเครื่องหมายคำพูด/คอมมาในช่อง) + ตัด BOM
export function parseCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [], cell = '', q = false;
  const s = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) {
      if (ch === '"' && s[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((c) => c !== '')) out.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c !== '')) out.push(row);
  return out;
}
const ymdOk = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v + 'T00:00:00Z'));

// stock-opening.csv → รายสินค้า (รวมล็อตเดียวกันที่ซ้ำ)
export function csvItems(text: string, issues: string[][]): Item[] {
  const grid = parseCsv(text);
  const head = (grid[0] || []).map((h) => h.trim());
  const col = (name: string) => head.indexOf(name);
  const c = { pro: col('pro_id (core)'), qty: col('จำนวน (หน่วยเล็ก)'), cost: col('ทุน/หน่วยเล็ก'), lot: col('ล็อต'), exp: col('หมดอายุ'), at: col('วันที่รับ') };
  if (c.pro < 0 || c.qty < 0) throw new Error('ไฟล์ต้องมีคอลัมน์ "pro_id (core)" และ "จำนวน (หน่วยเล็ก)" (stock-opening.csv จาก import-membersoft รุ่นใหม่)');
  const by = new Map<string, Item>();
  grid.slice(1).forEach((r, i) => {
    const proId = (r[c.pro] ?? '').trim();
    const qty = Number((r[c.qty] ?? '').replace(/,/g, ''));
    if (!proId) return issues.push(['ผิด', `แถว ${i + 2}`, 'ไม่มี pro_id']);
    if (!Number.isFinite(qty) || qty <= 0) return issues.push(['ผิด', proId, `แถว ${i + 2} จำนวน "${r[c.qty]}" ไม่ใช่ตัวเลขบวก`]);
    const cost = c.cost >= 0 && (r[c.cost] ?? '').trim() !== '' ? Number(r[c.cost]) : null;
    const lotNo = ((c.lot >= 0 ? r[c.lot] : '') || '').trim().slice(0, 60) || 'UNKNOWN';
    const e = ((c.exp >= 0 ? r[c.exp] : '') || '').trim();
    const at = ((c.at >= 0 ? r[c.at] : '') || '').trim();
    const it = by.get(proId) ?? (by.set(proId, { proId, qty: 0, lines: [] }), by.get(proId)!);
    const exp = ymdOk(e) ? new Date(e + 'T00:00:00Z') : UNKNOWN_EXP;
    const same = it.lines.find((l) => l.lotNo === lotNo && l.exp.getTime() === exp.getTime() && l.cost === cost);
    if (same) same.qty += qty;
    else it.lines.push({ lotNo, exp, qty, cost: cost !== null && Number.isFinite(cost) && cost >= 0 ? cost : null, at: ymdOk(at) ? new Date(at + 'T00:00:00Z') : null });
    it.qty += qty;
  });
  return [...by.values()].sort((a, b) => a.proId.localeCompare(b.proId));
}

function env(name: string) {
  const v = process.env[name];
  if (!v) {
    console.error(`ตั้ง ${name} ก่อน`);
    process.exit(2);
  }
  return v;
}

async function main() {
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(SCHEMA)) throw new Error(`schema "${SCHEMA}" ไม่ถูกต้อง`);
  const url = env('INVENTORY_DATABASE_URL');
  if (new URL(url).searchParams.get('schema') !== 'inventory') throw new Error('INVENTORY_DATABASE_URL ต้องลงท้าย ?schema=inventory');
  const src = CSV ? null : new PrismaClient({ datasources: { db: { url: env('SOURCE_DATABASE_URL') } } });
  const db = new PrismaClient({ datasources: { db: { url } } });
  const ref = (opt('ref') || (CSV ? 'MS-OPENING' : REF)).slice(0, 60);
  const fromLabel = CSV ? `ไฟล์ ${CSV}` : `${SCHEMA}.product_num`;
  console.log(APPLY ? '▶ นำเข้าจริง (--apply)' : '▶ dry-run — ตรวจอย่างเดียว ไม่เขียนอะไร (ใส่ --apply เพื่อนำเข้าจริง)');
  try {
    const issues: string[][] = [];
    let list: Item[];
    let sourceRows: number;
    if (CSV) {
      list = csvItems(readFileSync(CSV, 'utf8'), issues);
      sourceRows = list.reduce((a, r) => a + r.lines.length, 0);
    } else {
      const rows: { pro_id: string; num: string }[] = await src!.$transaction(async (tx) => {
        await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
        return tx.$queryRawUnsafe(`SELECT trim(pro_id) AS pro_id, num::text AS num FROM ${SCHEMA}.product_num WHERE coalesce(trim(pro_id), '') <> '' ORDER BY 1`);
      });
      sourceRows = rows.length;
      list = rows.map((r) => ({ proId: r.pro_id, qty: Number(r.num), lines: [{ lotNo: 'UNKNOWN', exp: UNKNOWN_EXP, qty: Number(r.num), cost: null, at: null }] }));
    }
    if (ONLY.size) list = list.filter((r) => ONLY.has(r.proId));
    if (LIMIT) list = list.slice(0, LIMIT);
    const seen = new Set<string>();
    const dup = list.filter((r) => (seen.has(r.proId) ? true : (seen.add(r.proId), false)));
    for (const d of dup) issues.push(['ผิด', d.proId, 'รหัสซ้ำในต้นทาง — ข้ามทั้งหมดของรหัสนี้']);
    const dupIds = new Set(dup.map((d) => d.proId));
    const done = new Set((await db.stockMovement.findMany({ where: { type: 'opening' }, select: { proId: true }, distinct: ['proId'] })).map((m) => m.proId));
    const zero = list.filter((r) => !(r.qty > 0)).length;
    const todo = list.filter((r) => r.qty > 0 && !done.has(r.proId) && !dupIds.has(r.proId) && (Number.isFinite(r.qty) || (issues.push(['ผิด', r.proId, `จำนวน ${r.qty} ไม่ใช่ตัวเลข`]), false)));
    const wh = await db.warehouse.findUnique({ where: { code: 'MAIN' } });
    if (!wh) throw new Error('ยังไม่มีคลังหลัก (MAIN) — migrate inventory ก่อน');

    let written = 0;
    if (APPLY) {
      for (let i = 0; i < todo.length; i += BATCH) {
        const chunk = todo.slice(i, i + BATCH);
        await db.$transaction(
          async (tx: any) => {
            const loc = await tx.location.upsert({ where: { warehouseId_code: { warehouseId: wh.id, code: 'UNASSIGNED' } }, create: { warehouseId: wh.id, code: 'UNASSIGNED' }, update: {} });
            for (const r of chunk) {
              if (await tx.stockMovement.findFirst({ where: { proId: r.proId, type: 'opening' }, select: { id: true } })) continue; // รันซ้อน
              let costQty = 0, costSum = 0;
              for (const l of r.lines) {
                const lot = await tx.lot.upsert({ where: { proId_lotNo_expDate: { proId: r.proId, lotNo: l.lotNo, expDate: l.exp } }, create: { proId: r.proId, lotNo: l.lotNo, expDate: l.exp }, update: {} });
                await tx.stockMovement.create({ data: { type: 'opening', proId: r.proId, lotId: lot.id, locationId: loc.id, status: 'sellable', qtyBase: l.qty, unitCost: l.cost, refType: 'OPENING', refNo: ref, by: ACTOR } });
                await tx.stockBalance.upsert({
                  where: { proId_lotId_locationId_status: { proId: r.proId, lotId: lot.id, locationId: loc.id, status: 'sellable' } },
                  create: { proId: r.proId, lotId: lot.id, locationId: loc.id, status: 'sellable', qtyBase: l.qty },
                  update: { qtyBase: { increment: l.qty } },
                });
                if (l.cost !== null) {
                  const at = l.at ?? (AS_OF ? new Date(AS_OF + 'T00:00:00Z') : new Date());
                  await tx.costLayer.create({ data: { proId: r.proId, lotId: lot.id, receivedAt: at, qtyIn: l.qty, qtyRemaining: l.qty, unitCost: l.cost, refNo: ref } });
                  costQty += l.qty;
                  costSum += l.qty * l.cost;
                }
              }
              if (costQty > 0 && !(await tx.productAvgCost.findUnique({ where: { proId: r.proId } })))
                await tx.productAvgCost.create({ data: { proId: r.proId, qtyBase: costQty, avgCost: Math.round((costSum / costQty) * 10000) / 10000 } });
              written++;
            }
            await audit(tx, ACTOR, 'STOCK', ref, `ยอดตั้งต้นจาก ${fromLabel}`, { products: chunk.length, lots: chunk.reduce((a, r) => a + r.lines.length, 0), from: chunk[0].proId, to: chunk[chunk.length - 1].proId });
          },
          { timeout: 120_000 },
        );
      }
    }
    const total = todo.reduce((a, r) => a + r.qty, 0);
    console.log(`\nยอดตั้งต้น (${fromLabel} ${sourceRows} แถว, ที่เลือก ${list.length} สินค้า)`);
    console.log(`  ${APPLY ? 'ลงแล้ว' : 'จะลง'} ${APPLY ? written : todo.length} สินค้า (รวม ${total.toLocaleString()} หน่วยฐาน) · มียอดตั้งต้นแล้ว (ข้าม) ${list.filter((r) => done.has(r.proId)).length} · จำนวน ≤ 0 (ไม่ลง) ${zero} · ผิด ${issues.length}`);
    console.log(`  ลงที่คลัง MAIN จุดวาง UNASSIGNED · ${CSV ? `ล็อต ${todo.reduce((a, r) => a + r.lines.length, 0).toLocaleString()} แถว (ไม่มีล็อต = UNKNOWN) · มูลค่า ${Math.round(todo.reduce((a, r) => a + r.lines.reduce((b, l) => b + l.qty * (l.cost ?? 0), 0), 0)).toLocaleString()}` : 'ล็อต UNKNOWN'} · อ้างอิง ${ref}`);
    console.log('  ตัวอย่าง (หน่วยฐาน): ' + todo.slice(0, 8).map((r) => `${r.proId}=${r.qty}`).join(' · '));
    for (const i of issues.slice(0, 20)) console.log(`  ✗ ${i[1]}: ${i[2]}`);
    if (opt('report')) {
      writeFileSync(opt('report'), '﻿ชนิด,รหัส,รายละเอียด\n' + issues.map((i) => i.map((x) => `"${x.replace(/"/g, '""')}"`).join(',')).join('\n') + '\n');
      console.log(`รายงาน: ${opt('report')}`);
    }
  } finally {
    await src?.$disconnect();
    await db.$disconnect();
  }
}

if (require.main === module) main().catch((e) => {
  console.error('หยุด:', e.message);
  process.exit(1);
});
