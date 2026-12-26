// ตรวจไฟล์ข้อมูล MemberSoft (.DBF) เทียบกับข้อมูลหลัก แล้วออกรายงานว่า "ถ้านำเข้าจะได้อะไร" — --apply = เขียนสินค้า/ลูกค้า/ผู้ขายจริง (SRC-0087, SRC-0089, SRC-0090)
//
//   node dist/tools/import-membersoft.js --dir=<โฟลเดอร์ data ของ MemberSoft> --out=<โฟลเดอร์รายงาน> [ตัวเลือก]
//   (บน server: docker run --rm --network host --env-file … -v <data>:/ms:ro -v <out>:/out sangthong-master-data:<tag> node dist/tools/import-membersoft.js --dir=/ms --out=/out)
//
// env: MASTER_DATABASE_URL (ไม่ตั้ง หรือ --no-db = ไม่เทียบกับข้อมูลหลัก) — รายงานอ่านใน transaction READ ONLY · เขียนเฉพาะตอน --apply
// ตัวเลือก (ข้อที่รอคำตอบ VPACK-012 ทำเป็นตัวเลือก — ได้คำตอบแล้วตั้งค่า ไม่ต้องแก้โค้ด):
//   --warehouse=1           คลังที่เป็นสต๊อกจริง (Q-0242 ตอบแล้ว: คลัง 1 "คลัง Offiec")
//   --stock=lots|total      lots = ใช้ล็อต (เลขล็อต/วันหมดอายุ/ทุน) เมื่อผลรวมตรงยอดคลัง ไม่ตรงใช้ยอดคลัง · total = ยอดคลังอย่างเดียว (Q-0245)
//   --as-of=YYYY-MM-DD      วันที่ของยอดตั้งต้น (ค่าเริ่ม = วันที่แก้ล่าสุดของ mstock.DBF)
//   --cutoff=YYYY-MM-DD     ยอดค้าง AP/AR เฉพาะเอกสารลงวันที่ ≤ วันนี้ (Q-0243) · ไม่ใส่ = ทุกใบที่ค้าง
//   --cancelled=inactive|skip  สินค้าชื่อมี (ยกเลิก)/(เลิกผลิต) (Q-0244)
//   --credit-default=10000000  วงเงินที่ถือว่าเป็นค่าตั้งต้นของโปรแกรม (Q-0246) → ไม่ตั้งวงเงิน
//   --no-db                 ไม่อ่านข้อมูลหลัก (ดูคุณภาพไฟล์อย่างเดียว)
//   --apply                 เขียนลงข้อมูลหลักจริง: สินค้า ลูกค้า ผู้ขาย (กฎใน apply-membersoft.ts — SRC-0090) · สต๊อก/ยอดค้างลงที่ service ของตัวเอง:
//                           stock-opening.csv → inventory `import-opening --csv` · ar-open.csv → finance `POST /ar/opening` · ap-open.csv → finance `POST /ap/opening`
//   --name-decisions=ไฟล์.csv  คำตอบแผ่น 1 ของร้าน (คอลัมน์แรก = รหัส MemberSoft, มีคำ "เดียวกัน"/"คนละสินค้า" ในแถว)
//   --customer-type=RETAIL  ประเภทลูกค้าใหม่ที่ REGION ไม่อยู่ในตาราง
//
// ไฟล์ที่ออก (CSV UTF-8 มี BOM เปิดด้วย Excel ได้) — มีข้อมูลจริงของร้าน ห้าม commit เข้า repo:
//   summary.txt, products.csv, product-diffs.csv, barcode-issues.csv, price-issues.csv, customers.csv, suppliers.csv,
//   stock-opening.csv, ap-open.csv, ar-open.csv
// ไฟล์ชุดใหม่ตอนขึ้นจริง (รูปแบบเดิม) รันคำสั่งเดิมได้เลย (SRC-0089)
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { PrismaClient } from '../../generated/prisma';
import { applyMembersoft } from './apply-membersoft';
import { normName } from './core-map';
import { dbfHeader, DbfRow, readDbf } from './dbf';
import {
  isCancelled, matchKey, MsLot, msBarcodes, msBranch, msCreditLimit, MS_CUSTOMER_TYPE, msPriceLevel, msPrices, MsProduct, msSaleMode, msTaxId, msUnits,
  NAME_RISK, nameSimilarity, planStock, round2, round4, sameName, sameNameLoose, saleUnit, validDate,
} from './membersoft-map';

const argv = process.argv.slice(2);
const opt = (k: string, d = '') => (argv.find((a) => a.startsWith(`--${k}=`)) || '').split('=').slice(1).join('=') || d;
const DIR = opt('dir');
const OUT = opt('out');
const WAREHOUSE = opt('warehouse', '1');
const STOCK = opt('stock', 'lots') as 'lots' | 'total';
const CUTOFF = opt('cutoff');
const CANCELLED = opt('cancelled', 'inactive');
const CREDIT_DEFAULT = Number(opt('credit-default', '10000000'));
const NO_DB = argv.includes('--no-db') || !process.env.MASTER_DATABASE_URL;
const APPLY = argv.includes('--apply');
const NAME_DECISIONS = opt('name-decisions');
const CUSTOMER_TYPE = opt('customer-type', 'RETAIL');
if (APPLY && NO_DB) throw new Error('--apply ต้องมี MASTER_DATABASE_URL');
if (!DIR || !OUT) {
  console.error('ใส่ --dir=<โฟลเดอร์ data ของ MemberSoft> และ --out=<โฟลเดอร์รายงาน>');
  process.exit(2);
}
if (!['lots', 'total'].includes(STOCK)) throw new Error('--stock ต้องเป็น lots หรือ total');
if (!['inactive', 'skip'].includes(CANCELLED)) throw new Error('--cancelled ต้องเป็น inactive หรือ skip');
if (CUTOFF && !validDate(CUTOFF)) throw new Error('--cutoff ต้องเป็น YYYY-MM-DD');

// ชื่อไฟล์ใน MemberSoft ตัวเล็กตัวใหญ่ไม่แน่นอน (mprod.DBF, MPROD_TY.DBF, mprod_grp.dbf)
const files = new Map(readdirSync(DIR).map((f) => [f.toLowerCase(), f]));
const tablePath = (t: string) => {
  const f = files.get(`${t.toLowerCase()}.dbf`);
  if (!f) throw new Error(`ไม่พบ ${t}.DBF ใน ${DIR}`);
  return join(DIR, f);
};
const table = (t: string, fields?: string[]) => [...readDbf(tablePath(t), fields)];
const s = (v: unknown) => normName(v);
const n = (v: unknown) => Number(v ?? 0) || 0;

// ---------- CSV ----------
const cell = (v: unknown) => {
  const t = v === null || v === undefined ? '' : String(v);
  return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};
function csv(name: string, header: string[], rows: unknown[][]) {
  writeFileSync(join(OUT, name), '﻿' + [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n');
}

// ---------- ข้อมูลหลัก (อ่านอย่างเดียว) ----------
type MasterProduct = { id: string; code: string; coreProId: string | null; key: string; nameTh: string; status: string; saleMode: string; units: Map<number, string>; barcodes: Map<string, number>; prices: Map<string, number> };
async function loadMaster() {
  const db = new PrismaClient({ datasources: { db: { url: process.env.MASTER_DATABASE_URL } } });
  try {
    return await db.$transaction(
      async (tx) => {
        await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
        const q = (sql: string) => tx.$queryRawUnsafe(sql) as Promise<any[]>;
        const products = await q(`SELECT id, code, legacy_code, core_pro_id, name_th, status::text AS status, sale_mode::text AS sale_mode FROM product WHERE deleted_at IS NULL`);
        const units = await q(`SELECT pu.product_id, pu.factor_to_base::float AS f, COALESCE(pu.label, u.name_th) AS name FROM product_unit pu JOIN uom u ON u.id = pu.uom_id WHERE pu.status = 'active'`);
        const barcodes = await q(`SELECT b.code, pu.product_id, pu.factor_to_base::float AS f FROM barcode b JOIN product_unit pu ON pu.id = b.product_unit_id WHERE b.active`);
        const prices = await q(`SELECT pu.product_id, pu.factor_to_base::float AS f, l.code AS level, pp.price::float AS price FROM product_price pp
          JOIN product_unit pu ON pu.id = pp.product_unit_id JOIN price_level l ON l.id = pp.price_level_id
          WHERE pp.min_qty = 1 AND pp.effective_from <= now() AND (pp.effective_to IS NULL OR pp.effective_to > now())`);
        const customers = await q(`SELECT c.legacy_code, c.code, c.display_name, l.code AS level FROM customer c JOIN price_level l ON l.id = c.price_level_id WHERE c.deleted_at IS NULL AND c.legacy_code IS NOT NULL`);
        const suppliers = await q(`SELECT legacy_code, code, display_name FROM supplier WHERE deleted_at IS NULL AND legacy_code IS NOT NULL`);
        const byId = new Map<string, MasterProduct>();
        for (const p of products) {
          byId.set(p.id, { id: p.id, code: p.code, coreProId: p.core_pro_id || null, key: matchKey(p.legacy_code || p.core_pro_id || ''), nameTh: p.name_th, status: p.status, saleMode: p.sale_mode, units: new Map(), barcodes: new Map(), prices: new Map() });
        }
        for (const u of units) byId.get(u.product_id)?.units.set(round4(u.f), s(u.name));
        const barcodeOwner = new Map<string, string>();
        for (const b of barcodes) {
          byId.get(b.product_id)?.barcodes.set(b.code, round4(b.f));
          barcodeOwner.set(b.code, b.product_id);
        }
        for (const p of prices) byId.get(p.product_id)?.prices.set(`${p.level}@${round4(p.f)}`, round4(p.price));
        const byKey = new Map<string, MasterProduct>();
        for (const p of byId.values()) if (p.key) byKey.set(p.key, p);
        return {
          byKey, byId, barcodeOwner,
          customers: new Map(customers.map((c) => [matchKey(c.legacy_code), c])),
          suppliers: new Map(suppliers.map((v) => [matchKey(v.legacy_code), v])),
        };
      },
      { timeout: 600_000, maxWait: 30_000 },
    );
  } finally {
    await db.$disconnect();
  }
}

async function main() {
  if (!existsSync(OUT)) mkdirSync(OUT, { recursive: true });
  const stockHead = dbfHeader(tablePath('mstock'));
  const AS_OF = opt('as-of', stockHead.updated);
  if (!validDate(AS_OF)) throw new Error('--as-of ต้องเป็น YYYY-MM-DD');
  const master = NO_DB ? null : await loadMaster();
  const sum: string[] = [];
  const line = (t: string) => {
    sum.push(t);
    console.log(t);
  };
  line(`รายงานตรวจข้อมูล MemberSoft → ข้อมูลหลัก${APPLY ? " (แล้วเขียนจริง --apply — ตัวเลขเทียบด้านล่างคือก่อนเขียน)" : " (ยังไม่เขียนข้อมูล)"}`);
  line(`ไฟล์: ${DIR} · mprod แก้ล่าสุด ${dbfHeader(tablePath('mprod')).updated} · ยอดตั้งต้น ณ ${AS_OF} · คลัง ${WAREHOUSE} · สต๊อกแบบ ${STOCK} · ยอดค้างถึง ${CUTOFF || 'ทุกใบ'} · สินค้ายกเลิก = ${CANCELLED}`);
  line(master ? `เทียบกับข้อมูลหลัก: สินค้า ${master.byId.size} ลูกค้า ${master.customers.size} ผู้ขาย ${master.suppliers.size}` : 'ไม่ได้เทียบกับข้อมูลหลัก (--no-db หรือไม่มี MASTER_DATABASE_URL)');

  // ---------- สินค้า ----------
  const types = new Map(table('MPROD_TY', ['ID', 'NAME']).map((r) => [s(r.ID), s(r.NAME)]));
  const prods = table('mprod') as unknown as MsProduct[];
  const prodRows: unknown[][] = [];
  const diffRows: unknown[][] = [];
  const bcRows: unknown[][] = [];
  const priceRows: unknown[][] = [];
  const msBarcodeOwners = new Map<string, string[]>();
  const keyOwners = new Map<string, string[]>();
  const planned = new Map<string, { p: MsProduct; units: ReturnType<typeof msUnits> }>();
  const cnt: Record<string, number> = {};
  const inc = (k: string, by = 1) => (cnt[k] = (cnt[k] || 0) + by);
  for (const p of prods) {
    const id = s(p.ID);
    if (!id) continue;
    keyOwners.set(matchKey(id), [...(keyOwners.get(matchKey(id)) || []), id]);
  }
  const seenMaster = new Set<string>();
  for (const p of prods) {
    const id = s(p.ID);
    if (!id) {
      inc('สินค้าไม่มีรหัส');
      continue;
    }
    const key = matchKey(id);
    const cancelled = isCancelled(p.NAME);
    const u = msUnits(p);
    planned.set(id, { p, units: u });
    const pr = msPrices(p, u.units);
    const bc = msBarcodes(p, u.units);
    const notes = [...u.errors, ...u.warnings];
    if (!s(p.NAME)) notes.push('ไม่มีชื่อ');
    if ((keyOwners.get(key) || []).length > 1) notes.push(`รหัสชนกันเมื่อตัด 0 หน้า: ${keyOwners.get(key)!.join(', ')}`);
    for (const w of pr.warnings) priceRows.push([id, s(p.NAME), w]);
    for (const w of bc.issues) bcRows.push([id, s(p.NAME), 'ใช้ไม่ได้', w]);
    for (const w of bc.warnings) bcRows.push([id, s(p.NAME), 'ไม่ใช่ GTIN', w]);
    for (const b of bc.barcodes) msBarcodeOwners.set(b.code, [...(msBarcodeOwners.get(b.code) || []), id]);
    const status = cancelled ? (CANCELLED === 'skip' ? 'ไม่นำเข้า' : 'inactive') : 'active';
    const saleMode = msSaleMode(p.NAME, p.TYPE_1);
    const m = master?.byKey.get(key);
    let match = master ? (m ? 'มีแล้ว' : 'ใหม่') : '-';
    if (m) {
      seenMaster.add(m.id);
      const changes: string[] = [];
      const d = (field: string, a: unknown, b: unknown, level: 'เล็กน้อย' | 'ต่าง' | 'อาจคนละสินค้า' | boolean = 'ต่าง') => {
        diffRows.push([id, m.code, s(p.NAME), field, level === true ? 'เล็กน้อย' : level === false ? 'ต่าง' : level, a, b]);
        changes.push(field);
      };
      // SRC-0090: นำเข้าจริงใช้ค่า MemberSoft ทับ ยกเว้นชื่อต่างจนอาจเป็นคนละสินค้า (ร้านตรวจก่อน) และชื่อว่างใน MemberSoft (ไม่ทับ)
      if (!sameName(p.NAME, m.nameTh)) {
        const sim = nameSimilarity(p.NAME, m.nameTh);
        d('ชื่อ', s(p.NAME), m.nameTh, sameNameLoose(p.NAME, m.nameTh) ? 'เล็กน้อย' : !s(p.NAME) || sim < NAME_RISK ? 'อาจคนละสินค้า' : 'ต่าง');
      }
      if ((status === 'active') !== (m.status === 'active') && status !== 'ไม่นำเข้า') d('สถานะ', status, m.status);
      for (const x of u.units) {
        const mu = m.units.get(x.factor);
        if (mu === undefined) d('หน่วย', `${x.name} = ${x.factor}`, `ไม่มีหน่วยตัวคูณ ${x.factor}`);
        else if (mu !== x.name) d('ชื่อหน่วย', `${x.name} = ${x.factor}`, `${mu} = ${x.factor}`);
      }
      for (const b of bc.barcodes) {
        const f = u.units.find((x) => x.name === b.unit)!.factor;
        const mf = m.barcodes.get(b.code);
        if (mf === undefined) {
          const owner = master!.barcodeOwner.get(b.code);
          if (owner && owner !== m.id) bcRows.push([id, s(p.NAME), 'ข้อมูลหลักผูกกับสินค้าอื่น', `${b.code} → ${master!.byId.get(owner)?.code} ${master!.byId.get(owner)?.nameTh}`]);
          else d('บาร์โค้ด', `${b.code} (${b.unit})`, 'ไม่มี');
        } else if (mf !== f) d('บาร์โค้ดผูกหน่วย', `${b.code} → ${f}`, `${b.code} → ${mf}`);
      }
      for (const x of pr.prices) {
        const mp = m.prices.get(`${x.level}@${round4(x.factor)}`);
        if (mp === undefined) d(`ราคา ${x.level}`, `${x.price}/${x.unit}`, 'ไม่มี', true);
        else if (Math.abs(mp - x.price) > 0.005) d(`ราคา ${x.level}`, `${x.price}/${x.unit}`, `${mp}/${x.unit}`);
      }
      match = changes.length ? 'มีแล้ว-ต่าง' : 'มีแล้ว-ตรง';
    }
    inc(`สินค้า ${match}`);
    inc(`สินค้า ${status}`);
    if (saleMode !== 'normal') inc(`สินค้า ${saleMode}`);
    const su = saleUnit(u.units);
    prodRows.push([
      id, m?.code ?? '', match, status, saleMode, s(p.NAME), s(p.ENG_NAME), s(p.TYPE_1), types.get(s(p.TYPE_1)) ?? '', s(p.PR_GRP),
      u.units.map((x) => `${x.name}=${x.factor}`).join(' | '), su?.name ?? '',
      ...['PRICE_1', 'PRICE_2', 'PRICE_3', 'PRICE_4', 'PRICE_6', 'PRICE_7'].map((k) => n((p as any)[k]) || ''),
      n(p.COST_PA) || '', bc.barcodes.map((b) => `${b.code}(${b.unit})`).join(' '),
      s(p.DESC1), s(p.DESC2), s(p.DESC3), s(p.DESC4), s(p.GEN_NAME), n(p.STK_ORDER) || '', n(p.EXPIRE) || '', notes.join(' · '),
    ]);
  }
  for (const [code, owners] of msBarcodeOwners) if (owners.length > 1) for (const id of owners) bcRows.push([id, s(planned.get(id)?.p.NAME), 'ใช้ซ้ำหลายสินค้าใน MemberSoft', `${code} → ${owners.join(', ')}`]);
  if (master) {
    for (const m of master.byId.values()) {
      if (seenMaster.has(m.id)) continue;
      inc(m.status === 'active' ? 'สินค้ามีแต่ข้อมูลหลัก (ใช้งาน)' : 'สินค้ามีแต่ข้อมูลหลัก (ไม่ใช้งาน)');
      prodRows.push(['', m.code, 'มีแต่ข้อมูลหลัก', m.status, m.saleMode, m.nameTh, '', '', '', '', [...m.units].map(([f, nm]) => `${nm}=${f}`).join(' | '), '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', `รหัสเดิม ${m.key}`]);
    }
  }
  csv('products.csv', ['รหัส MemberSoft', 'รหัสข้อมูลหลัก', 'ผลเทียบ', 'สถานะที่จะได้', 'การขาย', 'ชื่อ', 'ชื่ออังกฤษ', 'ประเภท', 'ชื่อประเภท', 'กลุ่มผู้ขาย (PR_GRP)', 'หน่วย = ตัวคูณ', 'หน่วยราคา',
    'P1', 'P2', 'P3', 'P4', 'P6', 'P7', 'ทุนล่าสุด/หน่วยเล็ก', 'บาร์โค้ด(หน่วย)', 'ชื่อการค้า', 'ตัวยา/คำโฆษณา', 'หมวด', 'ข้อบ่งใช้', 'หมายเหตุราคา', 'จุดสั่งซื้อ', 'EXPIRE', 'ปัญหา/หมายเหตุ'], prodRows);
  csv('product-diffs.csv', ['รหัส MemberSoft', 'รหัสข้อมูลหลัก', 'ชื่อ', 'เรื่อง', 'ระดับ (เล็กน้อย = ต่างแค่เครื่องหมาย/ป้ายยกเลิก หรือข้อมูลหลักยังไม่มี · อาจคนละสินค้า = ร้านต้องตรวจก่อนทับ)', 'MemberSoft', 'ข้อมูลหลักตอนนี้'], diffRows);
  csv('barcode-issues.csv', ['รหัส MemberSoft', 'ชื่อ', 'ปัญหา', 'รายละเอียด'], bcRows);
  csv('price-issues.csv', ['รหัส MemberSoft', 'ชื่อ', 'ปัญหา'], priceRows);
  line(`สินค้า: ${prods.length} แถว · ${Object.entries(cnt).map(([k, v]) => `${k} ${v}`).join(' · ')}`);
  line(`  ต่างจากข้อมูลหลัก ${diffRows.length} จุด (เล็กน้อย ${diffRows.filter((r) => r[4] === 'เล็กน้อย').length} · อาจคนละสินค้า ${diffRows.filter((r) => r[4] === 'อาจคนละสินค้า').length}) · ปัญหาบาร์โค้ด ${bcRows.length} · ปัญหาราคา ${priceRows.length}`);

  // ---------- ผู้ขาย ----------
  const grp = new Map(table('mprod_grp', ['ID', 'NAME']).map((r) => [s(r.ID), s(r.NAME)]));
  const vends = table('mvend', ['ID', 'TITLE', 'NAME', 'ADDRESS', 'TAMBON', 'AMPHUR', 'CITY', 'ZIPCODE', 'TEL', 'TAX_ID', 'REG_ID', 'CR_TERM', 'BAL_AMT', 'LAST_P']);
  const vendIds = new Set(vends.map((v) => s(v.ID)));
  const vc: Record<string, number> = {};
  const vRows = vends.filter((v) => s(v.ID)).map((v) => {
    const id = s(v.ID);
    const tax = msTaxId(v.TAX_ID);
    const mv = master?.suppliers.get(matchKey(id));
    const match = master ? (mv ? (sameName(mv.display_name, `${s(v.TITLE)}${s(v.NAME)}`) || sameName(mv.display_name, v.NAME) ? 'มีแล้ว-ตรง' : 'มีแล้ว-ชื่อต่าง') : 'ใหม่') : '-';
    vc[match] = (vc[match] || 0) + 1;
    return [id, mv?.code ?? '', match, s(v.TITLE), s(v.NAME), [s(v.ADDRESS), s(v.TAMBON), s(v.AMPHUR), s(v.CITY), s(v.ZIPCODE)].filter(Boolean).join(' '), s(v.TEL),
      tax.taxId ?? '', msBranch(v.REG_ID) ?? '', n(v.CR_TERM), round2(n(v.BAL_AMT)), v.LAST_P ?? '', grp.get(id) ?? '', [tax.why, id === 'Cancel' ? 'รหัสยกเลิก' : ''].filter(Boolean).join(' · ')];
  });
  csv('suppliers.csv', ['รหัส MemberSoft', 'รหัสข้อมูลหลัก', 'ผลเทียบ', 'คำนำหน้า', 'ชื่อ', 'ที่อยู่', 'โทร', 'เลขภาษี', 'สาขา', 'เครดิต (วัน)', 'ยอดค้างในตัวผู้ขาย', 'ซื้อล่าสุด', 'ผู้แทน (mprod_grp)', 'ปัญหา'], vRows);
  line(`ผู้ขาย: ${vRows.length} · ${Object.entries(vc).map(([k, v]) => `${k} ${v}`).join(' · ')}`);

  // ---------- ลูกค้า ----------
  const custs = table('mcust', ['ID', 'TITLE', 'NAME', 'ADDRESS', 'TAMBON', 'AMPHUR', 'CITY', 'ZIPCODE', 'TEL', 'E_MAIL', 'TYPE', 'REGION', 'MSG_WARN', 'TAX_ID', 'REG_ID', 'CR_AMT', 'CR_TERM', 'ZONE', 'BAL_AMT', 'LAST_S']);
  const custIds = new Set(custs.map((c) => s(c.ID)));
  const cc: Record<string, number> = {};
  const cRows = custs.filter((c) => s(c.ID)).map((c) => {
    const id = s(c.ID);
    const level = msPriceLevel(c.TYPE);
    const tax = msTaxId(c.TAX_ID);
    const mc = master?.customers.get(matchKey(id));
    const issues = [!level ? `ระดับราคา "${s(c.TYPE)}" ไม่รู้จัก` : '', tax.why ?? '', !s(c.NAME) ? 'ไม่มีชื่อ' : ''];
    let match = master ? (mc ? 'มีแล้ว' : 'ใหม่') : '-';
    if (mc) {
      const diff = [mc.level !== level ? `ระดับราคา ${mc.level} → ${level}` : '', !sameName(mc.display_name, c.NAME) && !sameName(mc.display_name, `${s(c.TITLE)}${s(c.NAME)}`) ? `ชื่อ "${mc.display_name}"` : ''].filter(Boolean);
      match = diff.length ? 'มีแล้ว-ต่าง' : 'มีแล้ว-ตรง';
      issues.push(...diff);
    }
    cc[match] = (cc[match] || 0) + 1;
    return [id, mc?.code ?? '', match, s(c.TITLE), s(c.NAME), level ?? '', s(c.TYPE), MS_CUSTOMER_TYPE[s(c.REGION)] ?? '', s(c.REGION),
      [s(c.ADDRESS), s(c.TAMBON), s(c.AMPHUR), s(c.CITY), s(c.ZIPCODE)].filter(Boolean).join(' '), s(c.TEL), s(c.E_MAIL), tax.taxId ?? '', msBranch(c.REG_ID) ?? '',
      msCreditLimit(c.CR_AMT, CREDIT_DEFAULT) ?? '', n(c.CR_TERM), s(c.ZONE), s(c.MSG_WARN), round2(n(c.BAL_AMT)), c.LAST_S ?? '', issues.filter(Boolean).join(' · ')];
  });
  csv('customers.csv', ['รหัส MemberSoft', 'รหัสข้อมูลหลัก', 'ผลเทียบ', 'คำนำหน้า', 'ชื่อ', 'ระดับราคา', 'TYPE เดิม', 'ประเภทลูกค้า', 'REGION เดิม', 'ที่อยู่', 'โทร', 'อีเมล', 'เลขภาษี', 'สาขา',
    'วงเงิน (ว่าง = ค่าตั้งต้นโปรแกรม)', 'เครดิต (วัน)', 'สายส่ง (ZONE)', 'ข้อความเตือน', 'ยอดค้างในตัวลูกค้า', 'ขายล่าสุด', 'ปัญหา/ต่าง'], cRows);
  line(`ลูกค้า: ${cRows.length} · ${Object.entries(cc).map(([k, v]) => `${k} ${v}`).join(' · ')}`);

  // ---------- ราคาครั้งก่อนต่อลูกค้า (price_sa → sales legacy_last_price, VAL-0027 Q-0404) ----------
  // PRICE = ราคาต่อหน่วยขาย (หน่วยเดียวกับ PRICE_n) · PRO_DATE ส่งต่อถ้ามี (ไฟล์ 24 ธ.ค. ว่างทุกแถว — price_sa ไม่มีวันที่ขาย) · ส่วนลด DISC1–4/DISC_PRICE ยังไม่รู้ความหมายแน่ → ไม่ใช้
  {
    const lp: unknown[][] = [];
    const skip: Record<string, number> = {};
    for (const r of readDbf(tablePath('price_sa'), ['ID_CUST', 'ID_PROD', 'PRICE', 'PRO_DATE'])) {
      const c = s(r.ID_CUST), id = s(r.ID_PROD), price = n(r.PRICE);
      const pl = planned.get(id);
      const why = !custIds.has(c) ? 'ไม่มีลูกค้านี้' : !pl ? 'ไม่มีสินค้านี้' : !(price > 0) ? 'ราคา 0' : '';
      if (why) { skip[why] = (skip[why] || 0) + 1; continue; }
      const su = saleUnit(pl!.units.units);
      if (!su) { skip['ไม่มีหน่วย'] = (skip['ไม่มีหน่วย'] || 0) + 1; continue; }
      lp.push([c, id, su.name, su.factor, round2(price), '', validDate(r.PRO_DATE) ?? '']);
    }
    csv('last-prices.csv', ['รหัสลูกค้า MemberSoft', 'รหัสสินค้า MemberSoft', 'หน่วย', 'ตัวคูณ', 'ราคา', 'ราคาหลังลด', 'วันที่'], lp);
    line(`ราคาครั้งก่อน (price_sa): ${lp.length} แถว · ข้าม ${Object.entries(skip).map(([k, v]) => `${k} ${v}`).join(' · ') || '0'} → sales dist/tools/import-last-prices.js`);
  }

  // ---------- ค่าเชียร์ตามสินค้า (mprod.COMM_RATE → sales commission_rate, VAL-0028 R27-C1/C3) ----------
  // COMM_RATE = บาทต่อหน่วยขาย (UNIT_SA × QTY_P_SA) · COMM_AMT = บาทต่อลัง (PACK_UNIT × PACK_QTY1) — VAL-0029 · มีทั้งสองช่อง = รวม (ตัวนำเข้าฝั่ง sales คิด)
  {
    const cm: unknown[][] = [];
    const skip: Record<string, number> = {};
    for (const p of prods as any[]) {
      const id = s(p.ID), rate = n(p.COMM_RATE), amt = n(p.COMM_AMT);
      if (!(rate > 0) && !(amt > 0)) continue;
      const pl = planned.get(id);
      const su = pl ? saleUnit(pl.units.units) : null;
      const pk = pl ? pl.units.units.find((u) => u.role === 'pack') ?? null : null;
      const mp = master?.byKey.get(matchKey(id));
      const notes = [!pl ? 'ไม่มีสินค้านี้ในแผนนำเข้า' : '', pl && !su ? 'ไม่มีหน่วยขาย' : '', pl && amt > 0 && !pk ? 'มีจำนวนเงินแต่ไม่มีหน่วยลัง' : '', master && !mp ? 'ยังไม่มีในข้อมูลหลัก (รัน --apply ก่อน)' : ''].filter(Boolean);
      if (!(rate > 0)) skip['ต่อลังอย่างเดียว'] = (skip['ต่อลังอย่างเดียว'] || 0) + 1;
      cm.push([id, mp?.id ?? '', mp?.code ?? '', s(p.NAME), su?.name ?? '', su?.factor ?? '', rate > 0 ? round2(rate) : '', amt > 0 ? round2(amt) : '', pk?.name ?? '', pk?.factor ?? '', notes.join(' · ')]);
    }
    csv('commissions.csv', ['รหัส MemberSoft', 'id ข้อมูลหลัก', 'รหัสข้อมูลหลัก', 'ชื่อ', 'หน่วยขาย', 'ตัวคูณ', 'ค่าเชียร์ (บาท/หน่วยขาย)', 'จำนวนเงิน (บาท/ลัง)', 'หน่วยลัง', 'ตัวคูณลัง', 'หมายเหตุ'], cm);
    line(`ค่าเชียร์ (mprod.COMM_RATE/COMM_AMT): ${cm.length} สินค้า · ${Object.entries(skip).map(([k, v]) => `${k} ${v}`).join(' · ') || 'มีต่อหน่วยขายทุกตัว'} → sales dist/tools/import-commissions.js`);
  }

  // ---------- สต๊อกตั้งต้น ----------
  const onHand = new Map<string, number>();
  for (const r of table('mstock', ['ID_STK', 'ID_PROD', 'QTY1_STK'])) if (s(r.ID_STK) === WAREHOUSE) onHand.set(s(r.ID_PROD), (onHand.get(s(r.ID_PROD)) || 0) + n(r.QTY1_STK));
  const lots = new Map<string, MsLot[]>();
  for (const r of table('mstkmove', ['ID_STK', 'ID_PROD', 'BAL1', 'PRICE', 'LOT', 'EXP_DATE', 'DATE', 'ID_VEND', 'NO']) as DbfRow[]) {
    if (s(r.ID_STK) !== WAREHOUSE || !(n(r.BAL1) > 0)) continue;
    const id = s(r.ID_PROD);
    lots.set(id, [...(lots.get(id) || []), { lot: s(r.LOT) || null, exp: validDate(r.EXP_DATE), qty: n(r.BAL1), cost: n(r.PRICE), date: validDate(r.DATE), vendor: s(r.ID_VEND) || null, doc: s(r.NO) || null }]);
  }
  const sRows: unknown[][] = [];
  // pro_id ที่คลังใช้ = core_pro_id ของสินค้าในข้อมูลหลัก (ไม่มี = รหัสตัด 0 หน้า แบบที่ --apply สร้างให้สินค้าใหม่) — inventory import-opening --csv อ่านช่องนี้
  const proIdOf = (id: string) => master?.byKey.get(matchKey(id))?.coreProId || matchKey(id);
  const st = { products: 0, lines: 0, value: 0, byLots: 0, byTotal: 0, negative: 0, unknown: 0, cancelledWithStock: 0 };
  for (const [id, qty] of [...onHand].sort()) {
    const pl = planned.get(id);
    const cost = n(pl?.p.COST_PA);
    const plan = planStock(qty, lots.get(id) || [], cost, STOCK, AS_OF);
    if (qty < 0) st.negative++;
    if (!plan.lines.length) continue;
    const notes = [...plan.notes];
    if (!pl) {
      notes.push('ไม่มีสินค้านี้ใน mprod');
      st.unknown++;
    } else if (isCancelled(pl.p.NAME)) {
      notes.push('สินค้า (ยกเลิก) แต่ยังมีของ');
      st.cancelledWithStock++;
    }
    st.products++;
    st[plan.source === 'lots' ? 'byLots' : 'byTotal']++;
    const base = pl?.units.units[0]?.name ?? '';
    for (const l of plan.lines) {
      st.lines++;
      st.value += l.qty * l.cost;
      sRows.push([id, s(pl?.p.NAME), base, l.qty, l.cost, round2(l.qty * l.cost), l.lot ?? '', l.exp ?? '', l.date ?? '', l.vendor ?? '', l.doc ?? '', plan.source, qty, plan.sum, notes.join(' · '), proIdOf(id)]);
    }
  }
  csv('stock-opening.csv', ['รหัส MemberSoft', 'ชื่อ', 'หน่วยเล็ก', 'จำนวน (หน่วยเล็ก)', 'ทุน/หน่วยเล็ก', 'มูลค่า', 'ล็อต', 'หมดอายุ', 'วันที่รับ', 'ผู้ขาย', 'เอกสาร', 'ใช้ข้อมูลจาก', 'ยอดคลัง', 'ผลรวมล็อต', 'หมายเหตุ', 'pro_id (core)'], sRows);
  line(`สต๊อกตั้งต้น คลัง ${WAREHOUSE}: ${st.products} สินค้า ${st.lines} แถว มูลค่า ${round2(st.value).toLocaleString('en-US')} · ใช้ล็อต ${st.byLots} · ใช้ยอดคลัง ${st.byTotal} · ติดลบ (ไม่นำเข้า) ${st.negative} · ไม่มีใน mprod ${st.unknown} · สินค้ายกเลิกที่ยังมีของ ${st.cancelledWithStock}`);

  // ---------- ยอดค้าง ----------
  const open = (t: string, party: string, known: Set<string>, fileName: string, label: string, extra: string[]) => {
    const rows = table(t).filter((r) => Math.abs(n(r.BAL_AMT)) >= 0.005 && (!CUTOFF || !r.BILL_DATE || String(r.BILL_DATE) <= CUTOFF));
    let total = 0;
    let overdue = 0;
    const out = rows.map((r) => {
      total += n(r.BAL_AMT);
      const due = validDate(r.DUE_DATE);
      if (due && due < AS_OF) overdue++;
      const issues = [!known.has(s(r[party])) ? 'ไม่มีคู่ค้านี้ในตาราง' : '', !validDate(r.BILL_DATE) ? 'วันที่เอกสารเพี้ยน' : ''].filter(Boolean);
      return [s(r.TYPE), s(r.NO), s(r[party]), s(r.NO_REF), r.BILL_DATE ?? '', r.DUE_DATE ?? '', round2(n(r.BILL_AMT)), round2(n(r.CN_AMT)), round2(n(r.BAL_AMT)), ...extra.map((k) => s(r[k])), issues.join(' · ')];
    });
    csv(fileName, ['ชนิด', 'เลขที่', party === 'ID_VEND' ? 'ผู้ขาย' : 'ลูกค้า', 'เลขอ้างอิง', 'วันที่', 'ครบกำหนด', 'ยอดเอกสาร', 'ลดหนี้', 'ค้าง', ...extra.map(() => 'พนักงานขาย'), 'ปัญหา'], out);
    line(`${label}: ${out.length} ใบ ยอดค้าง ${round2(total).toLocaleString('en-US')} · เกินกำหนด ณ ${AS_OF} ${overdue} ใบ`);
  };
  open('ap_d', 'ID_VEND', vendIds, 'ap-open.csv', 'เจ้าหนี้ค้าง', []);
  open('ar_d', 'ID_CUST', custIds, 'ar-open.csv', 'ลูกหนี้ค้าง', ['ID_SALES']);

  line('');
  if (APPLY) {
    const decisions = new Map<string, 'same' | 'different'>();
    if (NAME_DECISIONS)
      for (const row of readFileSync(NAME_DECISIONS, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/)) {
        const code = s(row.split(',')[0]).replace(/^"|"$/g, '');
        if (row.includes('คนละสินค้า')) decisions.set(code, 'different');
        else if (row.includes('เดียวกัน')) decisions.set(code, 'same');
      }
    const db = new PrismaClient({ datasources: { db: { url: process.env.MASTER_DATABASE_URL } } });
    try {
      line(`▶ เขียนลงข้อมูลหลัก (--apply) · คำตอบชื่อสินค้าจากร้าน ${decisions.size} รายการ`);
      const r = await applyMembersoft(db, prods, custs, vends, { cancelled: CANCELLED as 'inactive' | 'skip', nameDecisions: decisions, types, customerType: CUSTOMER_TYPE });
      line(`ผลการเขียน: ${Object.entries(r.counts).map(([k, v]) => `${k} ${v}`).join(' · ')} · ข้าม/เตือน ${r.issues.length}`);
      csv('apply-issues.csv', ['เรื่อง', 'รหัส MemberSoft', 'รายละเอียด'], r.issues);
    } finally {
      await db.$disconnect();
    }
    line('ต่อ: สต๊อกตั้งต้น = inventory import-opening --csv=stock-opening.csv · ลูกหนี้/เจ้าหนี้ยกมา = หน้าเว็บ ลูกหนี้/เจ้าหนี้ → ยอดยกมา (ar-open.csv / ap-open.csv)');
  } else line('ยังไม่ได้เขียนข้อมูลใด ๆ (ใส่ --apply เพื่อเขียนสินค้า ลูกค้า ผู้ขาย)');
  writeFileSync(join(OUT, 'summary.txt'), sum.join('\n') + '\n');
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
