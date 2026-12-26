// ค่าเชียร์จาก MemberSoft (mprod.COMM_RATE / COMM_AMT) → sales.commission_rate (VAL-0028 R27-C1/C3, VAL-0029 R28-C1, 2026-12-26)
//
//   node dist/tools/import-commissions.js --csv=<commissions.csv จาก master-data import-membersoft> [--start=YYYY-MM-DD] [--max-pack=1000] [--apply]
//
// env: SALES_DATABASE_URL (user sales_app ?schema=sales — เขียน) หรือ DATABASE_URL
// กติกา:
//   - CSV คอลัมน์: รหัส MemberSoft, id ข้อมูลหลัก, รหัสข้อมูลหลัก, ชื่อ, หน่วยขาย, ตัวคูณ, ค่าเชียร์ (บาท/หน่วยขาย), จำนวนเงิน (บาท/ลัง), หน่วยลัง, ตัวคูณลัง, หมายเหตุ — แถวแรกเป็นหัว
//   - COMM_RATE → อัตราต่อหน่วยขาย · COMM_AMT → อัตราต่อลัง · มีทั้งสองช่อง ("รวม") = ลังได้ COMM_AMT + COMM_RATE × (ลัง ÷ หน่วยขาย), หน่วยขายได้ COMM_RATE
//   - COMM_AMT เกิน --max-pack (ค่าเริ่ม 1,000 บาท/ลัง) = ค่าผิดปกติ ไม่ยกมา (R28-C1: ค่า 11,247 พิมพ์ผิด)
//   - ชนิด = ร้าน (คนขายได้เต็ม) · เริ่ม --start (ค่าเริ่มวันนี้ เวลาไทย — ไม่คิดย้อนหลัง R27-C3) · ไม่มีวันหมด
//   - รันซ้ำได้: source_ref = ms:<รหัส>:sale / ms:<รหัส>:pack มีแล้ว = ข้าม · ชนกับอัตราที่ตั้งในระบบแล้ว (สินค้า/หน่วย/ช่วงวันเดียวกัน) = ข้าม
//   - dry-run เป็นค่าเริ่ม (ไม่เขียน) · --apply = 1 transaction + audit_log ผู้ทำ import:membersoft
import { readFileSync } from 'fs';
import { PrismaClient } from '../../generated/prisma';
import { overlaps, RateRow } from '../commission';
import { parseCsv } from './import-last-prices';

const argv = process.argv.slice(2);
const opt = (k: string) => (argv.find((a) => a.startsWith(`--${k}=`)) || '').split('=').slice(1).join('=');
const APPLY = argv.includes('--apply');
const isUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

export interface CmRow { ref: string; msCode: string; productId: string; productCode: string; name: string; unitName: string; factor: number; amount: number; from: 'rate' | 'pack' | 'both' }

export function toCommissionRows(cells: string[][], maxPack = 1000) {
  const rows: CmRow[] = [];
  const skipped: { line: number; code: string; why: string }[] = [];
  const seen = new Set<string>();
  const r2 = (x: number) => Math.round(x * 100) / 100;
  cells.slice(1).forEach((c, i) => {
    const line = i + 2;
    const [ms, id, code, name, unit, factor, rate, amt, packUnit, packFactor] = c.map((x) => (x ?? '').trim());
    const f = Number(factor), r = Number(rate) || 0, pf = Number(packFactor);
    let a = Number(amt) || 0;
    const skip = (why: string) => skipped.push({ line, code: ms, why });
    if (!ms) return void skip('ไม่มีรหัส');
    if (seen.has(ms)) return void skip('รหัสซ้ำในไฟล์');
    seen.add(ms);
    if (!(r > 0) && !(a > 0)) return void skip('ไม่มีค่าเชียร์');
    if (!isUuid(id)) return void skip('ยังไม่มีในข้อมูลหลัก');
    if (a > maxPack) { skip(`จำนวนเงินต่อลังเกิน ${maxPack} (ค่าผิดปกติ ไม่ยกมา)`); a = 0; }
    if (a > 0 && (!packUnit || !(pf > 0))) { skip('มีจำนวนเงินแต่ไม่มีหน่วยลัง'); a = 0; }
    const ok = r > 0 && !!unit && unit.length <= 60 && f > 0 && r <= 100000;
    if (r > 0 && !ok) skip('ไม่มีหน่วยขาย');
    const base = { msCode: ms, productId: id, productCode: code || ms, name: (name || ms).slice(0, 250) };
    if (ok) rows.push({ ...base, ref: `ms:${ms}:sale`, unitName: unit, factor: f, amount: r2(r), from: 'rate' });
    if (a > 0) {
      const both = ok && Math.abs(pf - f) > 1e-9;
      const amount = r2(a + (both ? (r * pf) / f : 0));
      // ลังกับหน่วยขายเป็นหน่วยเดียวกัน = รวมเป็นอัตราเดียว
      if (ok && !both) rows[rows.length - 1] = { ...rows[rows.length - 1], amount: r2(r + a), from: 'both' };
      else rows.push({ ...base, ref: `ms:${ms}:pack`, unitName: packUnit.slice(0, 60), factor: pf, amount, from: both ? 'both' : 'pack' });
    }
  });
  return { rows, skipped };
}

async function main() {
  const file = opt('csv');
  if (!file) throw new Error('ต้องระบุ --csv=<commissions.csv>');
  const start = opt('start') || new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) throw new Error('--start ต้องเป็น YYYY-MM-DD');
  const maxPack = Number(opt('max-pack') || 1000);
  const { rows, skipped } = toCommissionRows(parseCsv(readFileSync(file, 'utf8')), maxPack);
  const why: Record<string, number> = {};
  for (const s of skipped) why[s.why] = (why[s.why] || 0) + 1;
  console.log(`ไฟล์: ${rows.length} อัตราที่นำเข้าได้ (ต่อหน่วยขาย ${rows.filter((r) => r.from === 'rate').length} · ต่อลัง ${rows.filter((r) => r.from === 'pack').length} · รวมสองช่อง ${rows.filter((r) => r.from === 'both').length}) · ข้าม ${skipped.length}${skipped.length ? ` (${Object.entries(why).map(([k, v]) => `${k} ${v}`).join(' · ')})` : ''}`);
  console.log(`เริ่ม ${start} · ไม่มีวันหมด · ชนิด ร้าน (คนขายได้เต็ม)`);
  const url = process.env.SALES_DATABASE_URL || process.env.DATABASE_URL;
  if (!url) throw new Error('ต้องตั้ง SALES_DATABASE_URL');
  const db = new PrismaClient({ datasources: { db: { url } } });
  try {
    const existing = await db.commissionRate.findMany();
    const refs = new Set(existing.map((e) => e.sourceRef).filter(Boolean));
    const current: Pick<RateRow, 'productId' | 'factor' | 'kind' | 'supplierId' | 'startDate' | 'endDate'>[] = existing.map((e) => ({ productId: e.productId, factor: Number(e.factor), kind: e.kind as any, supplierId: e.supplierId, startDate: e.startDate.toISOString().slice(0, 10), endDate: e.endDate ? e.endDate.toISOString().slice(0, 10) : null }));
    const todo: CmRow[] = [];
    let dup = 0, clash = 0;
    for (const r of rows) {
      if (refs.has(r.ref)) { dup++; continue; }
      const me = { productId: r.productId, factor: r.factor, kind: 'shop' as const, supplierId: null, startDate: start, endDate: null };
      if (current.some((c) => overlaps(me, c))) { clash++; continue; }
      todo.push(r);
      current.push(me);
    }
    console.log(`จะสร้าง ${todo.length} · มีอยู่แล้ว ${dup} · ชนกับอัตราที่ตั้งในระบบ ${clash}`);
    if (!APPLY) return console.log('รายงานอย่างเดียว — ยังไม่เขียน DB (ใส่ --apply เพื่อสร้าง)');
    await db.$transaction(async (tx) => {
      for (const r of todo) {
        const row = await tx.commissionRate.create({
          data: { productId: r.productId, productCode: r.productCode, productName: r.name, unitName: r.unitName, factor: r.factor, amount: r.amount, kind: 'shop', sellerPct: 100, startDate: new Date(start), source: 'membersoft', sourceRef: r.ref, note: r.from === 'rate' ? 'ยกจาก MemberSoft (COMM_RATE ต่อหน่วยขาย)' : r.from === 'pack' ? 'ยกจาก MemberSoft (COMM_AMT ต่อลัง)' : 'ยกจาก MemberSoft (COMM_RATE + COMM_AMT รวม)', createdBy: 'import:membersoft' },
        });
        await tx.auditLog.create({ data: { actor: 'import:membersoft', entity: 'COMMISSION_RATE', entityRef: row.id, action: 'นำเข้าค่าเชียร์จาก MemberSoft', detail: { product: r.productCode, unit: r.unitName, amount: r.amount, startDate: start } } });
      }
    }, { timeout: 120_000 });
    console.log(`--apply: สร้าง ${todo.length}`);
  } finally {
    await db.$disconnect();
  }
}

if (require.main === module) main().catch((e) => { console.error(e.message || e); process.exit(1); });
