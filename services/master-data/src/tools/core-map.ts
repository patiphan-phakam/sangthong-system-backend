// กฎแปลงข้อมูลสินค้า/ลูกค้าของ core (ตาราง public เดิม) → master-data — ฟังก์ชันล้วน มี unit test (core-map.spec.ts)
// ความหมายช่องของ core (ยืนยันจากตัวอย่างข้อมูลจริงของพี่แจ็ค SRC-0048 + โค้ด core BillCheckDetail.service ~บรรทัด 552):
//   product_unit.unit_num       = จำนวนหน่วยเล็กสุดใน 1 หน่วยนี้ (ตัวคูณ)
//   product_unit.unit_num_price = ตัวหารราคา: ราคาของหน่วยนี้ = product_price.price ÷ unit_num_price
//                                 (ราคาใน product_price คือราคาของหน่วยที่ unit_num_price = 1 ซึ่งปกติเป็นหน่วยใหญ่สุด)
//   product_price.order_price   = ระดับราคา (customers_price.price_key) → master price_level "P<n>"
import { gs1CheckDigit, normBarcode, round4 } from '../rules';

export interface CoreUnit { unitName: string; unitNum: number; unitNumPrice: number | null }
export interface PlannedUnit {
  name: string; // ชื่อหน่วยหลังตัดช่องว่าง
  factor: number; // factor_to_base
  seq: number; // unit_seq (1 = หน่วยฐาน)
  containsSeq: number | null; // บรรจุหน่วย seq ไหน (null = หน่วยฐาน)
  containsQty: number | null;
  priceDivisor: number | null; // unit_num_price (null/0 = คิดราคาไม่ได้ → ให้ master คูณจากหน่วยเล็กเอง)
}

export const normName = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim();

// หน่วยของสินค้า 1 ตัว → ลำดับ/ตัวคูณ/หน่วยที่บรรจุ (ไม่ต้องเป็นสายเดียว: บรรจุหน่วยที่เล็กกว่าตัวใหญ่สุดที่หารลงตัว ไม่งั้นบรรจุหน่วยฐาน)
export function planUnits(rows: CoreUnit[]): { units: PlannedUnit[]; errors: string[] } {
  const errors: string[] = [];
  if (!rows.length) return { units: [], errors: ['ไม่มีหน่วย'] };
  const names = new Set<string>();
  for (const r of rows) {
    const n = normName(r.unitName);
    if (!n) errors.push('ชื่อหน่วยว่าง');
    else if (names.has(n)) errors.push(`หน่วย "${n}" ซ้ำ`);
    names.add(n);
    if (!Number.isInteger(Number(r.unitNum)) || Number(r.unitNum) <= 0) errors.push(`หน่วย "${n}" ตัวคูณ ${r.unitNum} ไม่ถูกต้อง`);
  }
  const sorted = [...rows].sort((a, b) => Number(a.unitNum) - Number(b.unitNum));
  const bases = sorted.filter((r) => Number(r.unitNum) === 1);
  if (bases.length !== 1) errors.push(bases.length ? `มีหน่วยตัวคูณ 1 มากกว่า 1 หน่วย (${bases.map((b) => normName(b.unitName)).join(', ')})` : 'ไม่มีหน่วยตัวคูณ 1 (หน่วยเล็กสุด)');
  const factors = sorted.map((r) => Number(r.unitNum));
  if (new Set(factors).size !== factors.length) errors.push('มีหน่วยตัวคูณเท่ากัน');
  if (errors.length) return { units: [], errors };
  const units: PlannedUnit[] = [];
  sorted.forEach((r, i) => {
    const factor = Number(r.unitNum);
    let containsSeq: number | null = null;
    let containsQty: number | null = null;
    if (i > 0) {
      const parent = [...units].reverse().find((u) => factor % u.factor === 0) ?? units[0];
      containsSeq = parent.seq;
      containsQty = factor / parent.factor;
    }
    const d = Number(r.unitNumPrice);
    units.push({ name: normName(r.unitName), factor, seq: i + 1, containsSeq, containsQty, priceDivisor: Number.isFinite(d) && d > 0 ? d : null });
  });
  return { units, errors };
}

// ราคาระดับเดียวของ core → ราคาต่อหน่วย (สูตรเดียวกับ core) + เตือนถ้าราคาต่อหน่วยฐานไม่เท่ากันทุกหน่วย (ต่างเกิน 1%)
export function unitPrices(price: number, units: PlannedUnit[]): { prices: { seq: number; price: number }[]; warning: string | null } {
  const prices = units.filter((u) => u.priceDivisor).map((u) => ({ seq: u.seq, price: round4(price / (u.priceDivisor as number)) }));
  const perBase = prices.map((p) => p.price / units.find((u) => u.seq === p.seq)!.factor);
  const lo = Math.min(...perBase);
  const hi = Math.max(...perBase);
  const warning = perBase.length > 1 && lo > 0 && (hi - lo) / lo > 0.01 ? `ราคาต่อหน่วยเล็กสุดไม่เท่ากันระหว่างหน่วย (${lo.toFixed(4)}–${hi.toFixed(4)}) — นำเข้าตามสูตรเดิมของ core` : null;
  return { prices, warning };
}

export const levelCode = (orderPrice: unknown): string | null => {
  const n = Number(orderPrice);
  return Number.isInteger(n) && n >= 1 && n <= 99 ? `P${n}` : null;
};

export const isUuidLike = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

// บาร์โค้ดจาก core: ตัดช่องว่าง/แป้นไทย, ความยาว 4–64, ตัวเลขยาว EAN/UPC ต้อง check digit ถูก — คืน null + เหตุผลถ้าใช้ไม่ได้
export function checkBarcode(raw: unknown): { code: string | null; why?: string } {
  const s = String(raw ?? '').trim();
  if (!s) return { code: null, why: 'ว่าง' };
  const code = normBarcode(s);
  if (code.length < 4 || code.length > 64) return { code: null, why: `"${s}" ยาวไม่อยู่ใน 4–64` };
  if (/^\d{8}$|^\d{12,14}$/.test(code) && gs1CheckDigit(code.slice(0, -1)) !== Number(code.slice(-1))) return { code: null, why: `${code} เลขตรวจสอบไม่ถูก` };
  return { code };
}

// ชื่อเรียกอื่นจาก name_keyword (คั่นด้วย , ; | หรือขึ้นบรรทัด) — ตัดตัวที่ซ้ำกับชื่อสินค้า
export function aliasesOf(keyword: unknown, names: unknown[]): string[] {
  const own = new Set(names.map((n) => normName(n).toLowerCase()).filter(Boolean));
  const out = new Set<string>();
  for (const part of String(keyword ?? '').split(/[,;|\n]/)) {
    const a = normName(part).slice(0, 250);
    if (a.length >= 2 && !own.has(a.toLowerCase())) out.add(a);
  }
  return [...out].slice(0, 20);
}

// ลูกค้า: ชื่อที่แสดง / ประเภทบุคคล-นิติบุคคล / พิกัด
export function customerNames(c: { titleName?: string | null; firstName?: string | null; lastName?: string | null; storeName?: string | null }) {
  const person = normName([c.titleName, c.firstName, c.lastName].filter(Boolean).join(' '));
  const store = normName(c.storeName);
  return { display: (store || person).slice(0, 250), person: person.slice(0, 150), kind: store ? ('org' as const) : ('person' as const) };
}

export function validLatLng(lat: unknown, lng: unknown): { lat: number; lng: number } | null {
  const a = Number(lat);
  const b = Number(lng);
  if (lat === null || lng === null || lat === undefined || lng === undefined || !Number.isFinite(a) || !Number.isFinite(b)) return null;
  if (a === 0 && b === 0) return null;
  if (a < -90 || a > 90 || b < -180 || b > 180) return null;
  return { lat: Math.round(a * 1e6) / 1e6, lng: Math.round(b * 1e6) / 1e6 };
}

// ประเภทลูกค้าของ core/ecommerce (customers_type.name) → รหัส customer_type ของ master — ชื่อไม่ตรงกัน จึงจับคู่ไว้ตรงนี้ (ไม่เจอ = จับชื่อตรงตัว แล้วค่าเริ่ม)
export const CORE_CUSTOMER_TYPE: Record<string, string> = {
  'ลูกค้าทั่วไป': 'RETAIL',
  'ลูกค้าร้านยา': 'PHARMACY',
  'ลูกค้าคลินิก': 'CLINIC',
  'ลูกค้าร้านมินิมาร์ท/ร้านขายของชำ': 'GENERAL_STORE',
};

// ชื่อ schema ต้นทางที่รับจากบรรทัดคำสั่ง (ใส่ลงใน SQL ตรง ๆ จึงรับเฉพาะตัวอักษร/ตัวเลข/_)
export const safeSchema = (s: string) => {
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(s)) throw new Error(`schema "${s}" ไม่ถูกต้อง`);
  return s;
};

// ระดับราคาลูกค้าแบบเก่าใน core (cus_price_no ที่ไม่อยู่ใน customers_price) → master — พี่แจ็คกำหนด 2026-12-10:
// ขายปลีก = P4 · ขายส่ง n = ราคาส่งระดับ n (ราคาส่งมี P1/P2/P3/P6/P7)
export const LEGACY_PRICE_LEVEL: Record<string, string> = { 'ขายปลีก': 'P4', 'ขายส่ง 1': 'P1', 'ขายส่ง 2': 'P2', 'ขายส่ง 3': 'P3' };

// ประเภทสินค้าของ ecommerce/core (products_type.name) → product_type ของ master — ค่าเริ่ม แก้ทับได้ด้วย --type-map=ไฟล์.json ({"ชื่อประเภท": "รหัส"})
// ไม่อยู่ในตาราง = จับชื่อตรงกับ master → ไม่เจอ = --product-type · กลุ่มเดิมยังเก็บเป็นหมวด (หมวดชุด LEGACY_GROUP) ให้ย้าย/แก้ทีหลังได้
const DRUG = ['แก้ปวด', 'ฆ่าเชื้อ/antibiotic', 'ระบบทางเดินหายใจ', 'ระบบทางเดินอาหาร', 'แก้แพ้/antihistamine', 'ยาครีม', 'ยาสามัญประจำบ้าน', 'ยาอม', 'ความดัน',
  'ยาพ่น/สเปรย์/spray', 'ยาคุม/ฮอร์โมน/Hormone', 'ยาหยอดตา/หยอดหู/eyedrop/eardrop', 'เกลือแร่/น้ำเกลือ', 'ยาฉีด', 'ไขมัน', 'เบาหวาน', 'ยาน้ำ', 'ยาเหน็บ', 'กันชัก',
  'เวียนศีรษะ/vertigo', 'ยาถ่ายพยาธิ', 'เริม', 'ละลายลิ่มเลือด', 'ซึมเศร้า', 'ต่อมลูกหมาก', 'ริดสีดวง/hemorrhoid', 'ไทรอยด์', 'หูด', 'พาร์กินสัน', 'อัลไซเมอร์/ALZHEIMER',
  'แชมพูยาสระผม/หิดเหา'];
export const CORE_PRODUCT_TYPE: Record<string, string> = {
  ...Object.fromEntries(DRUG.map((n) => [n, 'DRUG'])),
  'ยาแผนโบราณ/สมุนไพร': 'HERBAL', 'ยาดม/ยาหม่อง': 'HERBAL',
  'วิตตามิน/อาหารเสริม/vitamin': 'SUPPLEMENT',
  'เครื่องมือแพทย์/อุปกรณ์การแพทย์': 'DEVICE',
  'พลาสเตอร์': 'MEDICAL_SUPPLY', 'ล้างแผล/ใส่แผล': 'MEDICAL_SUPPLY', 'สำลี': 'MEDICAL_SUPPLY', 'แผ่นแปะ': 'MEDICAL_SUPPLY',
  'เวชสำอาง': 'COSMETIC',
  'สบู่': 'HEALTHCARE', 'ยาสีฟัน': 'HEALTHCARE',
  'อื่นๆ': 'GENERAL', 'ของรางวัล': 'GENERAL',
};

// รวมตารางค่าเริ่มกับไฟล์ที่ส่งมา (ไฟล์ทับค่าเริ่ม) — ชื่อเทียบหลังตัดช่องว่าง
export function typeMap(base: Record<string, string>, override?: Record<string, unknown>): Map<string, string> {
  const m = new Map<string, string>();
  for (const src of [base, override || {}]) for (const [k, v] of Object.entries(src)) if (typeof v === 'string' && v.trim()) m.set(normName(k), v.trim().toUpperCase());
  return m;
}

// รหัสหมวดจากรหัส/ชื่อประเภทต้นทาง (unique ต่อชุดหมวด, ≤ 40 ตัว)
export const categoryCode = (typeNo: unknown, name: string) => (normName(typeNo) || normName(name)).replace(/\s+/g, '_').slice(0, 40);

// การขายของสินค้าที่นำเข้า (spec sales-promo 4B): ประเภทของรางวัล → ไม่ขาย · ไม่มีราคาทุกระดับ → ของแถมเท่านั้น · นอกนั้นขายปกติ
export const REWARD_TYPES = ['ของรางวัล'];
export const saleModeOf = (coreType: unknown, hasPrice: boolean): 'normal' | 'freebie_only' | 'not_for_sale' =>
  REWARD_TYPES.includes(normName(coreType)) ? 'not_for_sale' : hasPrice ? 'normal' : 'freebie_only';
