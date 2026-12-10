// ยอดคงเหลือตั้งต้น → คลัง (movement "opening" ลงล็อต UNKNOWN ที่จุดวาง UNASSIGNED ของคลังหลัก)
//
//   node dist/tools/import-opening.js [--apply] [--schema=ecom] [--ref=ECOM-OPENING] [--only=pro_id,…] [--limit=n] [--report=ไฟล์.csv]
//
// env: INVENTORY_DATABASE_URL (user inventory_app ?schema=inventory — เขียน)
//      SOURCE_DATABASE_URL    (DB ที่มีตาราง <schema>.product_num(pro_id, num) — อ่านใน transaction READ ONLY)
//      ecommerce: คัดลอก MySQL product_num มาไว้ schema "ecom" ก่อน (UAT: /opt/uat-import/ecom-stage.sh)
// กติกา:
//   - num = จำนวนในหน่วยเล็กสุด (หน่วยฐาน) ของสินค้า — dry-run แสดงตัวอย่างให้คนตรวจก่อน --apply
//   - รันซ้ำได้: สินค้าที่มี movement "opening" แล้ว = ข้าม (ไม่บวกซ้ำ) · num ≤ 0 = ไม่ลง
//   - ล็อต UNKNOWN (หมดอายุ 2099-12-31) เดียวกับที่ตัดขายตอนสต๊อกไม่พอ → ถ้าขายไปก่อนแล้ว (ติดลบ) ยอดตั้งต้นจะหักลบให้เอง
//   - ไม่มีต้นทุน (ต้นทุนเฉลี่ยเริ่มนับจากการรับเข้าครั้งแรก) · บันทึก audit_log ผู้ทำ "import:opening" ทีละชุด 200 สินค้า
import { writeFileSync } from 'fs';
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
  const src = new PrismaClient({ datasources: { db: { url: env('SOURCE_DATABASE_URL') } } });
  const db = new PrismaClient({ datasources: { db: { url } } });
  console.log(APPLY ? '▶ นำเข้าจริง (--apply)' : '▶ dry-run — ตรวจอย่างเดียว ไม่เขียนอะไร (ใส่ --apply เพื่อนำเข้าจริง)');
  try {
    const rows: { pro_id: string; num: string }[] = await src.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      return tx.$queryRawUnsafe(`SELECT trim(pro_id) AS pro_id, num::text AS num FROM ${SCHEMA}.product_num WHERE coalesce(trim(pro_id), '') <> '' ORDER BY 1`);
    });
    let list = rows.map((r) => ({ proId: r.pro_id, qty: Number(r.num) }));
    if (ONLY.size) list = list.filter((r) => ONLY.has(r.proId));
    if (LIMIT) list = list.slice(0, LIMIT);
    const issues: string[][] = [];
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
              const lot = await tx.lot.upsert({ where: { proId_lotNo_expDate: { proId: r.proId, lotNo: 'UNKNOWN', expDate: UNKNOWN_EXP } }, create: { proId: r.proId, lotNo: 'UNKNOWN', expDate: UNKNOWN_EXP }, update: {} });
              await tx.stockMovement.create({ data: { type: 'opening', proId: r.proId, lotId: lot.id, locationId: loc.id, status: 'sellable', qtyBase: r.qty, refType: 'OPENING', refNo: REF, by: ACTOR } });
              await tx.stockBalance.upsert({
                where: { proId_lotId_locationId_status: { proId: r.proId, lotId: lot.id, locationId: loc.id, status: 'sellable' } },
                create: { proId: r.proId, lotId: lot.id, locationId: loc.id, status: 'sellable', qtyBase: r.qty },
                update: { qtyBase: { increment: r.qty } },
              });
              written++;
            }
            await audit(tx, ACTOR, 'STOCK', REF, `ยอดตั้งต้นจาก ${SCHEMA}.product_num`, { products: chunk.length, from: chunk[0].proId, to: chunk[chunk.length - 1].proId });
          },
          { timeout: 120_000 },
        );
      }
    }
    const total = todo.reduce((a, r) => a + r.qty, 0);
    console.log(`\nยอดตั้งต้น (${SCHEMA}.product_num ${rows.length} แถว, ที่เลือก ${list.length})`);
    console.log(`  ${APPLY ? 'ลงแล้ว' : 'จะลง'} ${APPLY ? written : todo.length} สินค้า (รวม ${total.toLocaleString()} หน่วยฐาน) · มียอดตั้งต้นแล้ว (ข้าม) ${list.filter((r) => done.has(r.proId)).length} · จำนวน ≤ 0 (ไม่ลง) ${zero} · ผิด ${issues.length}`);
    console.log(`  ลงที่คลัง MAIN จุดวาง UNASSIGNED ล็อต UNKNOWN · อ้างอิง ${REF}`);
    console.log('  ตัวอย่าง (หน่วยฐาน): ' + todo.slice(0, 8).map((r) => `${r.proId}=${r.qty}`).join(' · '));
    for (const i of issues.slice(0, 20)) console.log(`  ✗ ${i[1]}: ${i[2]}`);
    if (opt('report')) {
      writeFileSync(opt('report'), '﻿ชนิด,รหัส,รายละเอียด\n' + issues.map((i) => i.map((x) => `"${x.replace(/"/g, '""')}"`).join(',')).join('\n') + '\n');
      console.log(`รายงาน: ${opt('report')}`);
    }
  } finally {
    await src.$disconnect();
    await db.$disconnect();
  }
}

main().catch((e) => {
  console.error('หยุด:', e.message);
  process.exit(1);
});
