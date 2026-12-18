// นำเข้าข้อมูลหลักครั้งแรกจาก core (ตาราง public เดิม) → master-data
//
//   node dist/tools/import-core.js <products|customers|all> [--apply] [ตัวเลือก]
//   (เครื่อง dev: npm run build ก่อน · บน server: docker run --rm --network host --env-file … sangthong-master-data:<tag> node dist/tools/import-core.js …)
//
// env: MASTER_DATABASE_URL (user master_app ?schema=master — เขียน)  ·  CORE_DATABASE_URL (DB ของ core — อ่านอย่างเดียว ใช้ transaction READ ONLY)
// ตัวเลือก:
//   --apply                 เขียนจริง (ไม่ใส่ = dry-run: ตรวจ + สรุป + ตัวอย่างราคา ไม่เขียนอะไร)
//   --only=<pro_id,…>       เฉพาะสินค้า/ลูกค้า (รหัส core / รหัส MemberSoft) ที่ระบุ — ไว้ลองทีละน้อย
//   --limit=<n>             แค่ n แถวแรก (เรียงตามรหัส)
//   --tax=VAT7              รหัสภาษีขายของสินค้าที่นำเข้า (core ไม่มีข้อมูลนี้) · --product-type=GENERAL
//   --customer-type=RETAIL  ประเภทลูกค้าเมื่อชื่อประเภทใน core ไม่ตรงกับ master · --default-level=P1 ระดับราคาเมื่อ core ไม่ระบุ
//   --report=<ไฟล์.csv>     เขียนรายการปัญหาทั้งหมดลงไฟล์ (หน้าจอแสดงแค่ 40 แถวแรก)
//   --schema=public         schema ต้นทางของตารางสินค้า (product, product_unit, product_price, product_barcode, product_type) — ลูกค้าอ่านจาก public เสมอ
//                           ecommerce: คัดลอกตาราง MySQL มาไว้ schema "ecom" ก่อน (หน่วยเฉพาะ is_enabled=1) แล้วใช้ --schema=ecom
//   --type-map=<ไฟล์.json>  จับคู่ประเภทสินค้าต้นทาง → รหัส product_type ของ master ทับตารางค่าเริ่ม (CORE_PRODUCT_TYPE ใน core-map) เช่น {"ของรางวัล": "GENERAL"}
//   --legacy-group=LEGACY_GROUP  เก็บประเภทเดิมเป็นหมวดสินค้า (ชุดหมวดรหัสนี้ สร้างให้ถ้ายังไม่มี) · none = ไม่สร้าง
//   --active-months=12      (VAL-0011 P-03) สินค้าที่ไม่มีบิลขายใน N เดือน และ stock ใน core ≤ 0 → นำเข้าเป็น inactive (ค้นประวัติได้) · 0 = ใช้งานทั้งหมด
//   --barcode-multi=skip    บาร์โค้ดของสินค้าหลายหน่วยที่ไม่ระบุชื่อหน่วยตรง: skip = ไม่นำเข้า (ลงรายงานให้ผูกเอง) · base = ผูกหน่วยเล็กสุด
//
// กติกา: รันซ้ำได้ — สินค้าที่มี core_pro_id อยู่แล้ว / ลูกค้าที่มี legacy_code อยู่แล้ว = ข้าม (ไม่ทับที่แก้ใน master)
//        ผิดเป็นรายตัว = ข้ามตัวนั้น (ตัวอื่นยังนำเข้า) และลงรายงาน · แต่ละตัวเขียนใน transaction ของตัวเอง + audit_log (ผู้ทำ "import:core")
//        ลูกค้าที่ไม่มี cus_id_membersoft ไม่นำเข้า (ไม่มีรหัสอ้างอิงกันซ้ำ — นับไว้ในสรุป)
import { randomUUID } from 'crypto';
import { readFileSync, writeFileSync } from 'fs';
import { PrismaClient } from '../../generated/prisma';
import { audit } from '../common/audit';
import { barcodeKind, internalEan13 } from '../rules';
import { nextCode } from '../support';
import { aliasesOf, categoryCode, saleModeOf, checkBarcode, CORE_CUSTOMER_TYPE, CORE_PRODUCT_TYPE, customerNames, LEGACY_PRICE_LEVEL, typeMap, isUuidLike, levelCode, normName, planUnits, PlannedUnit, safeSchema, unitPrices, validLatLng } from './core-map';

const ACTOR = 'import:core';
const [, , cmd = '', ...argv] = process.argv;
const opt = (k: string, d = '') => (argv.find((a) => a.startsWith(`--${k}=`)) || '').split('=').slice(1).join('=') || d;
const APPLY = argv.includes('--apply');
const ONLY = new Set(opt('only').split(',').map((s) => s.trim()).filter(Boolean));
const LIMIT = Number(opt('limit')) || 0;
const SRC = safeSchema(opt('schema', 'public'));
const BARCODE_MULTI = opt('barcode-multi', 'skip');
const ACTIVE_MONTHS = Number(opt('active-months', '12'));
if (!(ACTIVE_MONTHS >= 0 && ACTIVE_MONTHS <= 120)) throw new Error('--active-months ต้องเป็น 0–120');
if (!['skip', 'base'].includes(BARCODE_MULTI)) throw new Error('--barcode-multi ต้องเป็น skip หรือ base');
const TYPE_MAP = typeMap(CORE_PRODUCT_TYPE, opt('type-map') ? JSON.parse(readFileSync(opt('type-map'), 'utf8')) : undefined);
const LEGACY_GROUP = opt('legacy-group', 'LEGACY_GROUP');

type Issue = { kind: 'error' | 'warn'; entity: string; ref: string; msg: string };
const issues: Issue[] = [];
const err = (entity: string, ref: string, msg: string) => issues.push({ kind: 'error', entity, ref, msg });
const warn = (entity: string, ref: string, msg: string) => issues.push({ kind: 'warn', entity, ref, msg });

function urlOf(name: string) {
  const v = process.env[name];
  if (!v) {
    console.error(`ตั้ง ${name} ก่อน`);
    process.exit(2);
  }
  return v;
}

// อ่าน core ทั้งหมดใน transaction READ ONLY (DB ปฏิเสธการเขียนทุกชนิด)
async function readCore<T>(fn: (q: (sql: string) => Promise<any[]>) => Promise<T>): Promise<T> {
  const core = new PrismaClient({ datasources: { db: { url: urlOf('CORE_DATABASE_URL') } } });
  try {
    return await core.$transaction(
      async (tx) => {
        await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
        return fn((sql) => tx.$queryRawUnsafe(sql) as Promise<any[]>);
      },
      { timeout: 600_000, maxWait: 30_000 },
    );
  } finally {
    await core.$disconnect();
  }
}

const pick = <T extends Record<string, any>>(rows: T[], key: keyof T) => {
  let r = rows.sort((a, b) => String(a[key]).localeCompare(String(b[key])));
  if (ONLY.size) r = r.filter((x) => ONLY.has(String(x[key])) || ONLY.has(String(x.cus_id_membersoft ?? '')));
  return LIMIT ? r.slice(0, LIMIT) : r;
};
const groupBy = <T>(rows: T[], f: (x: T) => string) => rows.reduce((m, x) => m.set(f(x), [...(m.get(f(x)) || []), x]), new Map<string, T[]>());

// ---------------------------------------------------------------- สินค้า
async function products(db: PrismaClient) {
  const core = await readCore(async (q) => ({
    products: await q(`SELECT pro_id, name_thai, name_english, name_keyword, barcode, type_no, "group", coalesce(stock, 0)::float8 AS stock FROM ${SRC}.product`),
    // ขายใน N เดือน (บิลส่งของเดิม) — มีเฉพาะ schema public ของ core
    sold: ACTIVE_MONTHS && SRC === 'public'
      ? await q(`SELECT DISTINCT d.pro_id FROM public.bill_detail d JOIN public.bill b ON b.bill_id = d.bill_id WHERE coalesce(b.bill_date, b.create_at) >= now() - interval '${ACTIVE_MONTHS} months'`)
      : [],
    units: await q(`SELECT pro_id, unit_name, unit_num, unit_num_price FROM ${SRC}.product_unit ORDER BY pro_id, order_unit`),
    prices: await q(`SELECT pro_id, order_price, price::text AS price FROM ${SRC}.product_price`),
    barcodes: await q(`SELECT pro_id, barcode, unit_name FROM ${SRC}.product_barcode ORDER BY create_at NULLS LAST, id`),
    types: await q(`SELECT pro_type_no, name FROM ${SRC}.product_type`),
  }));
  const rows = pick(core.products, 'pro_id');
  const unitsBy = groupBy(core.units, (u: any) => u.pro_id);
  const pricesBy = groupBy(core.prices, (p: any) => p.pro_id);
  const barcodesBy = groupBy(core.barcodes, (b: any) => b.pro_id);
  const typeName = new Map(core.types.map((t: any) => [t.pro_type_no, normName(t.name)]));
  const sold = new Set(core.sold.map((r: any) => String(r.pro_id)));
  const isActive = (p: any) => !ACTIVE_MONTHS || SRC !== 'public' || sold.has(String(p.pro_id)) || Number(p.stock) > 0;
  let inactive = 0;

  const [uoms, levels, ptypes, tax, existing, activeBarcodes, setAuto, setPrefix] = await Promise.all([
    db.uom.findMany(),
    db.priceLevel.findMany(),
    db.productType.findMany(),
    db.taxCode.findUnique({ where: { code: opt('tax', 'VAT7') } }),
    db.product.findMany({ select: { coreProId: true, legacyCode: true } }),
    db.barcode.findMany({ where: { active: true }, select: { code: true } }),
    db.appSetting.findUnique({ where: { key: 'auto_barcode_on_create' } }),
    db.appSetting.findUnique({ where: { key: 'internal_barcode_prefix' } }),
  ]);
  if (!tax) throw new Error(`ไม่มีรหัสภาษี ${opt('tax', 'VAT7')} ใน master`);
  const defaultType = ptypes.find((t) => t.code === opt('product-type', 'GENERAL'));
  if (!defaultType) throw new Error(`ไม่มีประเภทสินค้า ${opt('product-type', 'GENERAL')} ใน master`);
  const uomByName = new Map(uoms.map((u) => [normName(u.nameTh), u]));
  const levelBy = new Map(levels.map((l) => [l.code, l]));
  const typeByName = new Map(ptypes.map((t) => [normName(t.nameTh), t]));
  const hasCore = new Set(existing.map((p) => p.coreProId).filter(Boolean));
  const hasLegacy = new Set(existing.map((p) => p.legacyCode).filter(Boolean));
  const usedBarcodes = new Map<string, string>(activeBarcodes.map((b) => [b.code, '(มีใน master แล้ว)']));
  const autoBarcode = setAuto ? setAuto.value !== false : true;
  const prefix = (setPrefix?.value as string) || '20';
  const unknownTypeCodes = new Set<string>(); // รหัสในตารางจับคู่ที่ master ไม่มี
  const groupCats = new Map<string, any>(); // ประเภทเดิม → หมวด (สร้างตอน --apply)
  const newUoms = new Map<string, number>(); // ชื่อหน่วยที่ยังไม่มีใน master → จำนวนสินค้าที่ใช้
  const missingLevels = new Set<string>();
  const typeCount = new Map<string, number>();
  const samples: string[] = [];
  let skipped = 0, created = 0, failed = 0, units = 0, prices = 0, barcodes = 0, generated = 0;

  for (const p of rows) {
    const ref = String(p.pro_id);
    if (hasCore.has(ref)) { skipped++; continue; }
    const bad: string[] = [];
    if (ref.length > 30) bad.push(`pro_id "${ref}" ยาวเกิน 30 ตัวอักษร (เป็น uuid ที่สร้างใน Admin?) — เพิ่มในเมนู ข้อมูลหลัก เอง`);
    const nameTh = normName(p.name_thai).slice(0, 250);
    if (!nameTh) bad.push('ไม่มีชื่อไทย');
    const legacy = !isUuidLike(ref) && ref.length <= 30 ? ref : null;
    if (legacy && hasLegacy.has(legacy)) bad.push(`รหัส MemberSoft ${legacy} มีอยู่แล้วใน master (สินค้าที่ไม่ได้มาจาก core)`);
    const plan = planUnits((unitsBy.get(ref) || []).map((u: any) => ({ unitName: u.unit_name, unitNum: Number(u.unit_num), unitNumPrice: u.unit_num_price === null ? null : Number(u.unit_num_price) })));
    bad.push(...plan.errors);
    if (bad.length) { bad.forEach((m) => err('สินค้า', ref, m)); failed++; continue; }
    for (const u of plan.units) if (!uomByName.has(u.name)) newUoms.set(u.name, (newUoms.get(u.name) || 0) + 1);
    const cType = typeName.get(p.type_no) || '';
    const mapped = TYPE_MAP.get(cType);
    if (mapped && !ptypes.some((t) => t.code === mapped)) unknownTypeCodes.add(mapped);
    const pType = ptypes.find((t) => t.code === mapped) || typeByName.get(cType) || defaultType;
    typeCount.set(`${cType || '(ไม่มี)'} → ${pType.code}`, (typeCount.get(`${cType || '(ไม่มี)'} → ${pType.code}`) || 0) + 1);

    // ราคา: ระดับ × หน่วย
    const planned: { level: string; seq: number; price: number }[] = [];
    for (const pr of pricesBy.get(ref) || []) {
      const lv = levelCode(pr.order_price);
      const price = Number(pr.price);
      if (!lv) { warn('สินค้า', ref, `ระดับราคา ${pr.order_price} แปลงไม่ได้ — ข้าม`); continue; }
      if (!levelBy.has(lv)) { missingLevels.add(lv); warn('สินค้า', ref, `ไม่มีระดับราคา ${lv} ใน master — ข้ามราคานี้`); continue; }
      if (!(price > 0)) { warn('สินค้า', ref, `ราคา ${lv} = ${pr.price} — ข้าม`); continue; }
      const r = unitPrices(price, plan.units);
      if (r.warning) warn('สินค้า', ref, `${lv}: ${r.warning}`);
      for (const x of r.prices) planned.push({ level: lv, ...x });
    }
    if (!planned.length) warn('สินค้า', ref, 'ไม่มีราคาขาย — ตั้งเป็น "ของแถมเท่านั้น" (ขายปกติต้องตั้งราคาก่อน)');

    // บาร์โค้ด: product_barcode (มีหน่วย) ก่อน แล้ว product.barcode → หน่วยฐาน; ซ้ำกับตัวที่มีแล้ว = ข้าม
    const claims: { seq: number; code: string }[] = [];
    const claim = (raw: unknown, unitName: string | null) => {
      const c = checkBarcode(raw);
      if (!c.code) { if (c.why !== 'ว่าง') warn('สินค้า', ref, `บาร์โค้ด ${c.why} — ข้าม`); return; }
      // ชื่อหน่วยตรงกับหน่วยของสินค้า = หน่วยนั้น · ไม่ระบุ/ไม่ตรง (ecommerce เก็บเป็นตัวเลขที่ยังไม่รู้ความหมาย) = สินค้าหน่วยเดียวผูกหน่วยนั้น,
      // หลายหน่วยตาม --barcode-multi (ค่าเริ่ม skip — ยังไม่รู้ว่าเป็นบาร์โค้ดของหน่วยไหน)
      const named = unitName === null ? undefined : plan.units.find((u) => u.name === normName(unitName));
      const unit = named ?? (plan.units.length === 1 || BARCODE_MULTI === 'base' ? plan.units[0] : undefined);
      if (!unit) { warn('สินค้า', ref, `บาร์โค้ด ${c.code} ไม่รู้ว่าเป็นของหน่วยไหน (${plan.units.map((u) => u.name).join('/')}) — ข้าม ผูกเองที่หน้าสินค้า`); return; }
      if (claims.some((x) => x.code === c.code)) return;
      const owner = usedBarcodes.get(c.code);
      if (owner) { warn('สินค้า', ref, `บาร์โค้ด ${c.code} ซ้ำกับ ${owner} — ข้าม`); return; }
      usedBarcodes.set(c.code, ref);
      claims.push({ seq: unit.seq, code: c.code });
    };
    for (const b of barcodesBy.get(ref) || []) claim(b.barcode, b.unit_name);
    claim(p.barcode, null);

    if (samples.length < 8 && plan.units.length > 1 && planned.length)
      samples.push(`${ref} ${nameTh}\n` + plan.units.map((u) => `    ${u.name} ×${u.factor}: ` + planned.filter((x) => x.seq === u.seq).map((x) => `${x.level} ${x.price}`).join(' · ')).join('\n'));

    units += plan.units.length;
    prices += planned.length;
    barcodes += claims.length;
    if (autoBarcode) generated += plan.units.filter((u) => !claims.some((c) => c.seq === u.seq)).length;
    if (!isActive(p)) inactive++;
    if (!APPLY) { created++; continue; }

    try {
      await db.$transaction(async (tx: any) => {
        const uomIds: Record<string, string> = {};
        for (const u of plan.units) uomIds[u.name] = (uomByName.get(u.name) || (await ensureUom(tx, u.name, uomByName))).id;
        const code = await nextCode(tx, 'PRODUCT');
        const product = await tx.product.create({
          data: {
            code, legacyCode: legacy, coreProId: ref, nameTh,
            status: isActive(p) ? 'active' : 'inactive',
            nameEn: normName(p.name_english).slice(0, 250) || null,
            productTypeId: pType.id, salesTaxCodeId: tax.id,
            // ไม่มีราคาทุกระดับ = ของแถม → ของแถมเท่านั้น · ประเภทของรางวัล → ไม่ขาย (spec sales-promo 4B)
            saleMode: saleModeOf(cType, planned.length > 0),
            extra: { importedFrom: SRC === 'public' ? 'core' : SRC, coreType: cType || null, coreGroup: normName(p.group) || null, ...(planned.length ? {} : { noPrice: true }) },
            createdBy: ACTOR, updatedBy: ACTOR,
          },
        });
        const ids: Record<number, string> = {};
        for (const u of plan.units as PlannedUnit[]) {
          const row = await tx.productUnit.create({
            data: { productId: product.id, uomId: uomIds[u.name], unitSeq: u.seq, isBase: u.seq === 1, containsQty: u.containsQty, containsUnitId: u.containsSeq ? ids[u.containsSeq] : null, factorToBase: u.factor, sortOrder: u.seq },
          });
          ids[u.seq] = row.id;
        }
        for (const c of claims)
          await tx.barcode.create({ data: { code: c.code, productUnitId: ids[c.seq], kind: barcodeKind(c.code), source: 'membersoft', isPrimary: !claims.some((x) => x.seq === c.seq && claims.indexOf(x) < claims.indexOf(c)), createdBy: ACTOR } });
        if (autoBarcode)
          for (const u of plan.units)
            if (!claims.some((c) => c.seq === u.seq))
              await tx.barcode.create({ data: { code: internalEan13(prefix, code, u.seq), productUnitId: ids[u.seq], kind: 'internal', source: 'generated', isPrimary: true, createdBy: ACTOR } });
        for (const x of planned)
          await tx.productPrice.create({ data: { productUnitId: ids[x.seq], priceLevelId: levelBy.get(x.level)!.id, minQty: 1, price: x.price, reason: 'นำเข้าจาก core', createdBy: ACTOR } });
        for (const a of aliasesOf(p.name_keyword, [p.name_thai, p.name_english])) await tx.productAlias.create({ data: { productId: product.id, alias: a, kind: 'synonym' } });
        if (LEGACY_GROUP !== 'none' && cType) {
          const cat = await legacyCategory(tx, String(p.type_no ?? ''), cType, groupCats);
          await tx.productCategory.create({ data: { productId: product.id, categoryId: cat.id, categoryTypeId: cat.categoryTypeId, isPrimary: true } });
        }
        await audit(tx, ACTOR, 'PRODUCT', product.id, `นำเข้าจาก core ${ref}`, { coreProId: ref, units: plan.units.map((u) => `${u.name}×${u.factor}`), prices: planned.length, barcodes: claims.map((c) => c.code) });
      }, { timeout: 60_000 });
      created++;
    } catch (e) {
      groupCats.clear(); // หมวดที่สร้างใน transaction ที่ยกเลิกไม่มีจริง
      err('สินค้า', ref, `บันทึกไม่สำเร็จ: ${(e as Error).message.split('\n').slice(-1)[0]}`);
      failed++;
    }
  }

  console.log(`\nสินค้า (${SRC === 'public' ? 'core' : SRC} ${core.products.length} ตัว, ที่เลือก ${rows.length})`);
  console.log(`  ${APPLY ? 'นำเข้าแล้ว' : 'จะนำเข้า'} ${created} · มีใน master แล้ว (ข้าม) ${skipped} · ผิด (ข้าม) ${failed}`);
  if (ACTIVE_MONTHS && SRC === 'public') console.log(`  ไม่มีขายใน ${ACTIVE_MONTHS} เดือนและไม่มีสต๊อก → ${APPLY ? 'นำเข้าเป็น' : 'จะเป็น'} inactive ${inactive}`);
  console.log(`  หน่วย ${units} · ราคา ${prices} แถว · บาร์โค้ดจาก core ${barcodes} · บาร์โค้ดภายในที่ออกให้ ${generated}`);
  if (newUoms.size) console.log(`  หน่วยที่ยังไม่มีใน master (${APPLY ? 'สร้างแล้ว' : 'จะสร้างให้'} รหัส IMPxxx — แก้ชื่อ/รวมทีหลังได้ที่ข้อมูลอ้างอิง): ` + [...newUoms].sort((a, b) => b[1] - a[1]).map(([n, c]) => `${n}(${c})`).join(', '));
  if (unknownTypeCodes.size) console.log(`  ⚠️ ตารางจับคู่ประเภทอ้างรหัสที่ master ไม่มี: ${[...unknownTypeCodes].join(', ')} — สินค้าเหล่านั้นใช้ค่าเริ่มแทน (เพิ่มที่ข้อมูลอ้างอิง → ประเภทสินค้า)`);
  if (LEGACY_GROUP !== 'none') console.log(`  ประเภทเดิมเก็บเป็นหมวดชุด ${LEGACY_GROUP} ("กลุ่มสินค้าเดิม") — ${APPLY ? `หมวดที่ใช้ ${groupCats.size}` : 'สร้างตอน --apply'}`);
  if (missingLevels.size) console.log(`  ⚠️ ระดับราคาที่ไม่มีใน master: ${[...missingLevels].join(', ')} — เพิ่มที่ข้อมูลอ้างอิง → ระดับราคา ก่อน --apply`);
  console.log('  ประเภทสินค้า (core → master): ' + [...typeCount].map(([k, c]) => `${k} ${c}`).join(' · '));
  if (samples.length) console.log('\n  ตัวอย่างราคาต่อหน่วยที่คิดได้ (ให้คนที่รู้ราคาตรวจก่อน --apply):\n  ' + samples.join('\n  '));
}

// ประเภทเดิม → หมวดในชุด LEGACY_GROUP "กลุ่มสินค้าเดิม" (สร้างชุด/หมวดให้ถ้ายังไม่มี — แก้ชื่อ/ย้าย/ปิดทีหลังที่หน้าหมวด)
async function legacyCategory(tx: any, typeNo: string, name: string, cache: Map<string, any>) {
  const code = categoryCode(typeNo, name);
  if (cache.has(code)) return cache.get(code);
  await tx.$executeRawUnsafe('LOCK TABLE "category" IN SHARE ROW EXCLUSIVE MODE');
  let ct = await tx.categoryType.findUnique({ where: { code: LEGACY_GROUP } });
  if (!ct) {
    ct = await tx.categoryType.create({ data: { code: LEGACY_GROUP, nameTh: 'กลุ่มสินค้าเดิม (MemberSoft/ecommerce)', allowMultiple: false, sort: 90 } });
    await audit(tx, ACTOR, 'REF', ct.id, 'เพิ่มชุดหมวด กลุ่มสินค้าเดิม (นำเข้า)');
  }
  let cat = await tx.category.findUnique({ where: { categoryTypeId_code: { categoryTypeId: ct.id, code } } });
  if (!cat) {
    const id = randomUUID();
    cat = await tx.category.create({ data: { id, categoryTypeId: ct.id, code, nameTh: name.slice(0, 150), path: `/${id}/`, depth: 0 } });
    await audit(tx, ACTOR, 'REF', cat.id, `เพิ่มหมวด ${name} (กลุ่มสินค้าเดิม)`);
  }
  cache.set(code, cat);
  return cat;
}

// หน่วยชื่อใหม่ → สร้าง uom รหัส IMP001… (ล็อกตาราง uom กันรันซ้อน)
async function ensureUom(tx: any, name: string, cache: Map<string, any>) {
  await tx.$executeRawUnsafe('LOCK TABLE "uom" IN SHARE ROW EXCLUSIVE MODE');
  const same = await tx.uom.findFirst({ where: { nameTh: name } });
  if (same) return cache.set(name, same).get(name);
  const last = await tx.uom.findMany({ where: { code: { startsWith: 'IMP' } }, select: { code: true } });
  const n = Math.max(0, ...last.map((u: any) => Number(u.code.slice(3)) || 0)) + 1;
  const u = await tx.uom.create({ data: { code: `IMP${String(n).padStart(3, '0')}`, nameTh: name.slice(0, 60) } });
  await audit(tx, ACTOR, 'REF', u.id, `เพิ่มหน่วย ${name} (นำเข้าจาก core)`);
  cache.set(name, u);
  return u;
}

// ---------------------------------------------------------------- ลูกค้า
async function customers(db: PrismaClient) {
  const core = await readCore(async (q) => ({
    customers: await q(`SELECT cus_id, cus_id_membersoft, cus_type_no, cus_price_no, title_name, first_name, last_name, store_name, address, address2, phone, email, line_id, latitude, longitude FROM public.customer`),
    levels: await q(`SELECT price_no, price_key FROM public.customers_price`),
    types: await q(`SELECT type_no, name FROM public.customers_type`),
  }));
  const all = pick(core.customers, 'cus_id_membersoft');
  const noLegacy = all.filter((c) => !normName(c.cus_id_membersoft)).length;
  const rows = all.filter((c) => normName(c.cus_id_membersoft));
  const levelKey = new Map(core.levels.map((l: any) => [l.price_no, l.price_key]));
  const typeName = new Map(core.types.map((t: any) => [t.type_no, normName(t.name)]));
  const [levels, ctypes, existing] = await Promise.all([db.priceLevel.findMany(), db.customerType.findMany(), db.customer.findMany({ select: { legacyCode: true } })]);
  const levelBy = new Map(levels.map((l) => [l.code, l]));
  const typeByName = new Map(ctypes.map((t) => [normName(t.name), t]));
  const defType = ctypes.find((t) => t.code === opt('customer-type', 'RETAIL'));
  const defLevel = levelBy.get(opt('default-level', 'P1'));
  if (!defType || !defLevel) throw new Error('ไม่มีประเภทลูกค้า/ระดับราคาเริ่มต้นใน master');
  const has = new Set(existing.map((c) => c.legacyCode).filter(Boolean));
  const seen = new Set<string>();
  const typeCount = new Map<string, number>();
  const levelCount = new Map<string, number>();
  let skipped = 0, created = 0, failed = 0, withPin = 0;

  for (const c of rows) {
    const ref = normName(c.cus_id_membersoft);
    if (has.has(ref)) { skipped++; continue; }
    const bad: string[] = [];
    if (ref.length > 30) bad.push(`รหัส MemberSoft "${ref}" ยาวเกิน 30`);
    if (seen.has(ref)) bad.push(`รหัส MemberSoft ${ref} ซ้ำใน core (cus_id ${c.cus_id})`);
    seen.add(ref);
    const n = customerNames({ titleName: c.title_name, firstName: c.first_name, lastName: c.last_name, storeName: c.store_name });
    if (!n.display) bad.push('ไม่มีชื่อ/ชื่อร้าน');
    if (bad.length) { bad.forEach((m) => err('ลูกค้า', ref, m)); failed++; continue; }
    const cType = typeName.get(c.cus_type_no) || '';
    const type = ctypes.find((t) => t.code === CORE_CUSTOMER_TYPE[cType]) || typeByName.get(cType) || defType;
    typeCount.set(`${cType || '(ไม่มี)'} → ${type.code}`, (typeCount.get(`${cType || '(ไม่มี)'} → ${type.code}`) || 0) + 1);
    const lvCode = levelCode(levelKey.get(c.cus_price_no)) ?? LEGACY_PRICE_LEVEL[normName(c.cus_price_no)] ?? null;
    let level = lvCode ? levelBy.get(lvCode) : undefined;
    if (!level) {
      if (c.cus_price_no) warn('ลูกค้า', ref, `ระดับราคา ${c.cus_price_no} (${lvCode ?? 'แปลงไม่ได้'}) ไม่มีใน master → ใช้ ${defLevel.code}`);
      level = defLevel;
    }
    levelCount.set(level.code, (levelCount.get(level.code) || 0) + 1);
    const pin = validLatLng(c.latitude, c.longitude);
    if (pin) withPin++;
    const line1 = normName(c.address).slice(0, 250);
    if (!APPLY) { created++; continue; }
    try {
      await db.$transaction(async (tx: any) => {
        const party = await tx.party.create({ data: { kind: n.kind, legalName: n.display } });
        if (line1 || pin)
          await tx.partyAddress.create({ data: { partyId: party.id, kind: 'shipping', line1: line1 || '(ไม่มีที่อยู่ใน core)', line2: normName(c.address2).slice(0, 250) || null, lat: pin?.lat, lng: pin?.lng, geoSource: pin ? 'manual' : null, isDefault: true } });
        const phone = normName(c.phone).slice(0, 30);
        const email = normName(c.email).slice(0, 150);
        const lineId = normName(c.line_id).slice(0, 80);
        if (phone || email || lineId) await tx.partyContact.create({ data: { partyId: party.id, name: (n.person || n.display).slice(0, 150), phone: phone || null, email: email || null, lineId: lineId || null } });
        const code = await nextCode(tx, 'CUSTOMER');
        const cus = await tx.customer.create({ data: { partyId: party.id, code, legacyCode: ref, displayName: n.display, customerTypeId: type.id, priceLevelId: level!.id, note: `นำเข้าจาก core (cus_id ${c.cus_id})`.slice(0, 500) } });
        await audit(tx, ACTOR, 'CUSTOMER', cus.id, `นำเข้าจาก core ${ref}`, { coreCusId: c.cus_id, priceLevel: level!.code, type: type.code, pin: !!pin });
      }, { timeout: 60_000 });
      created++;
    } catch (e) {
      err('ลูกค้า', ref, `บันทึกไม่สำเร็จ: ${(e as Error).message.split('\n').slice(-1)[0]}`);
      failed++;
    }
  }
  console.log(`\nลูกค้า (core ${core.customers.length} ราย, ที่เลือก ${all.length})`);
  console.log(`  ${APPLY ? 'นำเข้าแล้ว' : 'จะนำเข้า'} ${created} · มีใน master แล้ว (ข้าม) ${skipped} · ผิด (ข้าม) ${failed} · ไม่มีรหัส MemberSoft (ไม่นำเข้า) ${noLegacy}`);
  console.log(`  มีพิกัด ${withPin} · ระดับราคา: ` + [...levelCount].map(([k, v]) => `${k} ${v}`).join(' · '));
  console.log('  ประเภทลูกค้า (core → master): ' + [...typeCount].map(([k, v]) => `${k} ${v}`).join(' · '));
}

async function main() {
  if (!['products', 'customers', 'all'].includes(cmd)) {
    console.error('ใช้: node dist/tools/import-core.js <products|customers|all> [--apply] [--only=…] [--limit=n] [--tax=VAT7] [--product-type=GENERAL] [--customer-type=RETAIL] [--default-level=P1] [--report=ไฟล์.csv]');
    process.exit(2);
  }
  const url = urlOf('MASTER_DATABASE_URL');
  if (new URL(url).searchParams.get('schema') !== 'master') throw new Error('MASTER_DATABASE_URL ต้องลงท้าย ?schema=master');
  const db = new PrismaClient({ datasources: { db: { url } } });
  console.log(APPLY ? '▶ นำเข้าจริง (--apply)' : '▶ dry-run — ตรวจอย่างเดียว ไม่เขียนอะไร (ใส่ --apply เพื่อนำเข้าจริง)');
  try {
    if (cmd !== 'customers') await products(db);
    if (cmd !== 'products') await customers(db);
  } finally {
    await db.$disconnect();
  }
  const errors = issues.filter((i) => i.kind === 'error');
  const warns = issues.filter((i) => i.kind === 'warn');
  console.log(`\nปัญหา: ผิด ${errors.length} · เตือน ${warns.length}`);
  for (const i of [...errors, ...warns].slice(0, 40)) console.log(`  ${i.kind === 'error' ? '✗' : '!'} ${i.entity} ${i.ref}: ${i.msg}`);
  if (issues.length > 40) console.log(`  … อีก ${issues.length - 40} รายการ${opt('report') ? '' : ' — ใส่ --report=ไฟล์.csv เพื่อดูทั้งหมด'}`);
  if (opt('report')) {
    const q = (s: string) => `"${String(s).replace(/"/g, '""')}"`;
    writeFileSync(opt('report'), '﻿ชนิด,เรื่อง,รหัส,รายละเอียด\n' + issues.map((i) => [i.kind === 'error' ? 'ผิด' : 'เตือน', i.entity, i.ref, i.msg].map(q).join(',')).join('\n') + '\n');
    console.log(`รายงานเต็ม: ${opt('report')}`);
  }
}

main().catch((e) => {
  console.error('หยุด:', e.message);
  process.exit(1);
});
