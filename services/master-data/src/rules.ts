// กฎของ master-data ที่ไม่แตะฐานข้อมูล (rules.spec.ts) — แบบ: docs/design/MASTER-DATA-DESIGN-v1.md

// ───────── หน่วยและตัวคูณ ─────────

export interface UnitDef {
  key: string; // id หรือ uom code ระหว่างสร้าง
  containsQty?: number | null;
  containsKey?: string | null; // null = หน่วยฐาน
}

// "1 ลัง = 24 โหล, 1 โหล = 12 แพ็ค, 1 แพ็ค = 6 ขวด" → { ขวด:1, แพ็ค:6, โหล:72, ลัง:1728 }
// ตรวจ: มีหน่วยฐาน 1 ตัว, อ้างหน่วยที่มีจริง, ไม่วน, contains_qty > 0
export function computeFactors(units: UnitDef[]): Record<string, number> {
  const byKey = new Map(units.map((u) => [u.key, u]));
  if (byKey.size !== units.length) throw new Error('มีหน่วยซ้ำกัน');
  const bases = units.filter((u) => !u.containsKey);
  if (bases.length !== 1) throw new Error('ต้องมีหน่วยเล็กสุด (หน่วยฐาน) 1 หน่วยพอดี');
  const out: Record<string, number> = {};
  const visit = (key: string, path: string[]): number => {
    if (out[key] !== undefined) return out[key];
    if (path.includes(key)) throw new Error(`หน่วยอ้างกันเป็นวง: ${[...path, key].join(' → ')}`);
    const u = byKey.get(key);
    if (!u) throw new Error(`ไม่พบหน่วย ${key}`);
    if (!u.containsKey) return (out[key] = 1);
    const q = Number(u.containsQty);
    if (!(q > 0)) throw new Error(`หน่วย ${key}: จำนวนที่บรรจุต้องมากกว่า 0`);
    if (!byKey.has(u.containsKey)) throw new Error(`หน่วย ${key} อ้างหน่วย ${u.containsKey} ที่ไม่มี`);
    return (out[key] = round4(q * visit(u.containsKey, [...path, key])));
  };
  units.forEach((u) => visit(u.key, []));
  return out;
}

// แสดงจำนวนหน่วยฐานแบบแตกหน่วย: 3455 ขวด → "1 ลัง 23 โหล 11 แพ็ค 5 ขวด"
export function breakdown(qtyBase: number, units: { name: string; factor: number }[]): { name: string; qty: number }[] {
  const sorted = [...units].sort((a, b) => b.factor - a.factor);
  let rest = Math.round(qtyBase * 10000) / 10000;
  const sign = rest < 0 ? -1 : 1;
  rest = Math.abs(rest);
  return sorted.map((u, i) => {
    const last = i === sorted.length - 1;
    const q = last ? round4(rest / u.factor) : Math.floor(rest / u.factor + 1e-9);
    rest = round4(rest - q * u.factor);
    return { name: u.name, qty: sign * q };
  });
}

// ───────── รหัสและบาร์โค้ด ─────────

export const formatCode = (prefix: string, n: number | bigint, pad: number) => prefix + String(n).padStart(pad, '0');

// เลขตรวจสอบ GS1 (EAN-8/13, UPC-A, GTIN-14): น้ำหนัก 3,1 สลับจากขวา
export function gs1CheckDigit(body: string): number {
  if (!/^\d+$/.test(body)) throw new Error('ต้องเป็นตัวเลข');
  let sum = 0;
  for (let i = 0; i < body.length; i++) sum += Number(body[body.length - 1 - i]) * (i % 2 === 0 ? 3 : 1);
  return (10 - (sum % 10)) % 10;
}

export const isValidGs1 = (code: string) => /^\d{8}$|^\d{12,14}$/.test(code) && gs1CheckDigit(code.slice(0, -1)) === Number(code.slice(-1));

// EAN-13 ภายในร้าน: prefix (20 = GS1 restricted circulation) + รหัสสินค้า + ลำดับหน่วย 3 หลัก + check digit
export function internalEan13(prefix: string, productCode: string, unitSeq: number): string {
  const digits = 12 - prefix.length - 3;
  if (!/^\d{2,3}$/.test(prefix)) throw new Error('internal_barcode_prefix ต้องเป็นตัวเลข 2–3 หลัก');
  if (!new RegExp(`^\\d{1,${digits}}$`).test(productCode)) throw new Error(`รหัสสินค้า ${productCode} ใช้ออกบาร์โค้ดภายในไม่ได้ (ต้องเป็นตัวเลขไม่เกิน ${digits} หลัก)`);
  if (!(unitSeq >= 1 && unitSeq <= 999)) throw new Error('ลำดับหน่วยต้องอยู่ระหว่าง 1–999');
  const body = prefix + productCode.padStart(digits, '0') + String(unitSeq).padStart(3, '0');
  return body + gs1CheckDigit(body);
}

export function barcodeKind(code: string): 'ean13' | 'ean8' | 'upca' | 'qr' {
  if (/^\d{13}$/.test(code)) return 'ean13';
  if (/^\d{8}$/.test(code)) return 'ean8';
  if (/^\d{12}$/.test(code)) return 'upca';
  return 'qr';
}

// เครื่องยิงที่ค้างแป้นภาษาไทยพิมพ์ "ๅ/-ภถุึคตจ" แทน 1–0 → แปลงกลับ (เหมือน inventory)
const TH_DIGITS: Record<string, string> = { 'ๅ': '1', '/': '2', '-': '3', 'ภ': '4', 'ถ': '5', 'ุ': '6', 'ึ': '7', 'ค': '8', 'ต': '9', 'จ': '0' };
export function normBarcode(raw: string): string {
  const t = String(raw || '').trim().replace(/\s+/g, '');
  if (/^[0-9ๅ/\-ภถุึคตจ]+$/.test(t) && /[ๅภถุึคตจ]/.test(t)) return t.replace(/[ๅ/\-ภถุึคตจ]/g, (ch) => TH_DIGITS[ch]);
  return t;
}

// GS1 element string จาก DataMatrix/GS1-128: (01) GTIN, (10) lot, (17) วันหมดอายุ YYMMDD, (11) วันผลิต, (21) serial
// รองรับทั้งแบบมีวงเล็บ และแบบดิบที่คั่นด้วย GS (\x1d) — คืน null ถ้าไม่ใช่ GS1
export interface Gs1 { gtin?: string; lot?: string; exp?: string; mfg?: string; serial?: string }
const FIXED: Record<string, number> = { '01': 14, '11': 6, '17': 6 };
export function parseGs1(raw: string): Gs1 | null {
  let s = String(raw || '').trim().replace(/^\]d2|^\]C1|^\]Q3/, '');
  if (s.includes('(')) s = s.replace(/\((\d{2})\)/g, '\x1d$1').replace(/^\x1d/, '');
  if (!/^(01|10|11|17|21)/.test(s) || s.length < 16) return null;
  const out: Gs1 = {};
  let i = 0;
  while (i < s.length) {
    if (s[i] === '\x1d') { i++; continue; }
    const ai = s.slice(i, i + 2);
    i += 2;
    let v: string;
    if (FIXED[ai]) { v = s.slice(i, i + FIXED[ai]); i += FIXED[ai]; }
    else if (ai === '10' || ai === '21') { const end = s.indexOf('\x1d', i); v = s.slice(i, end < 0 ? undefined : end).slice(0, 20); i = end < 0 ? s.length : end; }
    else return Object.keys(out).length ? out : null; // AI ที่ไม่รองรับ → หยุดอ่าน
    if (ai === '01') { if (!/^\d{14}$/.test(v)) return null; out.gtin = v; }
    if (ai === '10') out.lot = v;
    if (ai === '21') out.serial = v;
    if (ai === '17' || ai === '11') { const d = yymmdd(v); if (!d) return null; ai === '17' ? (out.exp = d) : (out.mfg = d); }
  }
  return out.gtin ? out : null;
}

// วันที่ 00 = วันสุดท้ายของเดือน (ตามมาตรฐาน GS1)
function yymmdd(v: string): string | null {
  if (!/^\d{6}$/.test(v)) return null;
  const y = 2000 + Number(v.slice(0, 2)), m = Number(v.slice(2, 4)), d0 = Number(v.slice(4, 6));
  if (m < 1 || m > 12) return null;
  const d = d0 === 0 ? new Date(Date.UTC(y, m, 0)).getUTCDate() : d0;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

// GTIN-14 → ตัวที่ใช้ค้นในตาราง barcode (EAN-13 ขึ้นต้นด้วย 0 ตัดออก)
export const gtinCandidates = (gtin: string) => Array.from(new Set([gtin, gtin.replace(/^0/, ''), gtin.replace(/^00/, '')]));

// ───────── ราคา ─────────

export interface PriceUnit { id: string; factor: number }
export interface LevelRow { id: string; unitId: string; minQty: number; price: number }
export interface SpecialRow { id: string; priceUnitId: string; price: number; conditionUnitId: string | null; minQty: number }
export type PriceSource = 'CUSTOMER_SPECIAL' | 'LEVEL' | 'COMPUTED';

export interface ResolvedPrice {
  price: number; // ต่อหน่วยที่ขาย
  source: PriceSource;
  rowId: string;
  fromUnitId: string; // หน่วยที่ราคาตั้งไว้ (COMPUTED/พิเศษอาจไม่ใช่หน่วยที่ขาย)
  levelPrice: number | null; // ราคาระดับปกติของหน่วยนี้ (ไว้เทียบ)
  pricePerBase: number;
}

export const round2 = (x: number) => Math.round((x + Number.EPSILON) * 100) / 100;
export const round4 = (x: number) => Math.round((x + Number.EPSILON) * 10000) / 10000;

// ราคาระดับ (ตรงหน่วย หรือคำนวณจากหน่วยเล็กที่ใหญ่ที่สุดที่มีราคา)
function levelFor(units: PriceUnit[], target: PriceUnit, qty: number, rows: LevelRow[], fallback: boolean) {
  const pick = (unitId: string, q: number) =>
    rows.filter((r) => r.unitId === unitId && r.minQty <= q + 1e-9).sort((a, b) => b.minQty - a.minQty)[0];
  const own = pick(target.id, qty);
  if (own) return { price: own.price, source: 'LEVEL' as PriceSource, rowId: own.id, fromUnitId: target.id };
  if (!fallback) return null;
  const smaller = units.filter((u) => u.factor < target.factor).sort((a, b) => b.factor - a.factor);
  for (const u of smaller) {
    const ratio = target.factor / u.factor;
    const r = pick(u.id, qty * ratio); // ซื้อ 2 ลัง = 48 โหล → ใช้ขั้นจำนวนของโหลได้
    if (r) return { price: round2(r.price * ratio), source: 'COMPUTED' as PriceSource, rowId: r.id, fromUnitId: u.id };
  }
  return null;
}

// ลำดับ (คำตอบผู้ใช้ 2026-12-08): ราคาพิเศษลูกค้าก่อนเสมอ แม้ราคาปกติถูกกว่า → ราคาระดับ → คำนวณจากหน่วยเล็ก
export function resolvePrice(args: {
  units: PriceUnit[];
  unitId: string;
  qty: number;
  levelRows: LevelRow[]; // เฉพาะระดับของลูกค้า/ช่องทาง ที่มีผล ณ วันนั้น
  specials: SpecialRow[]; // ราคาพิเศษที่ยังไม่ reset ของลูกค้านี้ สินค้านี้
  fallbackCompute: boolean;
}): ResolvedPrice | null {
  const target = args.units.find((u) => u.id === args.unitId);
  if (!target) throw new Error('หน่วยนี้ไม่ใช่ของสินค้านี้');
  const f = (id: string) => args.units.find((u) => u.id === id)?.factor;
  const level = levelFor(args.units, target, args.qty, args.levelRows, args.fallbackCompute);
  const levelPrice = level ? level.price : null;

  const eligible = args.specials
    .filter((s) => f(s.priceUnitId) && (!s.conditionUnitId || f(s.conditionUnitId)))
    .filter((s) => {
      if (s.conditionUnitId) return s.conditionUnitId === target.id && args.qty >= s.minQty - 1e-9;
      return (args.qty * target.factor) / f(s.priceUnitId)! >= s.minQty - 1e-9;
    })
    // เงื่อนไขตรงหน่วยก่อน → ขั้นจำนวนสูงกว่าก่อน → ถูกกว่าก่อน (ต่อหน่วยฐาน)
    .sort((a, b) => Number(!!b.conditionUnitId) - Number(!!a.conditionUnitId) || b.minQty - a.minQty || a.price / f(a.priceUnitId)! - b.price / f(b.priceUnitId)!);
  const sp = eligible[0];
  if (sp) {
    const price = round2((sp.price * target.factor) / f(sp.priceUnitId)!);
    return { price, source: 'CUSTOMER_SPECIAL', rowId: sp.id, fromUnitId: sp.priceUnitId, levelPrice, pricePerBase: round4(price / target.factor) };
  }
  if (!level) return null;
  return { ...level, levelPrice, pricePerBase: round4(level.price / target.factor) };
}

// ราคาก่อน VAT ต่อหน่วยฐาน — ใช้เทียบต้นทุน (ต้นทุนใน inventory เป็นก่อน VAT)
export const exVat = (price: number, includesVat: boolean, rate: number) => (includesVat && rate > 0 ? price / (1 + rate / 100) : price);

export function belowCost(pricePerBase: number, includesVat: boolean, vatRate: number, avgCostPerBase: number | null | undefined): boolean {
  if (avgCostPerBase === null || avgCostPerBase === undefined || !(avgCostPerBase > 0)) return false;
  return round4(exVat(pricePerBase, includesVat, vatRate)) < round4(avgCostPerBase);
}

// ช่วยตั้งราคาหน่วยใหญ่: ราคาหน่วยเล็ก × อัตราส่วน − ส่วนลด% แล้วปัดตามขั้น (เช่น 1, 5, 10 บาท)
export function suggestPrice(smallPrice: number, ratio: number, discountPct = 0, roundTo = 0): number {
  const raw = smallPrice * ratio * (1 - discountPct / 100);
  return roundTo > 0 ? Math.round(raw / roundTo) * roundTo : round2(raw);
}

// ───────── หมวดหมู่ ─────────
export const childPath = (parentPath: string | null, id: string) => `${parentPath || '/'}${id}/`;
