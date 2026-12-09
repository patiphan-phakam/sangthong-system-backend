// แต้มสะสม: คิดแต้ม (pure, มี unit test) + ตัด/คืน/หมดอายุ (ใน transaction)
// แต้มคงเหลือ = ผลรวม loyalty_ledger (append-only); loyalty_lot = ก้อนแต้มที่ได้ ใช้ตัดก่อน-หลังตามวันหมดอายุ
import { Tx } from './common/prisma.service';
import { r2 } from './rules';

export type Op = 'mul' | 'add' | 'sub' | 'none';
export interface RuleCond {
  productCodes?: string[];
  categoryIds?: string[];
  brands?: string[];
  customerTypes?: string[];
  customerGroupIds?: string[];
  weekdays?: number[]; // 0 = อาทิตย์
  dateFrom?: string | null; // YYYY-MM-DD (เวลาไทย)
  dateTo?: string | null;
  minBill?: number | null;
}
export interface Rule { id?: string; name: string; target: 'line' | 'bill'; cond: RuleCond; op: Op; value: number; stop: boolean }
export interface Program { earnPerBaht: number; rounding: 'floor' | 'round' | 'none'; redeemValue: number; redeemMin: number; redeemMaxPct: number; eligibleTypes: string[] | null }
export interface EarnLine { productCode: string; categoryIds: string[]; brand: string | null; amount: number }
export interface EarnCtx { customerType: string | null; groupIds: string[]; billTotal: number; date: string; weekday: number }

const has = (list: unknown[] | undefined, v: unknown) => !list || !list.length || list.includes(v as never);
const custOk = (c: RuleCond, x: EarnCtx) =>
  has(c.customerTypes, x.customerType) && (!c.customerGroupIds?.length || c.customerGroupIds.some((g) => x.groupIds.includes(g)));
const timeOk = (c: RuleCond, x: EarnCtx) =>
  has(c.weekdays, x.weekday) && (!c.dateFrom || x.date >= c.dateFrom) && (!c.dateTo || x.date <= c.dateTo) && (c.minBill == null || x.billTotal >= Number(c.minBill));
const lineOk = (c: RuleCond, l: EarnLine) =>
  has(c.productCodes, l.productCode) && has(c.brands, l.brand) && (!c.categoryIds?.length || c.categoryIds.some((id) => l.categoryIds.includes(id)));
function apply(p: number, op: Op, v: number) {
  if (op === 'mul') return p * v;
  if (op === 'add') return p + v;
  if (op === 'sub') return p - v;
  return 0;
}
export function roundPoints(p: number, mode: Program['rounding']) {
  const x = Math.max(0, p);
  if (mode === 'floor') return Math.floor(x + 1e-9);
  if (mode === 'round') return Math.round(x);
  return Math.floor(x * 100 + 1e-6) / 100;
}

// แต้มที่ได้: ต่อบรรทัด = ยอดบรรทัด ÷ บาทต่อแต้ม → กฎ "รายสินค้า" ตามลำดับ → รวม → กฎ "ทั้งบิล" ตามลำดับ → ปัดตามโปรแกรม
// ทุกกฎที่เข้าเงื่อนไขทำต่อกันตามลำดับ (× + −); "ไม่ให้แต้ม" = 0; stop = ไม่ดูกฎถัดไป
export function earnPoints(prog: Program, rules: Rule[], lines: EarnLine[], x: EarnCtx) {
  const applied: { rule: string; target: string; line?: number }[] = [];
  const per = lines.map((l, i) => {
    let p = prog.earnPerBaht > 0 ? l.amount / prog.earnPerBaht : 0;
    for (const r of rules.filter((r) => r.target === 'line')) {
      if (!(lineOk(r.cond, l) && custOk(r.cond, x) && timeOk(r.cond, x))) continue;
      p = apply(p, r.op, Number(r.value));
      applied.push({ rule: r.name, target: 'line', line: i + 1 });
      if (r.stop || r.op === 'none') break;
    }
    return Math.max(0, p);
  });
  let total = per.reduce((s, p) => s + p, 0);
  for (const r of rules.filter((r) => r.target === 'bill')) {
    if (!(custOk(r.cond, x) && timeOk(r.cond, x))) continue;
    total = apply(total, r.op, Number(r.value));
    applied.push({ rule: r.name, target: 'bill' });
    if (r.stop || r.op === 'none') break;
  }
  return { points: roundPoints(total, prog.rounding), perLine: per.map((p) => r2(p)), applied };
}

// ใช้แต้ม: คืนส่วนลด หรือ error
export function redeemCheck(prog: Program, points: number, balance: number, billTotal: number): { discount: number; error?: string } {
  if (!points) return { discount: 0 };
  if (!(points > 0)) return { discount: 0, error: 'จำนวนแต้มไม่ถูกต้อง' };
  if (points < prog.redeemMin) return { discount: 0, error: `ใช้ได้ขั้นต่ำ ${prog.redeemMin} แต้ม` };
  if (points > balance + 1e-9) return { discount: 0, error: `แต้มไม่พอ (มี ${balance})` };
  const discount = r2(points * prog.redeemValue);
  const max = r2((billTotal * prog.redeemMaxPct) / 100);
  if (discount > max + 1e-9) return { discount: 0, error: `ใช้แต้มลดได้ไม่เกิน ${prog.redeemMaxPct}% ของบิล (${max.toFixed(2)} บาท)` };
  return { discount };
}

// วันหมดอายุของแต้มที่ได้วันนี้
export function expiryOf(mode: string, months: number | null, at: Date): Date | null {
  if (mode === 'months' && months) {
    const d = new Date(at);
    d.setUTCMonth(d.getUTCMonth() + months);
    return d;
  }
  if (mode === 'year_end') {
    // สิ้นปี (เวลาไทย) + n ปี (months ใช้เป็นจำนวนปีที่เลื่อน, ว่าง = ปีนี้)
    const y = new Date(at.getTime() + 7 * 3600e3).getUTCFullYear() + (months || 0);
    return new Date(Date.UTC(y, 11, 31, 16, 59, 59)); // 23:59:59 วันที่ 31 ธ.ค. เวลาไทย
  }
  return null;
}

// ---------- ฐานข้อมูล ----------
export async function expireDue(tx: Tx, customerId: string, now: Date, by: string) {
  const lots = await (tx as any).loyaltyLot.findMany({ where: { customerId, remaining: { gt: 0 }, expiresAt: { lte: now } } });
  for (const lot of lots) {
    await (tx as any).loyaltyLot.update({ where: { id: lot.id }, data: { remaining: 0 } });
    await (tx as any).loyaltyLedger.create({ data: { customerId, kind: 'expire', points: -Number(lot.remaining), lotId: lot.id, by, reason: `แต้มหมดอายุ ${lot.expiresAt.toISOString().slice(0, 10)}` } });
  }
}
export async function balanceOf(tx: Tx, customerId: string) {
  const r = await (tx as any).loyaltyLedger.aggregate({ where: { customerId }, _sum: { points: true } });
  return r2(Number(r._sum.points || 0));
}
// ตัดแต้มจากก้อนที่หมดอายุก่อน (ไม่มีวันหมดอายุ = ท้ายสุด) — คืนรายการที่ตัด
export async function consumeLots(tx: Tx, customerId: string, points: number) {
  const lots = (await (tx as any).loyaltyLot.findMany({ where: { customerId, remaining: { gt: 0 } }, orderBy: { earnedAt: 'asc' } })).sort(
    (a: any, b: any) => (a.expiresAt ? a.expiresAt.getTime() : Infinity) - (b.expiresAt ? b.expiresAt.getTime() : Infinity),
  );
  const used: { lotId: string; points: number }[] = [];
  let left = points;
  for (const lot of lots) {
    if (left <= 0) break;
    const cut = r2(Math.min(Number(lot.remaining), left));
    await (tx as any).loyaltyLot.update({ where: { id: lot.id }, data: { remaining: { decrement: cut } } });
    used.push({ lotId: lot.id, points: cut });
    left = r2(left - cut);
  }
  return used;
}

// แต้มที่ใช้ได้ตอนนี้ = ยอดในสมุด − ก้อนที่ถึงวันหมดอายุแล้วแต่ยังไม่ได้ลงสมุด
export async function availableBalance(db: Tx, customerId: string, now: Date) {
  const [bal, due] = await Promise.all([
    balanceOf(db, customerId),
    (db as any).loyaltyLot.aggregate({ where: { customerId, remaining: { gt: 0 }, expiresAt: { lte: now } }, _sum: { remaining: true } }),
  ]);
  return r2(bal - Number(due._sum.remaining || 0));
}

// ล็อกตามลูกค้า กันสองเครื่องใช้แต้มพร้อมกัน
export const lockCustomer = (tx: Tx, customerId: string) => (tx as any).$executeRawUnsafe('SELECT pg_advisory_xact_lock(hashtext($1))', `loyalty:${customerId}`);

export async function earnLot(tx: Tx, p: { customerId: string; points: number; program: any; at: Date; saleId?: string | null; docNo?: string | null; kind: 'earn' | 'adjust'; reason?: string | null; by: string }) {
  const lot = await (tx as any).loyaltyLot.create({ data: { customerId: p.customerId, earnedAt: p.at, expiresAt: expiryOf(p.program.expiryMode, p.program.expiryMonths, p.at), points: p.points, remaining: p.points, saleId: p.saleId ?? null } });
  await (tx as any).loyaltyLedger.create({ data: { customerId: p.customerId, kind: p.kind, points: p.points, saleId: p.saleId ?? null, docNo: p.docNo ?? null, lotId: lot.id, reason: p.reason ?? null, by: p.by } });
  return lot;
}

export const toProgram = (p: any): Program => ({
  earnPerBaht: Number(p.earnPerBaht), rounding: p.rounding, redeemValue: Number(p.redeemValue), redeemMin: Number(p.redeemMin), redeemMaxPct: Number(p.redeemMaxPct),
  eligibleTypes: Array.isArray(p.eligibleTypes) && p.eligibleTypes.length ? p.eligibleTypes : null,
});
export const toRule = (r: any): Rule => ({ id: r.id, name: r.name, target: r.target, cond: r.cond || {}, op: r.op, value: Number(r.value), stop: r.stop });

// ---------- ตรวจค่าที่ตั้ง ----------
const strList = (v: unknown, max = 200) => (Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean).slice(0, max) : undefined);
export function checkProgram(b: any): { error?: string; data?: any } {
  const n = (v: unknown) => Number(v);
  const d: any = {};
  if (b.name !== undefined) { if (!String(b.name).trim() || String(b.name).length > 100) return { error: 'ชื่อโปรแกรม 1–100 ตัวอักษร' }; d.name = String(b.name).trim(); }
  if (b.active !== undefined) d.active = !!b.active;
  if (b.earnPerBaht !== undefined) { if (!(n(b.earnPerBaht) > 0)) return { error: 'ทุกกี่บาทได้ 1 แต้ม ต้องมากกว่า 0' }; d.earnPerBaht = n(b.earnPerBaht); }
  if (b.rounding !== undefined) { if (!['floor', 'round', 'none'].includes(b.rounding)) return { error: 'การปัดแต้ม: floor / round / none' }; d.rounding = b.rounding; }
  if (b.redeemValue !== undefined) { if (!(n(b.redeemValue) >= 0)) return { error: 'มูลค่าแต้มต้องไม่ติดลบ' }; d.redeemValue = n(b.redeemValue); }
  if (b.redeemMin !== undefined) { if (!(n(b.redeemMin) >= 0)) return { error: 'แต้มขั้นต่ำต้องไม่ติดลบ' }; d.redeemMin = n(b.redeemMin); }
  if (b.redeemMaxPct !== undefined) { if (!(n(b.redeemMaxPct) > 0 && n(b.redeemMaxPct) <= 100)) return { error: 'ใช้แต้มลดได้สูงสุด 1–100%' }; d.redeemMaxPct = n(b.redeemMaxPct); }
  if (b.expiryMode !== undefined) { if (!['never', 'months', 'year_end'].includes(b.expiryMode)) return { error: 'หมดอายุ: never / months / year_end' }; d.expiryMode = b.expiryMode; }
  if (b.expiryMonths !== undefined) { const m = b.expiryMonths === null || b.expiryMonths === '' ? null : n(b.expiryMonths); if (m !== null && !(Number.isInteger(m) && m >= 0 && m <= 120)) return { error: 'จำนวนเดือน/ปี 0–120' }; d.expiryMonths = m; }
  if ((b.expiryMode ?? null) === 'months' && !(n(b.expiryMonths) > 0)) return { error: 'หมดอายุแบบนับเดือน ต้องระบุจำนวนเดือน' };
  if (b.eligibleTypes !== undefined) d.eligibleTypes = b.eligibleTypes === null ? null : strList(b.eligibleTypes, 50);
  return { data: d };
}
export function checkRule(b: any, partial: boolean): { error?: string; data?: any } {
  const d: any = {};
  if (!partial || b.name !== undefined) { const s = String(b.name ?? '').trim(); if (!s || s.length > 150) return { error: 'ชื่อกฎ 1–150 ตัวอักษร' }; d.name = s; }
  if (!partial || b.target !== undefined) { if (!['line', 'bill'].includes(b.target)) return { error: 'กฎใช้กับ line (รายสินค้า) หรือ bill (ทั้งบิล)' }; d.target = b.target; }
  if (!partial || b.op !== undefined) { if (!['mul', 'add', 'sub', 'none'].includes(b.op)) return { error: 'การคิด: mul (×) / add (+) / sub (−) / none (ไม่ให้แต้ม)' }; d.op = b.op; }
  if (!partial || b.value !== undefined) { const v = Number(b.value ?? 0); if (!(v >= 0 && v < 1e6)) return { error: 'ค่าของกฎต้องไม่ติดลบ' }; d.value = v; }
  if (b.sortOrder !== undefined) d.sortOrder = Math.trunc(Number(b.sortOrder) || 0);
  if (b.active !== undefined) d.active = !!b.active;
  if (b.stop !== undefined) d.stop = !!b.stop;
  if (!partial || b.cond !== undefined) {
    const c = b.cond || {};
    if (typeof c !== 'object' || Array.isArray(c)) return { error: 'เงื่อนไขไม่ถูกต้อง' };
    const out: RuleCond = {};
    for (const k of ['productCodes', 'categoryIds', 'brands', 'customerTypes', 'customerGroupIds'] as const) { const l = strList(c[k]); if (l?.length) out[k] = l; }
    if (Array.isArray(c.weekdays) && c.weekdays.length) {
      const w = c.weekdays.map(Number);
      if (w.some((x: number) => !(Number.isInteger(x) && x >= 0 && x <= 6))) return { error: 'วันในสัปดาห์ 0 (อาทิตย์) – 6 (เสาร์)' };
      out.weekdays = Array.from(new Set(w));
    }
    for (const k of ['dateFrom', 'dateTo'] as const) if (c[k]) { if (!/^\d{4}-\d{2}-\d{2}$/.test(String(c[k]))) return { error: 'วันที่ใช้รูปแบบ YYYY-MM-DD' }; out[k] = String(c[k]); }
    if (out.dateFrom && out.dateTo && out.dateFrom > out.dateTo) return { error: 'วันเริ่มต้องไม่หลังวันสิ้นสุด' };
    if (c.minBill !== undefined && c.minBill !== null && c.minBill !== '') { const m = Number(c.minBill); if (!(m >= 0)) return { error: 'ยอดขั้นต่ำต้องไม่ติดลบ' }; out.minBill = m; }
    if ((d.target ?? b.target) === 'bill' && (out.productCodes || out.categoryIds || out.brands)) return { error: 'กฎทั้งบิลใช้เงื่อนไขสินค้า/หมวด/ยี่ห้อไม่ได้ — ใช้กฎรายสินค้า' };
    d.cond = out;
  }
  return { data: d };
}

// ข้อมูลสุขภาพ: ตรวจรูปแบบ
export function checkHealth(b: any): { error?: string; data?: any } {
  const list = (v: unknown, what: string) => {
    if (v === undefined) return undefined;
    if (!Array.isArray(v) || v.length > 50) throw new Error(`${what}: ไม่เกิน 50 รายการ`);
    return v.map((x: any) => {
      const name = String(x?.name ?? '').trim();
      if (!name || name.length > 150) throw new Error(`${what}: ชื่อ 1–150 ตัวอักษร`);
      const o: any = { name };
      for (const k of ['ingredientId', 'reaction', 'severity', 'note']) if (x?.[k]) o[k] = String(x[k]).slice(0, 300);
      return o;
    });
  };
  try {
    const d: any = {};
    const a = list(b?.allergies, 'แพ้ยา');
    const c = list(b?.conditions, 'โรคประจำตัว');
    if (a) d.allergies = a;
    if (c) d.conditions = c;
    if (b?.note !== undefined) d.note = b.note ? String(b.note).slice(0, 1000) : null;
    return { data: d };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

// แพ้ยา: ตรงตัวยา (ingredientId) หรือชื่อแพ้ (≥ 3 ตัว) อยู่ในชื่อสามัญ/ชื่อสินค้า
export function allergyHits(allergies: any[], product: { nameTh?: string; nameEn?: string; ingredients?: { id: string; genericName?: string; nameTh?: string | null }[] } | null) {
  if (!product || !allergies?.length) return [];
  const names = [product.nameTh, product.nameEn, ...(product.ingredients || []).flatMap((i) => [i.genericName, i.nameTh])].filter(Boolean).map((s) => String(s).toLowerCase());
  return allergies.filter((a) => (a.ingredientId && (product.ingredients || []).some((i) => i.id === a.ingredientId)) || (String(a.name).trim().length >= 3 && names.some((n) => n.includes(String(a.name).trim().toLowerCase()))));
}
