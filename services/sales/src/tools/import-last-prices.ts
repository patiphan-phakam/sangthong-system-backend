// ราคาครั้งก่อนจาก MemberSoft (price_sa) → sales.legacy_last_price (VAL-0027 Q-0404, 2026-12-25)
//
//   node dist/tools/import-last-prices.js --csv=<last-prices.csv จาก master-data import-membersoft> [--apply] [--replace]
//   (รหัสเป็นรหัส MemberSoft — หน้าขายจับคู่ผ่าน legacy_code ของลูกค้า/สินค้าใน master-data)
//
// env: SALES_DATABASE_URL (user sales_app ?schema=sales — เขียน) หรือ DATABASE_URL
// กติกา:
//   - CSV คอลัมน์: รหัสลูกค้า MemberSoft, รหัสสินค้า MemberSoft, หน่วย, ตัวคูณ, ราคา, ราคาหลังลด, วันที่ (YYYY-MM-DD) — แถวแรกเป็นหัว
//   - dry-run เป็นค่าเริ่ม: นับแถว/แถวผิด ไม่เขียน · --apply = upsert ทีละ 1,000 แถว · --replace = ล้างตารางก่อน (ใน transaction เดียวกัน)
//   - ลูกค้า×สินค้าซ้ำในไฟล์ = ใช้แถวที่วันที่ใหม่กว่า
import { readFileSync } from 'fs';
import { PrismaClient } from '../../generated/prisma';

const argv = process.argv.slice(2);
const opt = (k: string) => (argv.find((a) => a.startsWith(`--${k}=`)) || '').split('=').slice(1).join('=');
const APPLY = argv.includes('--apply');
const REPLACE = argv.includes('--replace');
const BATCH = 1000;

export interface LpRow { customerCode: string; productCode: string; unitName: string; factor: number; price: number; netPrice: number | null; soldAt: string | null }

// CSV แบบง่าย (ช่องมี "…" ได้ — "" = เครื่องหมายคำพูด)
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', q = false;
  const s = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((x) => x !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); if (row.some((x) => x !== '')) rows.push(row); }
  return rows;
}

export function toRows(cells: string[][]): { rows: LpRow[]; bad: { line: number; why: string }[] } {
  const bad: { line: number; why: string }[] = [];
  const best = new Map<string, LpRow>();
  cells.slice(1).forEach((c, i) => {
    const line = i + 2;
    const [cust, prod, unit, factor, price, net, date] = c.map((x) => (x ?? '').trim());
    const f = Number(factor), p = Number(price), np = net === '' ? null : Number(net);
    const d = /^\d{4}-\d{2}-\d{2}$/.test(date || '') ? date : null;
    const why = !cust || cust.length > 30 ? 'รหัสลูกค้า' : !prod || prod.length > 30 ? 'รหัสสินค้า' : !unit || unit.length > 60 ? 'หน่วย' : !(f > 0) ? 'ตัวคูณ' : !(p >= 0) || p > 9999999999 ? 'ราคา' : np !== null && !(np >= 0) ? 'ราคาหลังลด' : '';
    if (why) return void bad.push({ line, why });
    const r: LpRow = { customerCode: cust, productCode: prod, unitName: unit, factor: f, price: Math.round(p * 100) / 100, netPrice: np === null ? null : Math.round(np * 100) / 100, soldAt: d };
    const k = `${cust}\u0000${prod}`;
    const o = best.get(k);
    if (!o || (r.soldAt || '') > (o.soldAt || '')) best.set(k, r);
  });
  return { rows: [...best.values()], bad };
}

async function main() {
  const file = opt('csv');
  if (!file) { console.error('ใส่ --csv=<ไฟล์ last-prices.csv>'); process.exit(2); }
  const url = process.env.SALES_DATABASE_URL || process.env.DATABASE_URL;
  if (!url) { console.error('ตั้ง SALES_DATABASE_URL ก่อน'); process.exit(2); }
  if (new URL(url).searchParams.get('schema') !== 'sales') throw new Error('URL ต้องลงท้าย ?schema=sales');
  const { rows, bad } = toRows(parseCsv(readFileSync(file, 'utf8')));
  console.log(APPLY ? `▶ นำเข้าจริง${REPLACE ? ' (ล้างของเดิมก่อน)' : ''}` : '▶ dry-run — ไม่เขียนอะไร (ใส่ --apply เพื่อนำเข้า)');
  console.log(`แถวที่ใช้ได้ ${rows.length} · ลูกค้า ${new Set(rows.map((r) => r.customerCode)).size} · สินค้า ${new Set(rows.map((r) => r.productCode)).size} · แถวผิด ${bad.length}`);
  const why: Record<string, number> = {};
  for (const b of bad) why[b.why] = (why[b.why] || 0) + 1;
  if (bad.length) console.log('แถวผิดแยกตามช่อง:', JSON.stringify(why), '· ตัวอย่างบรรทัด', bad.slice(0, 10).map((b) => b.line).join(', '));
  if (!APPLY) return;
  const db = new PrismaClient({ datasources: { db: { url } } });
  try {
    await db.$transaction(async (tx) => {
      if (REPLACE) await tx.$executeRaw`DELETE FROM legacy_last_price`;
      for (let i = 0; i < rows.length; i += BATCH) {
        const part = rows.slice(i, i + BATCH);
        await tx.$executeRaw`
          INSERT INTO legacy_last_price (ms_customer, ms_product, unit_name, unit_factor, price, net_price, sold_at)
          SELECT * FROM unnest(${part.map((r) => r.customerCode)}::text[], ${part.map((r) => r.productCode)}::text[], ${part.map((r) => r.unitName)}::text[],
                               ${part.map((r) => String(r.factor))}::text[]::numeric[], ${part.map((r) => String(r.price))}::text[]::numeric[], ${part.map((r) => (r.netPrice === null ? null : String(r.netPrice)))}::text[]::numeric[], ${part.map((r) => r.soldAt)}::text[]::date[])
          ON CONFLICT (ms_customer, ms_product) DO UPDATE SET unit_name = EXCLUDED.unit_name, unit_factor = EXCLUDED.unit_factor, price = EXCLUDED.price,
            net_price = EXCLUDED.net_price, sold_at = EXCLUDED.sold_at, imported_at = now()`;
        if ((i / BATCH) % 50 === 0) console.log(`… ${Math.min(i + BATCH, rows.length)}/${rows.length}`);
      }
    }, { timeout: 30 * 60 * 1000, maxWait: 60_000 });
    console.log(`เสร็จ — ${rows.length} แถว`);
  } finally {
    await db.$disconnect();
  }
}

if (require.main === module) main().catch((e) => { console.error(e?.message || e); process.exit(1); });
