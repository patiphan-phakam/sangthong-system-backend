// นำเข้าครั้งเดียวก่อนเปิดส่งสินค้ากลับ core (VAL-0011) — จาก core (อ่านอย่างเดียว) → master-data
//
//   node dist/tools/import-shelf.js [--apply]
//   env: MASTER_DATABASE_URL (master_app) · CORE_DATABASE_URL (อ่านอย่างเดียว — transaction READ ONLY)
//
// 1) จุดวางขายหน้าร้าน: shelf + shelf_product → shelf_location (code = shelf_id, ชื่อจาก shelf ไม่มี = "จุด <code>", ลำดับ = level)
//    และผูกสินค้า (core_pro_id) → product.shelf_location_id / shelf_slot · สินค้าที่ตั้งจุดวางใน master แล้วไม่ทับ
// 2) บาร์โค้ดใน core product_barcode ที่ master ยังไม่มี (เช่น ecommerce เพิ่มหลังนำเข้าครั้งแรก) → เพิ่มให้หน่วยชื่อตรงกัน
//    unit_name เป็นตัวเลข = ตัวคูณของหน่วย · "0"/ว่าง = ไม่ระบุ → หน่วยเล็กสุด (Q-0239) · ซ้ำกับสินค้าอื่น / ไม่รู้หน่วย = ข้าม + รายงาน
//    (core ไม่ลบบาร์โค้ดที่ master ไม่รู้จัก — ที่ข้ามยังสแกนในหน้าตรวจบิลเดิมได้ แต่ POS/คลังหาไม่เจอจนกว่าจะผูกหน่วยเอง)
// ไม่ใส่ --apply = dry-run (สรุปอย่างเดียว)
import { PrismaClient } from '../../generated/prisma';
import { audit } from '../common/audit';
import { barcodeKind, normBarcode } from '../rules';

const APPLY = process.argv.includes('--apply');
const ACTOR = 'import:shelf';
const url = (n: string) => process.env[n] || (console.error(`ตั้ง ${n} ก่อน`), process.exit(2));

async function main() {
  const core = new PrismaClient({ datasources: { db: { url: url('CORE_DATABASE_URL') as string } } });
  const db = new PrismaClient({ datasources: { db: { url: url('MASTER_DATABASE_URL') as string } } });
  try {
    const src = await core.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      const q = (s: string) => tx.$queryRawUnsafe(s) as Promise<any[]>;
      return {
        shelves: await q(`SELECT shelf_id, name, level FROM public.shelf`),
        placed: await q(`SELECT pro_id, shelf_id, level FROM public.shelf_product WHERE coalesce(trim(shelf_id), '') <> ''`),
        barcodes: await q(`SELECT pro_id, trim(barcode) AS barcode, trim(unit_name) AS unit_name FROM public.product_barcode WHERE coalesce(trim(barcode), '') <> '' ORDER BY create_at NULLS LAST, id`),
      };
    }, { timeout: 300_000 });

    // ---- 1) จุดวาง
    const name = new Map(src.shelves.map((s: any) => [String(s.shelf_id).trim(), { name: String(s.name || '').trim(), level: Number(s.level) || 0 }]));
    const codes = [...new Set([...src.placed.map((p: any) => String(p.shelf_id).trim()), ...name.keys()])].sort();
    const have = new Map((await db.shelfLocation.findMany()).map((l) => [l.code, l]));
    const newLocs = codes.filter((c) => !have.has(c));
    const products = await db.product.findMany({ where: { coreProId: { not: null } }, select: { id: true, coreProId: true, shelfLocationId: true } });
    const byCore = new Map(products.map((p) => [p.coreProId!, p]));
    let placed = 0, keep = 0, noProduct = 0;
    if (APPLY) {
      for (const c of newLocs) {
        const s = name.get(c);
        const row = await db.shelfLocation.create({ data: { code: c, name: s?.name || `จุด ${c}`, sortOrder: s?.level ?? (Number(c) || 0) } });
        have.set(c, row);
      }
    }
    for (const sp of src.placed) {
      const p = byCore.get(String(sp.pro_id));
      if (!p) { noProduct++; continue; }
      if (p.shelfLocationId) { keep++; continue; }
      placed++;
      if (APPLY) {
        const loc = have.get(String(sp.shelf_id).trim())!;
        await db.$transaction(async (tx) => {
          await tx.product.update({ where: { id: p.id }, data: { shelfLocationId: loc.id, shelfSlot: Math.max(1, Number(sp.level) || 1) } });
          await audit(tx as any, ACTOR, 'PRODUCT', p.id, 'นำเข้าจุดวางขายจาก core', { shelf: loc.code });
        });
      }
    }
    console.log(`จุดวางขาย: ใน core ${codes.length} จุด · ${APPLY ? 'สร้าง' : 'จะสร้าง'} ${newLocs.length} · สินค้า ${APPLY ? 'ผูกแล้ว' : 'จะผูก'} ${placed} · ตั้งใน master แล้ว (ไม่ทับ) ${keep} · ไม่มีสินค้าใน master ${noProduct}`);

    // ---- 2) บาร์โค้ด
    const units = await db.productUnit.findMany({ where: { status: 'active', product: { coreProId: { not: null } } }, include: { uom: true, product: { select: { id: true, coreProId: true } } } });
    const unitOf = new Map(units.map((u) => [`${u.product.coreProId}|${String(u.label || u.uom.nameTh).trim()}`, u]));
    const unitsOf = new Map<string, typeof units>();
    for (const u of units) unitsOf.set(u.product.coreProId!, [...(unitsOf.get(u.product.coreProId!) || []), u]);
    const owner = new Map((await db.barcode.findMany({ where: { active: true }, select: { code: true, productUnitId: true } })).map((b) => [b.code, b.productUnitId]));
    let added = 0, same = 0;
    const issues: string[] = [];
    for (const b of src.barcodes) {
      const code = normBarcode(String(b.barcode));
      if (code.length < 4 || code.length > 64) { issues.push(`${b.pro_id} ${b.barcode}: ความยาวไม่ถูกต้อง`); continue; }
      const list = unitsOf.get(String(b.pro_id));
      if (!list) continue; // สินค้าไม่อยู่ใน master — นำเข้าสินค้าก่อน (import-core products)
      // unit_name ใน core: ชื่อหน่วย หรือ "ตัวเลข" = ตัวคูณของหน่วย (ข้อมูล ecommerce: "1" = หน่วยเล็กสุด) · "0"/ว่าง = ไม่ระบุ → ใช้ได้เฉพาะสินค้าหน่วยเดียว
      const un = String(b.unit_name ?? '').trim();
      const byFactor = /^[1-9][0-9]*$/.test(un) ? list.filter((u) => Number(u.factorToBase) === Number(un)) : [];
      // "0"/ว่าง ของสินค้าหลายหน่วย → หน่วยเล็กสุด (ผู้ให้โจทย์ตัดสิน 2026-12-16, Q-0239 / SRC-0083)
      const smallest = list.find((u) => u.isBase) || [...list].sort((x, y) => Number(x.factorToBase) - Number(y.factorToBase))[0];
      const unit = unitOf.get(`${b.pro_id}|${un}`) || (byFactor.length === 1 ? byFactor[0] : null) || (list.length === 1 ? list[0] : null) || (un === '0' || !un ? smallest : null);
      if (!unit) { issues.push(`${b.pro_id} ${code}: ${un === '0' || !un ? 'ไม่ระบุหน่วย (สินค้ามีหลายหน่วย)' : `ไม่มีหน่วย "${un}"`}`); continue; }
      const cur = owner.get(code);
      if (cur === unit.id) { same++; continue; }
      if (cur) { issues.push(`${b.pro_id} ${code}: ซ้ำกับสินค้า/หน่วยอื่นใน master`); continue; }
      added++;
      owner.set(code, unit.id);
      if (APPLY) {
        await db.$transaction(async (tx) => {
          const first = !(await tx.barcode.findFirst({ where: { productUnitId: unit.id, active: true } }));
          await tx.barcode.create({ data: { code, productUnitId: unit.id, kind: barcodeKind(code) as any, source: 'membersoft' as any, isPrimary: first, createdBy: ACTOR } });
          await audit(tx as any, ACTOR, 'BARCODE', code, 'นำเข้าบาร์โค้ดจาก core', { proId: b.pro_id }, ['PRODUCT', unit.product.id]);
        });
      }
    }
    console.log(`บาร์โค้ด core: ${src.barcodes.length} · มีใน master แล้ว ${same} · ${APPLY ? 'เพิ่มแล้ว' : 'จะเพิ่ม'} ${added} · ข้าม ${issues.length}`);
    issues.slice(0, 40).forEach((x) => console.log('  - ' + x));
    if (issues.length > 40) console.log(`  … อีก ${issues.length - 40}`);
    if (!APPLY) console.log('\n(dry-run — ใส่ --apply เพื่อเขียนจริง)');
  } finally {
    await core.$disconnect();
    await db.$disconnect();
  }
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
