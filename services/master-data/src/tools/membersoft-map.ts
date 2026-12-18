// กฎแปลงข้อมูล MemberSoft (.DBF) → ข้อมูลหลักระบบใหม่ — ฟังก์ชันล้วน มี unit test (membersoft-map.spec.ts)
// ความหมายช่อง: requirement-knowledge/10-validation/ANALYSIS-0003-membersoft-data-2026-12-14.md (§1–§6, §11)
// ข้อที่ยังรอคำตอบ VPACK-012 (Q-0243–Q-0250) เป็นตัวเลือกบรรทัดคำสั่ง ไม่ฝังในกฎ
import { checkBarcode, normName } from './core-map';

// ---------- รหัส ----------
// ecommerce/core ตัด 0 หน้ารหัสตัวเลข (01004 → 1004) — ใช้จับคู่เท่านั้น legacy_code เก็บรหัสเต็มของ MemberSoft
export const matchKey = (id: unknown): string => {
  const s = String(id ?? '').trim();
  return /^\d+$/.test(s) ? s.replace(/^0+(?=\d)/, '') : s;
};

// เทียบชื่อ: ไม่สนช่องว่าง (คำนำหน้า+ชื่อ ติดกัน/แยกกัน) · sameNameLoose = ต่างแค่เครื่องหมาย ' " . หรือป้าย (ยกเลิก) — ecommerce ตัดเครื่องหมายบางตัวออก
export const sameName = (a: unknown, b: unknown) => String(a ?? '').replace(/\s+/g, '') === String(b ?? '').replace(/\s+/g, '');
const loose = (x: unknown) => String(x ?? '').replace(/\((ยกเลิก|เลิกผลิต)\)/g, '').replace(/[\s'"`.,\-()*]+/g, '').toLowerCase();
export const sameNameLoose = (a: unknown, b: unknown) => loose(a) === loose(b);
// ความเหมือนของชื่อ 0–1 (Levenshtein บนชื่อที่ตัดเครื่องหมาย/ป้ายยกเลิก) — < NAME_RISK = รหัสเดียวกันอาจเป็นคนละสินค้า (รหัสของแถมถูกใช้ซ้ำ)
// SRC-0090: นำเข้าใช้ค่า MemberSoft ทับ ยกเว้นกลุ่มนี้ที่ร้านต้องดูก่อน
export const NAME_RISK = 0.6;
export function nameSimilarity(a: unknown, b: unknown): number {
  const x = [...loose(a)];
  const y = [...loose(b)];
  if (!x.length && !y.length) return 1;
  let prev = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const cur = [i];
    for (let j = 1; j <= y.length; j++) cur.push(Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1)));
    prev = cur;
  }
  return 1 - prev[y.length] / Math.max(x.length, y.length);
}

// ---------- สินค้า ----------
export interface MsProduct {
  ID: string; NAME: string | null; ENG_NAME?: string | null; TYPE_1?: string | null; PR_GRP?: string | null; GEN_NAME?: string | null;
  UNIT_TYPE: string | null; UNIT_SA: string | null; QTY_P_SA: number | null; PACK_UNIT?: string | null; PACK_QTY1?: number | null;
  PRICE_1?: number | null; PRICE_2?: number | null; PRICE_3?: number | null; PRICE_4?: number | null; PRICE_6?: number | null; PRICE_7?: number | null;
  COST_PA?: number | null; BARCODE?: string | null; BARCODE2?: string | null; BARCODE3?: string | null;
  QTY_BAR1?: number | null; QTY_BAR2?: number | null; QTY_BAR3?: number | null;
  DESC1?: string | null; DESC2?: string | null; DESC3?: string | null; DESC4?: string | null; STK_ORDER?: number | null; EXPIRE?: number | null;
}

export const CANCELLED = /\((ยกเลิก|เลิกผลิต)\)/;
export const isCancelled = (name: unknown) => CANCELLED.test(String(name ?? ''));

// ข้อเสนอ ANALYSIS-0003 §9 / VPACK-012 D-04 (ยังไม่ยืนยัน): ประเภท 1018 "ของแถม" หรือชื่อขึ้นต้น "แถม" → ของแถมเท่านั้น · 1025/Reward "ของรางวัล" หรือชื่อมี "รางวัล" → ไม่ขาย
export function msSaleMode(name: unknown, type1: unknown): 'normal' | 'freebie_only' | 'not_for_sale' {
  const n = normName(name);
  const t = String(type1 ?? '').replace(/[^\w]/g, '').toLowerCase();
  if (t === '1025' || t === 'reward' || n.includes('รางวัล')) return 'not_for_sale';
  if (t === '1018' || /^แถม/.test(n)) return 'freebie_only';
  return 'normal';
}

export interface MsUnit { name: string; factor: number; role: 'base' | 'sale' | 'pack' }
// หน่วย: UNIT_TYPE = หน่วยเล็กสุด (ตัวคูณ 1) · UNIT_SA × QTY_P_SA = หน่วยขาย/ซื้อ (UNIT_PA เท่ากันทุกตัว) · PACK_UNIT × PACK_QTY1 = ลัง (หน่วยเล็ก)
export function msUnits(p: MsProduct): { units: MsUnit[]; warnings: string[]; errors: string[] } {
  const warnings: string[] = [];
  const errors: string[] = [];
  const base = normName(p.UNIT_TYPE);
  if (!base) return { units: [], warnings, errors: ['ไม่มีหน่วยเล็กสุด (UNIT_TYPE)'] };
  const units: MsUnit[] = [{ name: base, factor: 1, role: 'base' }];
  const add = (name: string, factor: number, role: MsUnit['role'], what: string) => {
    if (!name || !factor || factor === 1 && name === base) return;
    if (!Number.isInteger(factor) || factor <= 1) {
      warnings.push(`${what} "${name}" ตัวคูณ ${factor} ใช้ไม่ได้ — ไม่สร้างหน่วยนี้`);
      return;
    }
    const sameName = units.find((u) => u.name === name);
    const sameFactor = units.find((u) => u.factor === factor);
    if (sameName && sameName.factor !== factor) {
      warnings.push(`${what} "${name}" ${factor} ชื่อซ้ำกับหน่วยตัวคูณ ${sameName.factor} — ไม่สร้างหน่วยนี้`);
      return;
    }
    if (sameName) return;
    if (sameFactor) {
      warnings.push(`${what} "${name}" ตัวคูณ ${factor} ซ้ำกับ "${sameFactor.name}" — ไม่สร้างหน่วยนี้`);
      return;
    }
    units.push({ name, factor, role });
  };
  const sa = normName(p.UNIT_SA);
  const qsa = Number(p.QTY_P_SA ?? 0);
  if (sa && sa !== base) {
    if (qsa > 1) add(sa, qsa, 'sale', 'หน่วยขาย');
    else warnings.push(`หน่วยขาย "${sa}" ต่างจากหน่วยเล็ก "${base}" แต่ตัวคูณ ${qsa || 'ว่าง'} — ถือว่าหน่วยขาย = หน่วยเล็ก`);
  }
  const pk = normName(p.PACK_UNIT);
  const qpk = Number(p.PACK_QTY1 ?? 0);
  if (qpk > 1) {
    if (!pk || !/[ก-๙a-z]/i.test(pk)) warnings.push(`ลัง ${qpk} ชื่อหน่วย "${pk}" ใช้ไม่ได้ — ไม่สร้างหน่วยนี้`);
    else add(pk, qpk, 'pack', 'ลัง');
  }
  units.sort((a, b) => a.factor - b.factor);
  return { units, warnings, errors };
}

// หน่วยที่ราคา PRICE_n ผูกอยู่ = หน่วยขาย (ถ้าสร้างไม่ได้ = หน่วยเล็ก)
export const saleUnit = (units: MsUnit[]) => units.find((u) => u.role === 'sale') ?? units[0];

export const MS_PRICE_LEVELS: [keyof MsProduct, string][] = [['PRICE_1', 'P1'], ['PRICE_2', 'P2'], ['PRICE_3', 'P3'], ['PRICE_4', 'P4'], ['PRICE_6', 'P6'], ['PRICE_7', 'P7']];

export function msPrices(p: MsProduct, units: MsUnit[]): { prices: { level: string; unit: string; factor: number; price: number }[]; warnings: string[] } {
  const u = saleUnit(units);
  const warnings: string[] = [];
  const prices: { level: string; unit: string; factor: number; price: number }[] = [];
  if (!u) return { prices, warnings };
  for (const [k, level] of MS_PRICE_LEVELS) {
    const v = Number(p[k] ?? 0);
    if (v < 0) warnings.push(`${level} ติดลบ ${v} — ไม่นำเข้า`);
    if (v > 0) prices.push({ level, unit: u.name, factor: u.factor, price: v });
  }
  const cost = Number(p.COST_PA ?? 0) * u.factor; // COST_PA = ต่อหน่วยเล็ก
  const p1 = prices.find((x) => x.level === 'P1');
  if (cost > 0 && p1 && p1.price < cost) warnings.push(`P1 ${p1.price} ต่ำกว่าทุนล่าสุด ${round2(cost)} ต่อ${u.name}`);
  return { prices, warnings };
}

// บาร์โค้ด 1–3: QTY_BARn = จำนวนหน่วยเล็กที่บาร์โค้ดแทน · 0/ว่าง = ไม่ระบุ → หน่วยเล็กสุด (Q-0239)
export function msBarcodes(p: MsProduct, units: MsUnit[]): { barcodes: { code: string; unit: string }[]; issues: string[]; warnings: string[] } {
  const out: { code: string; unit: string }[] = [];
  const issues: string[] = [];
  const warnings: string[] = [];
  const pairs: [unknown, unknown][] = [[p.BARCODE, p.QTY_BAR1], [p.BARCODE2, p.QTY_BAR2], [p.BARCODE3, p.QTY_BAR3]];
  for (const [raw, q] of pairs) {
    if (!normName(raw)) continue;
    const c = checkBarcode(String(raw).replace(/^[^0-9A-Za-z]+/, '')); // สระ/วรรณยุกต์ไทยติดหน้า (กดแป้นผิด)
    if (!c.code) {
      issues.push(`บาร์โค้ด ${c.why}`);
      continue;
    }
    if (out.some((b) => b.code === c.code)) continue;
    const qty = Number(q ?? 0);
    const unit = qty > 0 ? units.find((u) => u.factor === qty) : units[0];
    if (!unit) {
      issues.push(`บาร์โค้ด ${c.code} แทน ${qty} หน่วยเล็ก แต่สินค้าไม่มีหน่วยตัวคูณนี้ — ไม่นำเข้า`);
      continue;
    }
    if (!/^\d{8}$|^\d{12,14}$/.test(c.code)) warnings.push(`บาร์โค้ด ${c.code} ไม่ใช่ GTIN — นำเข้าเป็นรหัสภายใน`);
    out.push({ code: c.code, unit: unit.name });
  }
  return { barcodes: out, issues, warnings };
}

// ---------- ลูกค้า ----------
// TYPE = ระดับราคา: ขายปลีก → P4, ขายส่ง n → Pn (กฎเดิม LEGACY_PRICE_LEVEL + ขายส่ง 6/7)
export function msPriceLevel(type: unknown): string | null {
  const t = normName(type);
  if (t === 'ขายปลีก') return 'P4';
  const m = t.match(/^ขายส่ง\s*([1-7])$/);
  return m ? `P${m[1]}` : null;
}
// REGION → ประเภทลูกค้าใน master (01 ขายส่ง(website) ไม่มีประเภทตรง → ค่าเริ่มที่ตั้งได้)
export const MS_CUSTOMER_TYPE: Record<string, string> = { '02': 'RETAIL', '03': 'CLINIC', '04': 'PHARMACY' };

// วงเงิน 10,000,000 = ค่าตั้งต้นโปรแกรม (msystem.CR_AMT_C) ไม่ใช่วงเงินจริง (VPACK-012 D-05) → null = ไม่ตั้ง
export const msCreditLimit = (v: unknown, programDefault = 10_000_000): number | null => {
  const n = Number(v ?? 0);
  return n > 0 && n !== programDefault ? n : null;
};

export function msTaxId(raw: unknown): { taxId: string | null; why?: string } {
  const d = String(raw ?? '').replace(/\D/g, '');
  if (!d) return { taxId: null };
  if (d.length !== 13) return { taxId: null, why: `เลขภาษี "${normName(raw)}" ไม่ใช่ 13 หลัก` };
  return { taxId: d };
}
// REG_ID: "สำ…" = สำนักงานใหญ่ 00000 · ตัวเลข = สาขา 5 หลัก
export function msBranch(raw: unknown): string | null {
  const s = normName(raw);
  if (!s) return null;
  if (s.startsWith('สำ')) return '00000';
  const d = s.replace(/\D/g, '');
  return d && d.length <= 5 ? d.padStart(5, '0') : null;
}

// ---------- สต๊อกตั้งต้น ----------
export interface MsLot { lot: string | null; exp: string | null; qty: number; cost: number; date: string | null; vendor: string | null; doc: string | null }
// mode: lots = ใช้ล็อต (mstkmove) เมื่อผลรวมตรงยอดคลัง · ไม่ตรง → 1 ล็อตยอดคลัง (ทุน COST_PA) · total = ยอดคลังอย่างเดียวเสมอ
export function planStock(onHand: number, lots: MsLot[], costPa: number, mode: 'lots' | 'total', asOf: string) {
  const sum = round4(lots.reduce((s, l) => s + l.qty, 0));
  const notes: string[] = [];
  if (!(onHand > 0)) return { lines: [] as MsLot[], source: 'none' as const, sum, notes: onHand < 0 ? [`ยอดคลังติดลบ ${onHand} — ไม่นำเข้า`] : [] };
  if (mode === 'lots' && lots.length && Math.abs(sum - onHand) < 0.0001) {
    const expired = lots.filter((l) => l.exp && l.exp < asOf).length;
    if (expired) notes.push(`ล็อตหมดอายุแล้ว ${expired}`);
    return { lines: lots, source: 'lots' as const, sum, notes };
  }
  if (mode === 'lots') notes.push(lots.length ? `ผลรวมล็อต ${sum} ≠ ยอดคลัง ${onHand} — ใช้ยอดคลัง` : 'ไม่มีล็อต — ใช้ยอดคลัง');
  return { lines: [{ lot: null, exp: null, qty: onHand, cost: costPa, date: asOf, vendor: null, doc: null }], source: 'total' as const, sum, notes };
}

// วันหมดอายุเพี้ยน (00270225, 28000220) → null
export const validDate = (d: unknown): string | null => {
  const s = String(d ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const y = Number(s.slice(0, 4));
  const t = Date.parse(s + 'T00:00:00Z');
  return y >= 2000 && y <= 2100 && Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === s ? s : null;
};

export const round2 = (n: number) => Math.round(n * 100) / 100;
export const round4 = (n: number) => Math.round(n * 10000) / 10000;
