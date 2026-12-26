// นำเข้าโปรของแถมจาก MemberSoft (.DBF) → ตาราง promotion (VAL-0028 / SRC-0124)
// node dist/tools/import-membersoft-promos.js --dir=<โฟลเดอร์ data> --out=<โฟลเดอร์รายงาน> [--start=YYYY-MM-DD] [--free-map=ไฟล์.csv] [--apply]
//   ค่าเริ่ม = รายงานอย่างเดียว (ไม่เขียน DB) · --apply = สร้างโปรแบบปิด (draft) ที่ยังไม่มี (จับด้วย source_ref) — รันซ้ำได้
//   env PURCHASING_DATABASE_URL (หรือ DATABASE_URL)
//   --free-map: CSV 2 คอลัมน์ "รหัสแถม,รหัสตัวจริง" (แก้จาก free-matches.csv ที่รอบรายงานออกให้) — ช่องตัวจริงว่าง = ใช้รหัสแถมเดิม
// ⚠️ ไฟล์ .DBF และรายงานมีข้อมูลจริง — ห้ามเอาเข้า repo · รันบนเครื่องที่อนุญาตแล้วลบทิ้ง
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { PrismaClient } from '../../generated/prisma';
import { audit } from '../common/audit';
import { nextDocNo } from '../common/doc-number';
import { readDbf } from './dbf';
import { matchFreebies, mapPromos, MsFreeRow, MsProduct, MsProRow } from './ms-promo-map';

const arg = (k: string) => process.argv.slice(2).find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const has = (k: string) => process.argv.slice(2).includes(`--${k}`);
const csv = (rows: unknown[][]) => '\uFEFF' + rows.map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n') + '\r\n';
const s = (v: unknown) => String(v ?? '').trim();
const n = (v: unknown) => Number(v) || 0;

function findFile(dir: string, name: string) {
  const f = readdirSync(dir).find((x) => x.toLowerCase() === `${name.toLowerCase()}.dbf`);
  if (!f) throw new Error(`ไม่พบ ${name}.DBF ใน ${dir}`);
  return join(dir, f);
}

function readOverride(path?: string) {
  const m = new Map<string, string>();
  if (!path) return m;
  const lines = readFileSync(path, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).slice(1);
  for (const line of lines) {
    const cols = line.split(',').map((c) => c.replace(/^"|"$/g, '').replace(/""/g, '"').trim());
    if (cols[0]) m.set(cols[0], cols[1] || '');
  }
  return m;
}

async function main() {
  const dir = arg('dir'); const out = arg('out') || './ms-promo-report';
  if (!dir || !existsSync(dir)) throw new Error('ใส่ --dir=<โฟลเดอร์ data ของ MemberSoft>');
  const start = arg('start') || new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) throw new Error('--start ต้องเป็น YYYY-MM-DD');
  mkdirSync(out, { recursive: true });

  const products: MsProduct[] = [];
  for (const r of readDbf(findFile(dir, 'mprod'), ['ID', 'NAME', 'UNIT_TYPE', 'UNIT_SA', 'QTY_P_SA', 'PRO_FG']))
    products.push({ id: s(r.ID), name: s(r.NAME), unitType: s(r.UNIT_TYPE), unitSa: s(r.UNIT_SA), qtySa: n(r.QTY_P_SA), proFg: n(r.PRO_FG) });
  const pro: MsProRow[] = [];
  for (const r of readDbf(findFile(dir, 'mprd_pro'), ['ID', 'P3_1QTY', 'P3_2QTY', 'P3_3QTY']))
    pro.push({ id: s(r.ID), qty: [n(r.P3_1QTY), n(r.P3_2QTY), n(r.P3_3QTY)] });
  const free: MsFreeRow[] = [];
  for (const r of readDbf(findFile(dir, 'mprd_p3'), ['ID', 'P3_FG', 'ID_FREE', 'QTY1']))
    free.push({ id: s(r.ID), tier: n(r.P3_FG), freeId: s(r.ID_FREE), qty: n(r.QTY1) });

  const match = matchFreebies(products, readOverride(arg('free-map')));
  const { promos, issues } = mapPromos(products, pro, free, match);
  const byId = new Map(products.map((p) => [p.id, p]));

  // รายชื่อรหัส "แถม…" ทุกตัว + ตัวจริงที่จับได้ — ร้านตรวจ แก้คอลัมน์รหัสตัวจริงแล้วส่งกลับเป็น --free-map
  writeFileSync(join(out, 'free-matches.csv'), csv([['รหัสแถม', 'รหัสตัวจริง', 'ชื่อแถม', 'ชื่อตัวจริง', 'วิธีจับคู่', 'ใช้ในโปร (ครั้ง)'],
    ...Array.from(match.values()).map((m) => [m.freeId, m.realId || '', m.freeName, m.realName || '', m.how, free.filter((f) => f.freeId === m.freeId).length])]));
  writeFileSync(join(out, 'promos.csv'), csv([['source_ref', 'ขั้น', 'รหัสสินค้า', 'ชื่อโปร', 'ซื้อครบ', 'หน่วย', 'ตัวคูณ', 'ของแถม', 'เปิดอยู่ใน MemberSoft'],
    ...promos.map((p) => [p.sourceRef, p.tier, p.productId, p.name, p.minValue, p.unitName, p.unitNum, p.freeItems.map((f) => `${f.proId}×${f.qty} ${f.unitName}`).join(' | '), p.legacyActive ? 'Y' : ''])]));
  writeFileSync(join(out, 'issues.csv'), csv([['รหัสสินค้า', 'ชื่อ', 'ขั้น', 'ปัญหา'], ...issues.map((i) => [i.productId, byId.get(i.productId)?.name || '', i.tier ?? '', i.problem])]));
  const howCount: Record<string, number> = {};
  for (const m of match.values()) howCount[m.how] = (howCount[m.how] || 0) + 1;
  const summary = [
    `MemberSoft: สินค้า ${products.length} · MPRD_PRO ${pro.length} · mprd_p3 ${free.length}`,
    `โปรที่จะสร้าง ${promos.length} (ขั้น 1: ${promos.filter((p) => p.tier === 1).length}, ขั้น 2: ${promos.filter((p) => p.tier === 2).length}, ขั้น 3: ${promos.filter((p) => p.tier === 3).length}) · เปิดอยู่ใน MemberSoft ${promos.filter((p) => p.legacyActive).length}`,
    `รหัส "แถม…" ${match.size}: ${Object.entries(howCount).map(([k, v]) => `${k} ${v}`).join(', ')}`,
    `ปัญหา ${issues.length} (ดู issues.csv)`,
    `วันเริ่ม ${start} · ไม่มีวันหมด (2099-12-31) · สถานะ draft (ปิด)`,
  ];

  if (has('apply')) {
    const url = process.env.PURCHASING_DATABASE_URL || process.env.DATABASE_URL;
    if (!url) throw new Error('ตั้ง PURCHASING_DATABASE_URL');
    const db = new PrismaClient({ datasources: { db: { url } } });
    let created = 0, skipped = 0;
    try {
      const have = new Set((await db.promotion.findMany({ where: { sourceRef: { not: null } }, select: { sourceRef: true } })).map((x) => x.sourceRef));
      for (const p of promos) {
        if (have.has(p.sourceRef)) { skipped++; continue; }
        await db.$transaction(async (tx) => {
          const no = await nextDocNo(tx as any, 'PRM');
          await tx.promotion.create({ data: {
            no, name: p.name, status: 'draft', scopeType: 'products', scopeIds: p.scopeIds, countBy: 'qty', minValue: p.minValue,
            unitName: p.unitName, unitNum: p.unitNum, repeat: true, rewardType: 'free',
            freeItems: p.freeItems.map(({ proId, qty, unitName, unitNum }) => ({ proId, qty, unitName, unitNum })),
            channels: [], capType: 'none', funders: [], claimable: false,
            startDate: new Date(`${start}T00:00:00Z`), endDate: new Date('2099-12-31T00:00:00Z'),
            note: `ยกจาก MemberSoft สินค้า ${p.productId} ขั้น ${p.tier}${p.legacyActive ? ' · เปิดอยู่ใน MemberSoft' : ''} — ผู้ออกของแถมตั้งเองตอนเปิดโปร (ร้าน/บริษัท)`,
            createdBy: 'import:membersoft', source: 'membersoft', sourceRef: p.sourceRef, legacyActive: p.legacyActive,
          } as any });
          await audit(tx as any, 'import:membersoft', 'PROMO', no, 'นำเข้าโปรจาก MemberSoft (ปิด)', { sourceRef: p.sourceRef, legacyActive: p.legacyActive });
        });
        created++;
      }
    } finally { await db.$disconnect(); }
    summary.push(`--apply: สร้าง ${created} · มีอยู่แล้ว ${skipped}`);
  } else summary.push('รายงานอย่างเดียว — ยังไม่เขียน DB (ใส่ --apply เพื่อสร้าง)');
  writeFileSync(join(out, 'summary.txt'), summary.join('\n') + '\n');
  console.log(summary.join('\n'));
}

main().catch((e) => { console.error(e?.message || e); process.exit(1); });
