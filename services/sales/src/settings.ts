// ค่าตั้งหน้าร้าน: ค่าในโค้ด (default) ← สาขา ← เครื่อง (ตัวหลังทับตัวหน้า)
import { BadRequestException } from '@nestjs/common';
import { Tx } from './common/prisma.service';
import { promptPayId } from './rules';

export interface SettingDef { label: string; type: 'enum' | 'bool' | 'text' | 'list' | 'saletypes'; options?: { value: string; label: string }[]; default: unknown }

// ประเภทการขาย (SRC-0121): รายการตั้งที่สาขา · เครื่องเลือกด้วย sale_type → ค่าของประเภททับค่าสาขา (ค่าที่ตั้งเฉพาะเครื่องยังทับอีกชั้น)
export interface SaleType { code: string; name: string; requireShift: boolean; docKind: 'pos' | 'delivery'; priceLevel: string; deliveryMethod: string }
export const DEFAULT_SALE_TYPES: SaleType[] = [
  { code: 'RETAIL', name: 'ขายหน้าร้าน', requireShift: true, docKind: 'pos', priceLevel: '', deliveryMethod: '' },
  { code: 'WHOLESALE', name: 'ขายส่ง', requireShift: false, docKind: 'delivery', priceLevel: '', deliveryMethod: '' },
];

export function checkSaleTypes(value: unknown): SaleType[] {
  if (!Array.isArray(value) || !value.length || value.length > 20) throw new BadRequestException('ประเภทการขาย: 1–20 รายการ');
  const seen = new Set<string>();
  return value.map((x: any, i) => {
    const n = `ประเภทการขายที่ ${i + 1}`;
    const code = String(x?.code ?? '').trim().toUpperCase();
    const name = String(x?.name ?? '').trim();
    if (!/^[A-Z0-9_]{1,20}$/.test(code)) throw new BadRequestException(`${n}: รหัสใช้ A–Z 0–9 _ ไม่เกิน 20 ตัว`);
    if (seen.has(code)) throw new BadRequestException(`${n}: รหัส ${code} ซ้ำ`);
    seen.add(code);
    if (!name || name.length > 40) throw new BadRequestException(`${n}: ชื่อ 1–40 ตัว`);
    if (typeof x?.requireShift !== 'boolean') throw new BadRequestException(`${n}: ต้องมีกะ ต้องเป็น true/false`);
    if (!['pos', 'delivery'].includes(x?.docKind)) throw new BadRequestException(`${n}: เอกสารเริ่มต้นต้องเป็น pos หรือ delivery`);
    const priceLevel = String(x?.priceLevel ?? '').trim();
    const deliveryMethod = String(x?.deliveryMethod ?? '').trim();
    if (priceLevel.length > 20) throw new BadRequestException(`${n}: ระดับราคาไม่เกิน 20 ตัว`);
    if (deliveryMethod.length > 40) throw new BadRequestException(`${n}: การจัดส่งไม่เกิน 40 ตัว`);
    return { code, name, requireShift: x.requireShift, docKind: x.docKind, priceLevel, deliveryMethod };
  });
}

// ค่าของประเภทที่ทับลงค่าตั้ง — ว่าง = ไม่ทับ
export function applySaleType(out: Record<string, any>, t: SaleType) {
  out.require_shift = t.requireShift;
  out.default_doc_kind = t.docKind;
  out.allow_payment = t.docKind !== 'delivery'; // ประเภทที่เริ่มเป็นใบส่งสินค้า (ขายส่ง) = ซ่อนปุ่มชำระเงิน · ตั้งเฉพาะเครื่องทับได้
  if (t.priceLevel) out.default_price_level = t.priceLevel;
  if (t.deliveryMethod) out.default_delivery_method = t.deliveryMethod;
}

export const SETTING_DEFS: Record<string, SettingDef> = {
  vat_mode: { label: 'VAT เริ่มต้นของบิล', type: 'enum', default: 'inclusive', options: [{ value: 'inclusive', label: 'VAT ใน (ราคารวม VAT)' }, { value: 'exclusive', label: 'VAT นอก (บวกท้ายบิล)' }, { value: 'none', label: 'ไม่มี VAT' }] },
  receipt_print: { label: 'พิมพ์ใบเสร็จหลังชำระ', type: 'enum', default: 'ask', options: [{ value: 'auto', label: 'พิมพ์อัตโนมัติ' }, { value: 'ask', label: 'ถามทุกครั้ง' }, { value: 'off', label: 'ไม่พิมพ์' }] },
  shift_mode: { label: 'รูปแบบกะ', type: 'enum', default: 'per_user', options: [{ value: 'per_user', label: 'เปิด-ปิดตามคน (ไม่ผูกเวลา)' }, { value: 'template', label: 'ตามช่วงเวลาที่ตั้งไว้ (เช้า/บ่าย/ดึก)' }] },
  require_shift: { label: 'ต้องเปิดกะก่อนขาย', type: 'bool', default: true },
  shift_cash_count: { label: 'นับเงินตอนปิดกะ', type: 'bool', default: true },
  lot_pick_mode: { label: 'ตัดสต๊อกล็อตไหนก่อน', type: 'enum', default: 'fefo', options: [{ value: 'fefo', label: 'หมดอายุก่อน ออกก่อน (FEFO)' }, { value: 'fifo', label: 'รับก่อน ออกก่อน (FIFO)' }] },
  sales_channel: { label: 'ช่องทางขาย (รหัสใน master-data)', type: 'text', default: 'POS' },
  cash_rounding: { label: 'ปัดเศษเงินสด (เฉพาะบิลที่จ่ายเงินสดล้วน)', type: 'enum', default: 'none', options: [{ value: 'none', label: 'ไม่ปัด' }, { value: 'down_0.25', label: 'ปัดลงเป็น 25 สตางค์' }, { value: 'down_0.50', label: 'ปัดลงเป็น 50 สตางค์' }, { value: 'down_1', label: 'ปัดลงเป็นบาท' }, { value: 'nearest_0.25', label: 'ปัดใกล้สุด 25 สตางค์' }, { value: 'nearest_0.50', label: 'ปัดใกล้สุด 50 สตางค์' }, { value: 'nearest_1', label: 'ปัดใกล้สุดเป็นบาท' }] },
  label_auto: { label: 'พิมพ์ฉลากยาอัตโนมัติหลังชำระ (เฉพาะรายการที่เป็นยา)', type: 'bool', default: false },
  customer_display: { label: 'ใช้จอลูกค้า (หน้าต่างที่ 2)', type: 'bool', default: false },
  allow_payment: { label: 'แสดงปุ่มชำระเงิน (ปิด = เครื่องนี้บันทึกได้แค่ใบส่งสินค้า ตั้งหนี้ — เช่นเครื่องขายส่ง)', type: 'bool', default: true },
  promo_channel: { label: 'ช่องทางของโปรของแถม (ตามที่ตั้งในโปร — ว่าง = ไม่ใช้โปรอัตโนมัติ)', type: 'text', default: 'หน้าร้าน' },
  default_price_level: { label: 'ระดับราคาเริ่มต้น (ว่าง = ตามช่องทาง)', type: 'text', default: '' },
  delivery_methods: { label: 'ตัวเลือกการจัดส่ง (หน้าขาย — เพิ่ม/ลด/เรียงได้ · ตัวแรก = ค่าเริ่ม)', type: 'list', default: ['ซื้อหน้าร้าน', 'ขนส่งของร้าน', 'ขนส่งเอกชน', 'มารับเอง', 'ส่งรอบเมือง'] },
  sale_type: { label: 'ประเภทการขายของเครื่อง (รหัสจากรายการประเภทการขาย)', type: 'text', default: 'RETAIL' },
  sale_types: { label: 'ประเภทการขาย (ตั้งที่สาขา — เครื่องเลือกด้วย "ประเภทการขายของเครื่อง")', type: 'saletypes', default: DEFAULT_SALE_TYPES },
  default_doc_kind: { label: 'เอกสารเริ่มต้นของหน้าขาย', type: 'enum', default: 'pos', options: [{ value: 'pos', label: 'ใบเสร็จ / รับเงิน' }, { value: 'delivery', label: 'ใบส่งสินค้า (ขายส่ง ตั้งหนี้)' }] },
  promptpay_id: { label: 'พร้อมเพย์ของร้าน (เบอร์มือถือ / เลข 13 หลัก / e-Wallet — ว่าง = ไม่แสดง QR)', type: 'text', default: '' },
};

export function checkSetting(key: string, value: unknown): unknown {
  const d = SETTING_DEFS[key];
  if (!d) throw new BadRequestException(`ไม่รู้จักค่าตั้ง ${key}`);
  if (d.type === 'bool' && typeof value !== 'boolean') throw new BadRequestException(`${d.label}: ต้องเป็น true/false`);
  if (d.type === 'enum' && !d.options!.some((o) => o.value === value)) throw new BadRequestException(`${d.label}: ค่าที่ใช้ได้ ${d.options!.map((o) => o.value).join(' / ')}`);
  if (d.type === 'text' && (typeof value !== 'string' || value.length > 60)) throw new BadRequestException(`${d.label}: ต้องเป็นข้อความไม่เกิน 60 ตัว`);
  if (d.type === 'saletypes') return checkSaleTypes(value);
  if (d.type === 'list') {
    if (!Array.isArray(value)) throw new BadRequestException(`${d.label}: ต้องเป็นรายการ`);
    const items = [...new Set(value.map((x) => String(x ?? '').trim()).filter(Boolean))];
    if (!items.length || items.length > 20 || items.some((x) => x.length > 40)) throw new BadRequestException(`${d.label}: 1–20 รายการ แต่ละรายการไม่เกิน 40 ตัว`);
    return items;
  }
  if (key === 'promptpay_id') {
    const p = promptPayId(value);
    if (p.error) throw new BadRequestException(`พร้อมเพย์: ${p.error}`);
    return p.value;
  }
  return value;
}

export async function effectiveSettings(db: Tx, branchId: string, terminalId?: string | null): Promise<Record<string, any>> {
  const rows = await (db as any).posSetting.findMany({ where: { OR: [{ scopeType: 'branch', scopeId: branchId }, ...(terminalId ? [{ scopeType: 'terminal', scopeId: terminalId }] : [])] } });
  const out: Record<string, any> = {};
  for (const [k, d] of Object.entries(SETTING_DEFS)) out[k] = d.default;
  const branch = rows.filter((x: any) => x.scopeType === 'branch');
  const term = rows.filter((x: any) => x.scopeType === 'terminal');
  for (const r of branch) out[r.key] = r.value;
  // ประเภทการขาย: ค่าสาขา ← ค่าของประเภท ← ค่าเฉพาะเครื่อง
  const code = String(term.find((r: any) => r.key === 'sale_type')?.value ?? out.sale_type ?? '');
  const types: SaleType[] = Array.isArray(out.sale_types) && out.sale_types.length ? out.sale_types : DEFAULT_SALE_TYPES;
  const t = types.find((x) => x.code === code) || null;
  out.default_delivery_method = Array.isArray(out.delivery_methods) ? out.delivery_methods[0] ?? null : null;
  if (t) applySaleType(out, t);
  for (const r of term) out[r.key] = r.value;
  out.sale_type_info = t ? { ...t } : null; // null = รหัสไม่อยู่ในรายการ (ใช้ค่าสาขาตามเดิม)
  if (Array.isArray(out.delivery_methods) && !out.delivery_methods.includes(out.default_delivery_method)) out.default_delivery_method = out.delivery_methods[0] ?? null;
  return out;
}
