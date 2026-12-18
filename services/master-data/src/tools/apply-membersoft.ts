// เขียนข้อมูล MemberSoft (.DBF) ลงข้อมูลหลัก — เรียกจาก import-membersoft.ts เมื่อใส่ --apply (SRC-0090)
//
// กฎ (ผู้ใช้ตัดสิน 2026-12-16 SRC-0090): ใช้ค่า MemberSoft ทับข้อมูลหลัก — ชื่อ หน่วย บาร์โค้ด ราคา สถานะ การขาย ระดับราคา/ประเภทลูกค้า
//   ยกเว้น: ชื่อต่างจนอาจเป็นคนละสินค้า (nameSimilarity < NAME_RISK) → ไม่ทับชื่อ จนกว่าร้านเลือก "เดียวกัน" (--name-decisions=ไฟล์.csv)
//           ชื่อว่างใน MemberSoft → ไม่ทับ · บาร์โค้ดที่ผูกกับสินค้าอื่นอยู่ → ไม่ย้าย (ลงรายงาน)
//   ราคา: ทับเฉพาะระดับที่ MemberSoft มีราคา > 0 ที่หน่วยราคา (UNIT_SA) — ราคาหน่วยอื่น/ระดับอื่นที่มีอยู่ไม่แตะ
//   หน่วย: เพิ่มหน่วยที่ขาด (ส่วนใหญ่ "ลัง"), ชื่อไม่ตรง → ตั้ง label, หน่วยในข้อมูลหลักที่ MemberSoft ไม่มี → ปิด (inactive) + ปิดบาร์โค้ดของมัน
//   ทุกตัวที่เปลี่ยน → core_sync (ส่งกลับ core เมื่อ CORE_SYNC_ENABLED) + audit_log ผู้ทำ import:membersoft
// 1 สินค้า/ลูกค้า/ผู้ขาย = 1 transaction · ผิดรายตัว = ข้ามตัวนั้น · รันซ้ำได้ (ค่าตรงแล้ว = ไม่เปลี่ยน)
// ยังไม่ทำ: สต๊อกตั้งต้น (inventory), ยอดค้าง AP/AR (finance), วงเงินลูกค้า — รอคำตอบ VPACK-012
import { PrismaClient } from '../../generated/prisma';
import { audit } from '../common/audit';
import { barcodeKind, internalEan13 } from '../rules';
import { nextCode } from '../support';
import { CORE_PRODUCT_TYPE, normName, typeMap } from './core-map';
import {
  isCancelled, matchKey, msBarcodes, msBranch, MS_CUSTOMER_TYPE, msPriceLevel, msPrices, MsProduct, msSaleMode, msTaxId, msUnits, MsUnit,
  NAME_RISK, nameSimilarity, round4, sameName,
} from './membersoft-map';
import { DbfRow } from './dbf';

const ACTOR = 'import:membersoft';
const s = (v: unknown) => normName(v);
const n = (v: unknown) => Number(v ?? 0) || 0;

export interface ApplyOptions {
  cancelled: 'inactive' | 'skip';
  nameDecisions: Map<string, 'same' | 'different'>; // รหัส MemberSoft → ร้านเลือก (แผ่น 1 ของ Excel)
  types: Map<string, string>; // MPROD_TY ID → ชื่อ
  customerType: string; // REGION ที่ไม่มีในตาราง (01 ขายส่ง website) สำหรับลูกค้าใหม่
}
export interface ApplyResult { counts: Record<string, number>; issues: string[][] }

const LEGACY_GROUP = 'LEGACY_GROUP';
const TYPE_MAP = typeMap(CORE_PRODUCT_TYPE);
const eq = (a: unknown, b: unknown) => Math.abs(Number(a) - Number(b)) < 0.00005;

export async function applyMembersoft(db: PrismaClient, prods: MsProduct[], custs: DbfRow[], vends: DbfRow[], o: ApplyOptions): Promise<ApplyResult> {
  const counts: Record<string, number> = {};
  const issues: string[][] = [];
  const inc = (k: string) => (counts[k] = (counts[k] || 0) + 1);
  const issue = (kind: string, ref: string, msg: string) => issues.push([kind, ref, msg]);

  const [uoms, levels, ptypes, ctypes, tax, setPrefix, setAuto, legacyType] = await Promise.all([
    db.uom.findMany(),
    db.priceLevel.findMany(),
    db.productType.findMany(),
    db.customerType.findMany(),
    db.taxCode.findUnique({ where: { code: 'VAT7' } }),
    db.appSetting.findUnique({ where: { key: 'internal_barcode_prefix' } }),
    db.appSetting.findUnique({ where: { key: 'auto_barcode_on_create' } }),
    db.categoryType.findUnique({ where: { code: LEGACY_GROUP } }),
  ]);
  if (!tax) throw new Error('ไม่มีรหัสภาษี VAT7 ในข้อมูลหลัก');
  const defaultPType = ptypes.find((t) => t.code === 'GENERAL') ?? ptypes[0];
  const uomByName = new Map(uoms.map((u) => [s(u.nameTh), u]));
  const levelBy = new Map(levels.map((l) => [l.code, l]));
  const ctypeBy = new Map(ctypes.map((t) => [t.code, t]));
  const prefix = (setPrefix?.value as string) || '20';
  const autoBarcode = setAuto ? setAuto.value !== false : true;
  const legacyCats = legacyType ? new Map((await db.category.findMany({ where: { categoryTypeId: legacyType.id } })).map((c) => [c.code, c])) : new Map();

  // หน่วยชื่อใหม่ → uom รหัส IMPxxx (เหมือน import-core)
  const ensureUom = async (tx: any, name: string) => {
    const hit = uomByName.get(name);
    if (hit) return hit;
    await tx.$executeRawUnsafe('LOCK TABLE "uom" IN SHARE ROW EXCLUSIVE MODE');
    const same = await tx.uom.findFirst({ where: { nameTh: name } });
    if (same) return uomByName.set(name, same).get(name)!;
    const last = await tx.uom.findMany({ where: { code: { startsWith: 'IMP' } }, select: { code: true } });
    const no = Math.max(0, ...last.map((u: any) => Number(u.code.slice(3)) || 0)) + 1;
    const u = await tx.uom.create({ data: { code: `IMP${String(no).padStart(3, '0')}`, nameTh: name.slice(0, 60) } });
    await audit(tx, ACTOR, 'REF', u.id, `เพิ่มหน่วย ${name} (นำเข้าจาก MemberSoft)`);
    uomByName.set(name, u);
    return u;
  };
  const touch = (tx: any, productId: string) => tx.coreSync.upsert({ where: { productId }, create: { productId }, update: { queuedAt: new Date(), attempts: 0 } });

  // ---------------------------------------------------------------- สินค้า
  const masterProducts = await db.product.findMany({ where: { deletedAt: null }, select: { id: true, legacyCode: true, coreProId: true } });
  const byKey = new Map<string, string>();
  for (const p of masterProducts) for (const k of [p.legacyCode, p.coreProId]) if (k && !byKey.has(matchKey(k))) byKey.set(matchKey(k), p.id);
  const usedLegacy = new Set(masterProducts.map((p) => p.legacyCode).filter(Boolean));
  const usedCore = new Set(masterProducts.map((p) => p.coreProId).filter(Boolean));

  for (const p of prods) {
    const id = s(p.ID);
    if (!id) continue;
    const cancelled = isCancelled(p.NAME);
    if (cancelled && o.cancelled === 'skip') {
      inc('สินค้า ข้าม (ยกเลิก)');
      continue;
    }
    const u = msUnits(p);
    if (u.errors.length || !u.units.length) {
      u.errors.forEach((e) => issue('สินค้า', id, `ไม่นำเข้า: ${e}`));
      inc('สินค้า ผิด (ข้าม)');
      continue;
    }
    const pr = msPrices(p, u.units);
    const bc = msBarcodes(p, u.units);
    const mode0 = msSaleMode(p.NAME, p.TYPE_1);
    const saleMode = mode0 === 'normal' && !pr.prices.length ? 'freebie_only' : mode0;
    const status = cancelled ? 'inactive' : 'active';
    const masterId = byKey.get(matchKey(id));
    try {
      if (masterId) {
        const changed = await db.$transaction((tx) => updateProduct(tx as any, masterId), { timeout: 60_000 });
        inc(changed.length ? 'สินค้า แก้' : 'สินค้า ตรงแล้ว');
      } else {
        if (!s(p.NAME)) {
          issue('สินค้า', id, 'ไม่มีชื่อ — ไม่สร้าง');
          inc('สินค้า ผิด (ข้าม)');
          continue;
        }
        await db.$transaction((tx) => createProduct(tx as any), { timeout: 60_000 });
        inc('สินค้า สร้างใหม่');
      }
    } catch (e) {
      issue('สินค้า', id, `บันทึกไม่สำเร็จ: ${(e as Error).message.split('\n').slice(-1)[0]}`);
      inc('สินค้า ผิด (ข้าม)');
    }

    async function updateProduct(tx: any, productId: string): Promise<string[]> {
      const m = await tx.product.findUnique({
        where: { id: productId },
        include: { units: { include: { uom: true, barcodes: { where: { active: true } }, prices: { where: { minQty: 1, OR: [{ effectiveTo: null }, { effectiveTo: { gt: new Date() } }] } } } } },
      });
      const ch: string[] = [];
      const data: any = {};
      const name = s(p.NAME).slice(0, 250);
      if (name && !sameName(name, m.nameTh)) {
        const risky = nameSimilarity(name, m.nameTh) < NAME_RISK;
        const d = o.nameDecisions.get(id);
        if (!risky || d === 'same') {
          data.nameTh = name;
          ch.push(`ชื่อ "${m.nameTh}" → "${name}"`);
        } else issue('สินค้า', id, d === 'different' ? `ร้านเลือก "คนละสินค้า" — ยังไม่แยก (ไม่ทับชื่อ "${m.nameTh}")` : `ชื่อต่างมาก ("${m.nameTh}") — ไม่ทับ รอร้านเลือก`);
      }
      const en = s(p.ENG_NAME).slice(0, 250);
      if (en && en !== (m.nameEn ?? '')) {
        data.nameEn = en;
        ch.push('ชื่ออังกฤษ');
      }
      if (m.status !== status) {
        data.status = status;
        ch.push(`สถานะ ${m.status} → ${status}`);
      }
      if (m.saleMode !== saleMode) {
        data.saleMode = saleMode;
        ch.push(`การขาย ${m.saleMode} → ${saleMode}`);
      }

      // หน่วย
      const units = [...m.units].sort((a: any, b: any) => Number(a.factorToBase) - Number(b.factorToBase));
      const unitOf = new Map<number, any>(); // ตัวคูณ → หน่วย (active)
      for (const x of units) if (x.status === 'active') unitOf.set(round4(Number(x.factorToBase)), x);
      let seq = Math.max(0, ...units.map((x: any) => x.unitSeq));
      for (const mu of u.units) {
        const hit = unitOf.get(mu.factor);
        if (hit) {
          const shown = s(hit.label) || s(hit.uom.nameTh);
          if (shown !== mu.name) {
            await tx.productUnit.update({ where: { id: hit.id }, data: { label: s(hit.uom.nameTh) === mu.name ? null : mu.name.slice(0, 60), version: { increment: 1 } } });
            ch.push(`ชื่อหน่วย ${shown} → ${mu.name}`);
          }
          continue;
        }
        const old = units.find((x: any) => x.status !== 'active' && eq(x.factorToBase, mu.factor));
        if (old) {
          await tx.productUnit.update({ where: { id: old.id }, data: { status: 'active', label: s(old.uom.nameTh) === mu.name ? null : mu.name.slice(0, 60), version: { increment: 1 } } });
          unitOf.set(mu.factor, old);
          ch.push(`เปิดหน่วย ${mu.name} = ${mu.factor}`);
          continue;
        }
        const uom = await ensureUom(tx, mu.name);
        const sameUom = units.find((x: any) => x.uomId === uom.id);
        const inner = [...unitOf.entries()].filter(([f]) => f < mu.factor && mu.factor % f === 0).sort((a, b) => b[0] - a[0])[0];
        if (!inner) {
          issue('สินค้า', id, `หน่วย ${mu.name} = ${mu.factor} หาหน่วยที่บรรจุไม่ได้ — ไม่เพิ่ม`);
          continue;
        }
        // uom ซ้ำในสินค้าเดียวกันไม่ได้ (unique) → ใช้ uom ชื่อ "<ชื่อ> <ตัวคูณ>" + label = ชื่อจริง
        const useUom = sameUom ? await ensureUom(tx, `${mu.name} ${mu.factor}`.slice(0, 60)) : uom;
        const row = await tx.productUnit.create({
          data: { productId, uomId: useUom.id, unitSeq: ++seq, isBase: false, containsQty: mu.factor / inner[0], containsUnitId: inner[1].id, factorToBase: mu.factor, sortOrder: seq, label: sameUom ? mu.name.slice(0, 60) : null },
        });
        row.uom = useUom;
        row.barcodes = [];
        row.prices = [];
        unitOf.set(mu.factor, row);
        units.push(row);
        if (autoBarcode) await tx.barcode.create({ data: { code: internalEan13(prefix, m.code, row.unitSeq), productUnitId: row.id, kind: 'internal' as any, source: 'generated', isPrimary: true, createdBy: ACTOR } }).catch(() => undefined);
        ch.push(`เพิ่มหน่วย ${mu.name} = ${mu.factor}`);
      }
      const wanted = new Set(u.units.map((x) => x.factor));
      for (const [f, x] of [...unitOf]) {
        if (wanted.has(f) || x.isBase) continue;
        await tx.productUnit.update({ where: { id: x.id }, data: { status: 'inactive', version: { increment: 1 } } });
        await tx.barcode.updateMany({ where: { productUnitId: x.id, active: true, code: { notIn: bc.barcodes.map((b) => b.code) } }, data: { active: false } });
        unitOf.delete(f);
        ch.push(`ปิดหน่วย ${s(x.label) || s(x.uom.nameTh)} = ${f} (MemberSoft ไม่มี)`);
      }

      // บาร์โค้ด
      for (const b of bc.barcodes) {
        const target = unitOf.get(u.units.find((x) => x.name === b.unit)!.factor);
        if (!target) continue;
        const cur = await tx.barcode.findFirst({ where: { code: b.code, active: true }, include: { productUnit: { select: { productId: true } } } });
        if (cur && cur.productUnit.productId !== productId) {
          issue('บาร์โค้ด', id, `${b.code} ผูกกับสินค้าอื่นอยู่ — ไม่ย้าย`);
          continue;
        }
        if (cur && cur.productUnitId === target.id) continue;
        if (cur) await tx.barcode.update({ where: { id: cur.id }, data: { active: false, isPrimary: false } });
        const hasPrimary = await tx.barcode.count({ where: { productUnitId: target.id, active: true, isPrimary: true } });
        await tx.barcode.create({ data: { code: b.code, productUnitId: target.id, kind: barcodeKind(b.code), source: 'membersoft', isPrimary: !hasPrimary, createdBy: ACTOR } });
        ch.push(cur ? `ย้ายบาร์โค้ด ${b.code} → ${b.unit}` : `เพิ่มบาร์โค้ด ${b.code} (${b.unit})`);
      }

      // ราคา (เฉพาะระดับที่ MemberSoft มี ที่หน่วยราคา)
      const now = new Date();
      for (const x of pr.prices) {
        const unit = unitOf.get(x.factor);
        const level = levelBy.get(x.level);
        if (!unit || !level) {
          if (!level) issue('ราคา', id, `ไม่มีระดับราคา ${x.level} ในข้อมูลหลัก`);
          continue;
        }
        const cur = (unit.prices ?? []).filter((r: any) => r.priceLevelId === level.id);
        if (cur.length === 1 && eq(cur[0].price, x.price)) continue;
        for (const r of cur) await tx.productPrice.update({ where: { id: r.id }, data: { effectiveTo: now } });
        await tx.productPrice.create({ data: { productUnitId: unit.id, priceLevelId: level.id, minQty: 1, price: x.price, effectiveFrom: now, reason: 'นำเข้าจาก MemberSoft', createdBy: ACTOR } });
        ch.push(`ราคา ${x.level} ${cur.map((r: any) => Number(r.price)).join('/') || '-'} → ${x.price}/${x.unit}`);
      }

      if (!ch.length) return ch;
      await tx.product.update({ where: { id: productId }, data: { ...data, legacyCode: m.legacyCode ?? (usedLegacy.has(id) ? undefined : id), version: { increment: 1 }, updatedBy: ACTOR } });
      await touch(tx, productId);
      await audit(tx, ACTOR, 'PRODUCT', productId, `ปรับตาม MemberSoft ${id}`, { changes: ch.slice(0, 60) });
      return ch;
    }

    async function createProduct(tx: any) {
      const key = matchKey(id);
      const coreProId = usedCore.has(key) ? null : key;
      const legacyCode = usedLegacy.has(id) ? null : id;
      const typeName = o.types.get(s(p.TYPE_1)) ?? '';
      const pType = ptypes.find((t) => t.code === TYPE_MAP.get(typeName)) ?? defaultPType;
      const code = await nextCode(tx, 'PRODUCT');
      const product = await tx.product.create({
        data: {
          code, legacyCode, coreProId, nameTh: s(p.NAME).slice(0, 250), nameEn: s(p.ENG_NAME).slice(0, 250) || null, tradeName: s(p.DESC1).slice(0, 250) || null,
          productTypeId: pType.id, salesTaxCodeId: tax!.id, status, saleMode,
          extra: { importedFrom: 'membersoft', msType: typeName || null, msVendorGroup: s(p.PR_GRP) || null },
          createdBy: ACTOR, updatedBy: ACTOR,
        },
      });
      const ids = new Map<number, string>();
      let prev: MsUnit | null = null;
      let seq = 0;
      for (const mu of u.units) {
        const uom = await ensureUom(tx, mu.name);
        const row = await tx.productUnit.create({
          data: { productId: product.id, uomId: uom.id, unitSeq: ++seq, isBase: seq === 1, containsQty: prev ? mu.factor / prev.factor : null, containsUnitId: prev ? ids.get(prev.factor) : null, factorToBase: mu.factor, sortOrder: seq, isDefaultSale: mu.role === 'sale' },
        });
        ids.set(mu.factor, row.id);
        prev = mu;
      }
      const withBarcode = new Set<number>();
      for (const b of bc.barcodes) {
        const f = u.units.find((x) => x.name === b.unit)!.factor;
        if (await tx.barcode.count({ where: { code: b.code, active: true } })) {
          issue('บาร์โค้ด', id, `${b.code} ผูกกับสินค้าอื่นอยู่ — ไม่ใส่ให้สินค้าใหม่`);
          continue;
        }
        await tx.barcode.create({ data: { code: b.code, productUnitId: ids.get(f), kind: barcodeKind(b.code), source: 'membersoft', isPrimary: !withBarcode.has(f), createdBy: ACTOR } });
        withBarcode.add(f);
      }
      if (autoBarcode)
        for (const [f, unitId] of ids) if (!withBarcode.has(f)) await tx.barcode.create({ data: { code: internalEan13(prefix, code, [...ids.keys()].indexOf(f) + 1), productUnitId: unitId, kind: 'internal' as any, source: 'generated', isPrimary: true, createdBy: ACTOR } });
      for (const x of pr.prices) {
        const level = levelBy.get(x.level);
        if (level) await tx.productPrice.create({ data: { productUnitId: ids.get(x.factor), priceLevelId: level.id, minQty: 1, price: x.price, reason: 'นำเข้าจาก MemberSoft', createdBy: ACTOR } });
      }
      const cat = legacyCats.get(s(p.TYPE_1));
      if (cat) await tx.productCategory.create({ data: { productId: product.id, categoryId: cat.id, categoryTypeId: cat.categoryTypeId, isPrimary: true } });
      await touch(tx, product.id);
      await audit(tx, ACTOR, 'PRODUCT', product.id, `นำเข้าจาก MemberSoft ${id}`, { units: u.units.map((x) => `${x.name}×${x.factor}`), prices: pr.prices.length, barcodes: bc.barcodes.map((b) => b.code) });
      if (coreProId) usedCore.add(coreProId);
      if (legacyCode) usedLegacy.add(legacyCode);
    }
  }

  // ---------------------------------------------------------------- ลูกค้า / ผู้ขาย
  const addressOf = (r: DbfRow) => ({
    line1: s(r.ADDRESS).slice(0, 250),
    subdistrict: s(r.TAMBON).slice(0, 80) || null,
    district: s(r.AMPHUR).slice(0, 80) || null,
    province: s(r.CITY).slice(0, 80) || null,
    postcode: /^\d{5}$/.test(s(r.ZIPCODE)) ? s(r.ZIPCODE) : null,
  });
  const displayOf = (r: DbfRow) => normName(`${s(r.TITLE)} ${s(r.NAME)}`).slice(0, 250);
  const kindOf = (r: DbfRow) => (/บริษัท|บจก|หจก|ห้างหุ้นส่วน|จำกัด|มูลนิธิ|โรงพยาบาล|สหกรณ์/.test(`${s(r.TITLE)}${s(r.NAME)}`) ? 'org' : 'person');
  const newParty = async (tx: any, r: DbfRow) => {
    const t = msTaxId(r.TAX_ID);
    const party = await tx.party.create({ data: { kind: kindOf(r), legalName: displayOf(r), taxId: t.taxId, branchNo: t.taxId ? msBranch(r.REG_ID) : null } });
    const a = addressOf(r);
    if (a.line1 || a.province) await tx.partyAddress.create({ data: { partyId: party.id, kind: 'billing', ...a, line1: a.line1 || '-', isDefault: true } });
    const phone = s(r.TEL).slice(0, 30);
    const email = s(r.E_MAIL).slice(0, 150);
    if (phone || email) await tx.partyContact.create({ data: { partyId: party.id, name: displayOf(r).slice(0, 150), phone: phone || null, email: email || null } });
    return party;
  };

  const mCust = await db.customer.findMany({ where: { deletedAt: null, legacyCode: { not: null } }, select: { id: true, legacyCode: true } });
  const custBy = new Map(mCust.map((c) => [matchKey(c.legacyCode), c.id]));
  const defCType = ctypeBy.get(o.customerType) ?? ctypes[0];
  for (const c of custs) {
    const id = s(c.ID);
    if (!id) continue;
    const lv = msPriceLevel(c.TYPE);
    const level = lv ? levelBy.get(lv) : undefined;
    const ctype = ctypeBy.get(MS_CUSTOMER_TYPE[s(c.REGION)] ?? '');
    const display = displayOf(c);
    try {
      const existing = custBy.get(matchKey(id));
      if (existing) {
        const ch = await db.$transaction(async (tx: any) => {
          const m = await tx.customer.findUnique({ where: { id: existing }, include: { party: true } });
          const data: any = {};
          const ch: string[] = [];
          if (level && m.priceLevelId !== level.id) (data.priceLevelId = level.id), ch.push(`ระดับราคา → ${lv}`);
          if (ctype && m.customerTypeId !== ctype.id) (data.customerTypeId = ctype.id), ch.push(`ประเภท → ${ctype.code}`);
          if (s(c.NAME) && !sameName(m.displayName, display) && !sameName(m.displayName, c.NAME)) (data.displayName = display), ch.push(`ชื่อ "${m.displayName}" → "${display}"`);
          const t = msTaxId(c.TAX_ID);
          if (t.taxId && m.party.taxId !== t.taxId) {
            await tx.party.update({ where: { id: m.partyId }, data: { taxId: t.taxId, branchNo: msBranch(c.REG_ID) } });
            ch.push('เลขภาษี');
          }
          if (data.displayName) await tx.party.update({ where: { id: m.partyId }, data: { legalName: display } });
          if (!ch.length) return ch;
          await tx.customer.update({ where: { id: existing }, data: { ...data, version: { increment: 1 } } });
          await audit(tx, ACTOR, 'CUSTOMER', existing, `ปรับตาม MemberSoft ${id}`, { changes: ch });
          return ch;
        }, { timeout: 60_000 });
        inc(ch.length ? 'ลูกค้า แก้' : 'ลูกค้า ตรงแล้ว');
      } else {
        if (!s(c.NAME)) {
          issue('ลูกค้า', id, 'ไม่มีชื่อ — ไม่สร้าง');
          inc('ลูกค้า ผิด (ข้าม)');
          continue;
        }
        await db.$transaction(async (tx: any) => {
          const party = await newParty(tx, c);
          const code = await nextCode(tx, 'CUSTOMER');
          const cus = await tx.customer.create({
            data: { partyId: party.id, code, legacyCode: id, displayName: display, customerTypeId: (ctype ?? defCType).id, priceLevelId: (level ?? levelBy.get('P4') ?? levels[0]).id, note: s(c.MSG_WARN).slice(0, 500) || 'นำเข้าจาก MemberSoft' },
          });
          await audit(tx, ACTOR, 'CUSTOMER', cus.id, `นำเข้าจาก MemberSoft ${id}`, { priceLevel: lv, region: s(c.REGION) });
        }, { timeout: 60_000 });
        inc('ลูกค้า สร้างใหม่');
      }
      if (!level) issue('ลูกค้า', id, `${s(c.TYPE) ? `ระดับราคา "${s(c.TYPE)}" ไม่รู้จัก` : "ไม่มีระดับราคา (TYPE ว่าง)"} — ${custBy.has(matchKey(id)) ? 'คงค่าเดิม' : 'ใช้ P4'}`);
    } catch (e) {
      issue('ลูกค้า', id, `บันทึกไม่สำเร็จ: ${(e as Error).message.split('\n').slice(-1)[0]}`);
      inc('ลูกค้า ผิด (ข้าม)');
    }
  }

  const mVend = await db.supplier.findMany({ where: { deletedAt: null, legacyCode: { not: null } }, select: { legacyCode: true } });
  const vendHas = new Set(mVend.map((v) => matchKey(v.legacyCode)));
  for (const v of vends) {
    const id = s(v.ID);
    if (!id || id === 'Cancel') continue;
    if (vendHas.has(matchKey(id))) {
      inc('ผู้ขาย มีแล้ว (ไม่แตะ)');
      continue;
    }
    if (!s(v.NAME)) {
      issue('ผู้ขาย', id, 'ไม่มีชื่อ — ไม่สร้าง');
      continue;
    }
    try {
      await db.$transaction(async (tx: any) => {
        const party = await newParty(tx, v);
        const code = await nextCode(tx, 'SUPPLIER');
        const sup = await tx.supplier.create({
          data: { partyId: party.id, code, legacyCode: id, displayName: displayOf(v), vatRegistered: !!msTaxId(v.TAX_ID).taxId, paymentTermDays: n(v.CR_TERM) > 0 ? Math.round(n(v.CR_TERM)) : null },
        });
        await audit(tx, ACTOR, 'SUPPLIER', sup.id, `นำเข้าจาก MemberSoft ${id}`);
      }, { timeout: 60_000 });
      inc('ผู้ขาย สร้างใหม่');
    } catch (e) {
      issue('ผู้ขาย', id, `บันทึกไม่สำเร็จ: ${(e as Error).message.split('\n').slice(-1)[0]}`);
    }
  }
  return { counts, issues };
}
